import "server-only";

import { and, count, eq } from "drizzle-orm";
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
import { paymentBills, paymentInvoices } from "@/payment/db";

import { contractDocuments, contractMilestones } from "../../db";
import {
  ContractDocumentType,
  type ContractDocumentTypeValue,
  ContractKind,
  MilestoneStatus,
} from "../../enum";
import { contractAccess, contractFail } from "../../server";
import type {
  ContractDocumentRequest,
  ContractDocumentResponse,
} from "./definition";

export class ContractDocumentRepository {
  static async link(
    contractId: string,
    data: ContractDocumentRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ContractDocumentResponse>> {
    try {
      const access = await contractAccess(
        contractId,
        userId,
        CompanyMemberRole.MEMBER,
        logger,
        locale,
      );
      if (!access.success) {
        return access;
      }
      const { contract } = access.data;
      if (Boolean(data.invoiceId) === Boolean(data.billId)) {
        return contractFail(
          locale,
          "errors.pickOneDocument",
          ErrorResponseTypes.VALIDATION_ERROR,
        );
      }
      const documentType: ContractDocumentTypeValue = data.invoiceId
        ? ContractDocumentType.INVOICE
        : ContractDocumentType.BILL;
      const documentId = data.invoiceId ?? data.billId ?? "";

      if (data.unlink) {
        await db.transaction(async (tx) => {
          await tx
            .delete(contractDocuments)
            .where(
              and(
                eq(contractDocuments.contractId, contractId),
                eq(contractDocuments.documentId, documentId),
              ),
            );
          await tx
            .update(contractMilestones)
            .set({
              documentId: null,
              status: MilestoneStatus.DONE,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(contractMilestones.contractId, contractId),
                eq(contractMilestones.documentId, documentId),
              ),
            );
        });
        return success({
          linked: await linkedCount(contractId),
          contractNumber: contract.contractNumber,
        });
      }

      if (documentType === ContractDocumentType.INVOICE) {
        // Invoices are sales: only on customer contracts, same customer.
        if (contract.kind !== ContractKind.CUSTOMER) {
          return contractFail(
            locale,
            "errors.invoiceOnVendorContract",
            ErrorResponseTypes.VALIDATION_ERROR,
          );
        }
        const [invoice] = await db
          .select({ partnerId: paymentInvoices.partnerId })
          .from(paymentInvoices)
          .where(
            and(
              eq(paymentInvoices.id, documentId),
              eq(paymentInvoices.companyId, contract.companyId),
            ),
          )
          .limit(1);
        if (!invoice) {
          return contractFail(
            locale,
            "errors.documentNotFound",
            ErrorResponseTypes.NOT_FOUND,
          );
        }
        if (invoice.partnerId !== contract.partnerId) {
          return contractFail(
            locale,
            "errors.otherPartner",
            ErrorResponseTypes.VALIDATION_ERROR,
          );
        }
      } else {
        // Bills are costs: the supplier's own contract, or a subcontractor
        // cost of a customer contract.
        const [bill] = await db
          .select({ vendorId: paymentBills.vendorId })
          .from(paymentBills)
          .where(
            and(
              eq(paymentBills.id, documentId),
              eq(paymentBills.companyId, contract.companyId),
            ),
          )
          .limit(1);
        if (!bill) {
          return contractFail(
            locale,
            "errors.documentNotFound",
            ErrorResponseTypes.NOT_FOUND,
          );
        }
        if (
          contract.kind === ContractKind.VENDOR &&
          bill.vendorId !== contract.partnerId
        ) {
          return contractFail(
            locale,
            "errors.otherPartner",
            ErrorResponseTypes.VALIDATION_ERROR,
          );
        }
      }

      const [existing] = await db
        .select({ contractId: contractDocuments.contractId })
        .from(contractDocuments)
        .where(
          and(
            eq(contractDocuments.companyId, contract.companyId),
            eq(contractDocuments.documentType, documentType),
            eq(contractDocuments.documentId, documentId),
          ),
        )
        .limit(1);
      if (existing && existing.contractId !== contractId) {
        return contractFail(
          locale,
          "errors.linkedElsewhere",
          ErrorResponseTypes.CONFLICT,
        );
      }

      if (data.milestoneId) {
        const [milestone] = await db
          .select({
            status: contractMilestones.status,
            documentId: contractMilestones.documentId,
          })
          .from(contractMilestones)
          .where(
            and(
              eq(contractMilestones.id, data.milestoneId),
              eq(contractMilestones.contractId, contractId),
            ),
          )
          .limit(1);
        if (!milestone) {
          return contractFail(
            locale,
            "errors.notFound.description",
            ErrorResponseTypes.NOT_FOUND,
          );
        }
        if (
          milestone.status === MilestoneStatus.CANCELLED ||
          (milestone.documentId !== null && milestone.documentId !== documentId)
        ) {
          return contractFail(
            locale,
            "errors.milestoneNotOpen",
            ErrorResponseTypes.CONFLICT,
          );
        }
      }

      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .insert(contractDocuments)
          .values({
            contractId,
            companyId: contract.companyId,
            documentType,
            documentId,
            linkedByUserId: userId,
          })
          .onConflictDoNothing();
        if (data.milestoneId) {
          await tx
            .update(contractMilestones)
            .set({
              documentId,
              status: MilestoneStatus.INVOICED,
              completedAt: now,
              completedByUserId: userId,
              updatedAt: now,
            })
            .where(eq(contractMilestones.id, data.milestoneId));
        }
      });
      logger.info("Document linked to contract", {
        contractId,
        documentType,
        documentId,
      });
      return success({
        linked: await linkedCount(contractId),
        contractNumber: contract.contractNumber,
      });
    } catch (error) {
      logger.error("Failed to link contract document", parseError(error));
      return contractFail(
        locale,
        "errors.server.description",
        ErrorResponseTypes.INTERNAL_ERROR,
      );
    }
  }
}

async function linkedCount(contractId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(contractDocuments)
    .where(eq(contractDocuments.contractId, contractId));
  return row?.total ?? 0;
}
