import "server-only";

import { and, eq } from "drizzle-orm";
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

import { fixedAssets } from "../../../db";
import { AssetStatus } from "../../../enum";
import { fixedAssetAssignments } from "../../db";
import { AssetTransferSource } from "../../enum";
import {
  type AssetRegisterTranslationKey,
  scopedTranslation,
} from "../../i18n";
import {
  applyAssetTransfer,
  findDepartment,
  findEmployee,
  latestTransferDate,
  registerCompany,
  todayIso,
} from "../../server";
import type {
  AssetTransferCreateRequest,
  AssetTransferCreateResponse,
} from "./definition";

export class AssetTransferCreateRepository {
  static async create(
    data: AssetTransferCreateRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<AssetTransferCreateResponse>> {
    const { t } = scopedTranslation.scopedT(locale);
    const refuse = (
      key: AssetRegisterTranslationKey,
      errorType: (typeof ErrorResponseTypes)[keyof typeof ErrorResponseTypes],
    ): ResponseType<AssetTransferCreateResponse> =>
      fail({ message: t(key), errorType });
    if (data.transferDate > todayIso()) {
      return refuse("errors.dateInFuture", ErrorResponseTypes.VALIDATION_ERROR);
    }
    try {
      return await db.transaction(async (tx) => {
        const company = await registerCompany(
          userId,
          data.companyId,
          CompanyMemberRole.ACCOUNTANT,
          logger,
          locale,
          tx,
        );
        if (!company.success) {
          return company;
        }
        const [asset] = await tx
          .select({
            id: fixedAssets.id,
            status: fixedAssets.status,
            acquiredOn: fixedAssets.acquiredOn,
            location: fixedAssets.location,
            responsiblePerson: fixedAssets.responsiblePerson,
            revision: fixedAssets.revision,
          })
          .from(fixedAssets)
          .where(
            and(
              eq(fixedAssets.companyId, data.companyId),
              eq(fixedAssets.id, data.assetId),
            ),
          )
          .for("update");
        if (!asset) {
          return refuse(
            "errors.notFound.description",
            ErrorResponseTypes.NOT_FOUND,
          );
        }
        if (asset.status === AssetStatus.RETIRED) {
          return refuse("errors.retired", ErrorResponseTypes.CONFLICT);
        }
        if (data.transferDate < asset.acquiredOn) {
          return refuse(
            "errors.dateBeforeAcquired",
            ErrorResponseTypes.VALIDATION_ERROR,
          );
        }
        const lastDate = await latestTransferDate(tx, data.companyId, asset.id);
        if (lastDate && data.transferDate < lastDate) {
          return refuse(
            "errors.dateBeforeLastTransfer",
            ErrorResponseTypes.VALIDATION_ERROR,
          );
        }
        const department = data.toDepartmentId
          ? await findDepartment(tx, data.companyId, data.toDepartmentId)
          : null;
        if (data.toDepartmentId && !department) {
          return refuse(
            "errors.departmentInvalid",
            ErrorResponseTypes.VALIDATION_ERROR,
          );
        }
        const employee = data.toEmployeeId
          ? await findEmployee(tx, data.companyId, data.toEmployeeId)
          : null;
        if (data.toEmployeeId && !employee) {
          return refuse(
            "errors.employeeInvalid",
            ErrorResponseTypes.VALIDATION_ERROR,
          );
        }

        const [assignment] = await tx
          .select({
            departmentId: fixedAssetAssignments.departmentId,
            custodianEmployeeId: fixedAssetAssignments.custodianEmployeeId,
          })
          .from(fixedAssetAssignments)
          .where(eq(fixedAssetAssignments.assetId, asset.id))
          .limit(1);
        const toLocation = data.toLocation ?? asset.location;
        const toResponsible =
          data.toResponsible ?? employee?.name ?? asset.responsiblePerson;
        const toDepartmentId =
          department?.id ?? assignment?.departmentId ?? null;
        const toEmployeeId =
          employee?.id ?? assignment?.custodianEmployeeId ?? null;
        if (
          toLocation === asset.location &&
          toResponsible === asset.responsiblePerson &&
          toDepartmentId === (assignment?.departmentId ?? null) &&
          toEmployeeId === (assignment?.custodianEmployeeId ?? null)
        ) {
          return refuse(
            "errors.nothingChanged",
            ErrorResponseTypes.VALIDATION_ERROR,
          );
        }

        const applied = await applyAssetTransfer(tx, asset, {
          companyId: data.companyId,
          assetId: asset.id,
          transferDate: data.transferDate,
          source: AssetTransferSource.TRANSFER,
          toLocation,
          toResponsible,
          toDepartmentId,
          toEmployeeId,
          reason: data.reason,
          userId,
        });
        return success({
          transferId: applied.transferId,
          location: toLocation,
          responsiblePerson: toResponsible,
        });
      });
    } catch (error) {
      logger.error("Failed to transfer a fixed asset", parseError(error));
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
