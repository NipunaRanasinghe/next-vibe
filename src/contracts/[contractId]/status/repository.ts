import "server-only";

import { eq } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { CompanyMemberRole } from "@/companies/enum";

import { type Contract, contracts } from "../../db";
import { ContractAction, ContractStatus } from "../../enum";
import type { ContractsTranslationKey } from "../../i18n";
import { addMonths, isoToday } from "../../logic";
import {
  contractAccess,
  contractFail,
  RevisionEvent,
  writeRevision,
} from "../../server";
import type {
  ContractStatusRequest,
  ContractStatusResponse,
} from "./definition";

type Change =
  | {
      ok: true;
      values: Partial<Contract>;
      event: (typeof RevisionEvent)[keyof typeof RevisionEvent];
    }
  | { ok: false; key: ContractsTranslationKey };

/** What an action does to a contract, or why it cannot. */
export function statusChange(
  contract: Contract,
  data: ContractStatusRequest,
  userId: string,
  today: string,
  now: Date,
): Change {
  switch (data.action) {
    case ContractAction.ACTIVATE: {
      if (contract.status !== ContractStatus.DRAFT) {
        return { ok: false, key: "errors.onlyDraftActivates" };
      }
      if (contract.endDate && contract.endDate < today) {
        return { ok: false, key: "errors.endPassed" };
      }
      return {
        ok: true,
        event: RevisionEvent.ACTIVATED,
        values: {
          status: ContractStatus.ACTIVE,
          signedAt: now,
          signedByUserId: userId,
        },
      };
    }
    case ContractAction.RENEW: {
      if (
        contract.status !== ContractStatus.ACTIVE &&
        contract.status !== ContractStatus.EXPIRED
      ) {
        return { ok: false, key: "errors.onlyRunningRenews" };
      }
      if (!contract.endDate) {
        return { ok: false, key: "errors.openEndedRenew" };
      }
      const newEnd =
        data.newEndDate ??
        addMonths(contract.endDate, contract.renewalMonths ?? 12);
      if (newEnd <= contract.endDate || newEnd < today) {
        return { ok: false, key: "errors.newEndTooEarly" };
      }
      return {
        ok: true,
        event: RevisionEvent.RENEWED,
        values: {
          status: ContractStatus.ACTIVE,
          endDate: newEnd,
          version: contract.version + 1,
          reminderSentFor: null,
        },
      };
    }
    case ContractAction.TERMINATE:
    default: {
      if (
        contract.status !== ContractStatus.ACTIVE &&
        contract.status !== ContractStatus.DRAFT
      ) {
        return { ok: false, key: "errors.alreadyEnded" };
      }
      if (!data.note) {
        return { ok: false, key: "errors.reasonRequired" };
      }
      const effective = data.effectiveDate ?? today;
      if (effective < contract.startDate) {
        return { ok: false, key: "errors.endBeforeStart" };
      }
      return {
        ok: true,
        event: RevisionEvent.TERMINATED,
        values: {
          status: ContractStatus.TERMINATED,
          terminatedAt: new Date(`${effective}T00:00:00.000Z`),
          terminationReason: data.note,
        },
      };
    }
  }
}

export class ContractStatusRepository {
  static async change(
    contractId: string,
    data: ContractStatusRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ContractStatusResponse>> {
    try {
      const access = await contractAccess(
        contractId,
        userId,
        CompanyMemberRole.VIEWER,
        logger,
        locale,
      );
      if (!access.success) {
        return access;
      }
      if (!access.data.company.canSign) {
        return contractFail(
          locale,
          "errors.signRole",
          ErrorResponseTypes.FORBIDDEN,
        );
      }
      const now = new Date();
      const updated = await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(contracts)
          .where(eq(contracts.id, contractId))
          .for("update");
        if (!current) {
          return {
            ok: false as const,
            key: "errors.notFound.description" as const,
          };
        }
        const change = statusChange(current, data, userId, isoToday(now), now);
        if (!change.ok) {
          return change;
        }
        // The snapshot keeps the terms as they were before this step.
        await writeRevision(
          tx,
          current,
          change.event,
          userId,
          data.note ?? null,
        );
        const [row] = await tx
          .update(contracts)
          .set({ ...change.values, updatedAt: now })
          .where(eq(contracts.id, contractId))
          .returning();
        return row
          ? { ok: true as const, row }
          : { ok: false as const, key: "errors.server.description" as const };
      });
      if (!updated.ok) {
        return contractFail(
          locale,
          updated.key,
          updated.key === "errors.notFound.description"
            ? ErrorResponseTypes.NOT_FOUND
            : ErrorResponseTypes.CONFLICT,
        );
      }
      logger.info("Contract status changed", {
        contractId,
        action: data.action,
      });
      return success({
        contractNumber: updated.row.contractNumber,
        status: updated.row.status,
        endDate: updated.row.endDate,
        version: updated.row.version,
      });
    } catch (error) {
      logger.error("Failed to change contract status", parseError(error));
      return contractFail(
        locale,
        "errors.server.description",
        ErrorResponseTypes.INTERNAL_ERROR,
      );
    }
  }
}
