import "server-only";

import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { CompanyMemberRole } from "@/companies/enum";

import { fixedAssetCountLines, fixedAssetCounts } from "../../../db";
import { AssetCountResult, AssetCountStatus } from "../../../enum";
import {
  type AssetRegisterTranslationKey,
  scopedTranslation,
} from "../../../i18n";
import { registerCompany } from "../../../server";
import { findCount } from "../../server";
import type {
  AssetCountRecordRequest,
  AssetCountRecordResponse,
} from "./definition";

export class AssetCountRecordRepository {
  static async record(
    countId: string,
    data: AssetCountRecordRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<AssetCountRecordResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    const refuse = (
      key: AssetRegisterTranslationKey,
      errorType: (typeof ErrorResponseTypes)[keyof typeof ErrorResponseTypes],
    ): ResponseType<AssetCountRecordResponse> =>
      fail({ message: t(key), errorType });
    const unregistered = data.result === AssetCountResult.UNREGISTERED;
    if (unregistered && data.lineId) {
      return refuse(
        "errors.unregisteredNoLine",
        ErrorResponseTypes.VALIDATION_ERROR,
      );
    }
    if (unregistered && !data.description) {
      return refuse(
        "errors.descriptionRequired",
        ErrorResponseTypes.VALIDATION_ERROR,
      );
    }
    if (!unregistered && !data.lineId) {
      return refuse("errors.lineInvalid", ErrorResponseTypes.VALIDATION_ERROR);
    }
    if (data.result === AssetCountResult.MOVED && !data.observedLocation) {
      return refuse(
        "errors.observedLocationRequired",
        ErrorResponseTypes.VALIDATION_ERROR,
      );
    }
    try {
      return await db.transaction(async (tx) => {
        const count = await findCount(tx, countId, true);
        if (!count) {
          return refuse(
            "errors.notFound.description",
            ErrorResponseTypes.NOT_FOUND,
          );
        }
        const company = await registerCompany(
          userId,
          count.companyId,
          CompanyMemberRole.MEMBER,
          logger,
          locale,
          tx,
        );
        if (!company.success) {
          return company;
        }
        if (count.status !== AssetCountStatus.OPEN) {
          return refuse("errors.countClosed", ErrorResponseTypes.CONFLICT);
        }

        let lineId: string;
        if (unregistered) {
          const [inserted] = await tx
            .insert(fixedAssetCountLines)
            .values({
              countId: count.id,
              companyId: count.companyId,
              assetId: null,
              description: data.description ?? "",
              result: AssetCountResult.UNREGISTERED,
              observedLocation: data.observedLocation ?? null,
              note: data.note ?? null,
              countedByUserId: userId,
              countedAt: new Date(),
            })
            .returning({ id: fixedAssetCountLines.id });
          if (!inserted) {
            tx.rollback();
            return refuse(
              "errors.server.description",
              ErrorResponseTypes.CONFLICT,
            );
          }
          lineId = inserted.id;
        } else {
          const [updated] = await tx
            .update(fixedAssetCountLines)
            .set({
              result: data.result,
              observedLocation:
                data.result === AssetCountResult.MOVED
                  ? (data.observedLocation ?? null)
                  : null,
              note: data.note ?? null,
              countedByUserId: userId,
              countedAt: new Date(),
            })
            .where(
              and(
                eq(fixedAssetCountLines.id, data.lineId ?? ""),
                eq(fixedAssetCountLines.countId, count.id),
                isNotNull(fixedAssetCountLines.assetId),
              ),
            )
            .returning({ id: fixedAssetCountLines.id });
          if (!updated) {
            return refuse(
              "errors.lineInvalid",
              ErrorResponseTypes.VALIDATION_ERROR,
            );
          }
          lineId = updated.id;
        }
        await tx
          .update(fixedAssetCounts)
          .set({
            revision: sql`${fixedAssetCounts.revision} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(fixedAssetCounts.id, count.id));
        const [pending] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(fixedAssetCountLines)
          .where(
            and(
              eq(fixedAssetCountLines.countId, count.id),
              eq(fixedAssetCountLines.result, AssetCountResult.PENDING),
            ),
          );
        return success({
          recordedLineId: lineId,
          pending: pending?.count ?? 0,
        });
      });
    } catch (error) {
      logger.error("Failed to record an asset count result", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
