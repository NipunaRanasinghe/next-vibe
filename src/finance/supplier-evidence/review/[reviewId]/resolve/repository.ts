import "server-only";

import { and, eq, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { lockLedgerCompany } from "@/chart-of-accounts/shared/ledger-write";
import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { sha256 } from "@/finance/document-archive/bytes";
import { accountingOriginals } from "@/finance/document-archive/db";
import { archiveRetention } from "@/finance/document-archive/retention";
import { parseInboundUblXml } from "@/finance/e-invoice/inbound-ubl";
import { summarizeBillLines } from "@/payment/bill/create/amounts";
import { paymentBillLines, paymentBills } from "@/payment/db";
import { BillStatus } from "@/payment/enum";
import {
  LINE_SETTLEMENT_V1,
  supportsLineCentSettlement,
} from "@/tax/line-settlement";

import { evaluateDocumentConfidence } from "../../confidence";
import { supplierDocumentReviewItems } from "../../db";
import {
  type ReviewCorrectionEntry,
  type ReviewExtractedLine,
  reviewExtractedLineSchema,
  ReviewResolveAction,
  ReviewSourceChannel,
  ReviewStatus,
} from "../../enum";
import { scopedTranslation } from "../../i18n";
import {
  findDuplicateBillCandidates,
  formatNumeric2,
  isSupportedCurrency,
  matchVendorForCompany,
  toReviewItemDto,
} from "../../shared";
import type {
  ReviewDetailRequestOutput,
  ReviewDetailResponseOutput,
  ReviewDetailUrlPathParams,
  ReviewResolveRequestOutput,
  ReviewResolveResponseOutput,
  ReviewResolveUrlPathParams,
} from "./definition";

const linesArraySchema = z.array(reviewExtractedLineSchema).max(500);

function parseLinesUpdate(
  raw: ReviewResolveRequestOutput["extractedLines"],
): { ok: true; lines: ReviewExtractedLine[] | undefined } | { ok: false } {
  if (raw === undefined) {
    return { ok: true, lines: undefined };
  }
  if (Array.isArray(raw)) {
    const parsed = linesArraySchema.safeParse(raw);
    return parsed.success ? { ok: true, lines: parsed.data } : { ok: false };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, lines: undefined };
  }
  try {
    const parsed = linesArraySchema.safeParse(JSON.parse(trimmed));
    return parsed.success ? { ok: true, lines: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

function numericToNumber(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toDateOnlyString(value: string | Date | null): string | null {
  if (value === null) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return value.slice(0, 10);
}

function roundToFour(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function roundToTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

export class SupplierDocumentReviewResolveRepository {
  static async get(
    userId: string,
    urlPathParams: ReviewDetailUrlPathParams,
    data: ReviewDetailRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage = defaultLocale,
  ): Promise<ResponseType<ReviewDetailResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const auth = await CompanyAuthRepository.requireMember(
        userId,
        data.companyId,
        CompanyMemberRole.VIEWER,
        logger,
        locale,
      );
      if (!auth.success) {
        return auth;
      }

      const manageAuth = await CompanyAuthRepository.requireMember(
        userId,
        data.companyId,
        CompanyMemberRole.ACCOUNTANT,
        logger,
        locale,
      );

      const [row] = await db
        .select()
        .from(supplierDocumentReviewItems)
        .where(
          and(
            eq(supplierDocumentReviewItems.id, urlPathParams.reviewId),
            eq(supplierDocumentReviewItems.companyId, data.companyId),
          ),
        )
        .limit(1);

      if (!row) {
        return fail({
          message: t("errors.notFound.description"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      return success({
        item: toReviewItemDto(row),
        canManage: manageAuth.success,
      });
    } catch (error) {
      logger.error(
        "Failed to read supplier document review item",
        parseError(error),
      );
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static async resolve(
    userId: string,
    urlPathParams: ReviewResolveUrlPathParams,
    data: ReviewResolveRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage = defaultLocale,
    platform = "web",
  ): Promise<ResponseType<ReviewResolveResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      const auth = await CompanyAuthRepository.requireMember(
        userId,
        data.companyId,
        CompanyMemberRole.ACCOUNTANT,
        logger,
        locale,
      );
      if (!auth.success) {
        return auth;
      }

      const parsedLines = parseLinesUpdate(data.extractedLines);
      if (!parsedLines.ok) {
        return fail({
          message: t("errors.validation.description"),
          errorType: ErrorResponseTypes.VALIDATION_ERROR,
        });
      }

      return await db.transaction(async (tx) => {
        const lockedCompany = await lockLedgerCompany(tx, data.companyId);
        if (!lockedCompany) {
          return fail({
            message: t("errors.forbidden.description"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }

        const [companyRow] = await tx
          .select({
            vatNumber: companies.vatNumber,
            country: companies.country,
            fiscalYearStart: companies.fiscalYearStart,
          })
          .from(companies)
          .where(eq(companies.id, data.companyId))
          .limit(1);

        const [row] = await tx
          .select()
          .from(supplierDocumentReviewItems)
          .where(
            and(
              eq(supplierDocumentReviewItems.id, urlPathParams.reviewId),
              eq(supplierDocumentReviewItems.companyId, data.companyId),
            ),
          )
          .for("update");

        if (!row) {
          return fail({
            message: t("errors.notFound.description"),
            errorType: ErrorResponseTypes.NOT_FOUND,
          });
        }

        if (
          data.expectedRevision !== undefined &&
          data.expectedRevision !== row.revision
        ) {
          return fail({
            message: t("errors.revisionMismatch", {
              expected: data.expectedRevision,
              current: row.revision,
            }),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        if (
          row.status === ReviewStatus.APPROVED_TO_DRAFT ||
          row.status === ReviewStatus.REJECTED
        ) {
          return fail({
            message: t("errors.alreadyResolved"),
            errorType: ErrorResponseTypes.CONFLICT,
          });
        }

        const now = new Date();
        const nowIso = now.toISOString();
        const reasonForEdit =
          data.correctionReason?.trim() ||
          data.resolutionNote?.trim() ||
          "Accountant review update";

        const nextCorrections: ReviewCorrectionEntry[] = [
          ...(row.correctionHistory ?? []),
        ];
        const manuallyCorrectedFields = new Set<string>(
          nextCorrections.map((entry) => entry.field),
        );

        const recordDiff = (
          fieldName: string,
          before: string | null,
          after: string | null,
        ): void => {
          if (before !== after) {
            nextCorrections.push({
              field: fieldName,
              before,
              after,
              reason: reasonForEdit,
              actorUserId: userId,
              correctedAt: nowIso,
            });
            manuallyCorrectedFields.add(fieldName);
          }
        };

        const nextDocumentType = data.documentType ?? row.documentType;
        recordDiff("documentType", row.documentType, nextDocumentType);

        const nextSupplierName =
          data.supplierName !== undefined
            ? data.supplierName.trim() || null
            : row.supplierName;
        recordDiff("supplierName", row.supplierName, nextSupplierName);

        const nextSupplierVat =
          data.supplierVatNumber !== undefined
            ? data.supplierVatNumber.trim() || null
            : row.supplierVatNumber;
        recordDiff("supplierVatNumber", row.supplierVatNumber, nextSupplierVat);

        const nextSupplierReg =
          data.supplierRegistrationNumber !== undefined
            ? data.supplierRegistrationNumber.trim() || null
            : row.supplierRegistrationNumber;
        recordDiff(
          "supplierRegistrationNumber",
          row.supplierRegistrationNumber,
          nextSupplierReg,
        );

        const nextSupplierIban =
          data.supplierIban !== undefined
            ? data.supplierIban.trim() || null
            : row.supplierIban;
        recordDiff("supplierIban", row.supplierIban, nextSupplierIban);

        const nextDocumentNumber =
          data.documentNumber !== undefined
            ? data.documentNumber.trim() || null
            : row.documentNumber;
        recordDiff("documentNumber", row.documentNumber, nextDocumentNumber);

        const currentIssueDate = toDateOnlyString(row.issueDate);
        const nextIssueDate =
          data.issueDate !== undefined ? data.issueDate : currentIssueDate;
        recordDiff("issueDate", currentIssueDate, nextIssueDate);

        const currentDueDate = toDateOnlyString(row.dueDate);
        const nextDueDate =
          data.dueDate !== undefined ? data.dueDate : currentDueDate;
        recordDiff("dueDate", currentDueDate, nextDueDate);

        const nextCurrency =
          data.currency !== undefined
            ? data.currency.trim().toUpperCase() || null
            : row.currency;
        recordDiff("currency", row.currency, nextCurrency);

        const nextSubtotalNum =
          data.subtotal !== undefined
            ? data.subtotal
            : numericToNumber(row.subtotal);
        const nextSubtotalStr = formatNumeric2(nextSubtotalNum);
        recordDiff("subtotal", row.subtotal, nextSubtotalStr);

        const nextTaxNum =
          data.taxAmount !== undefined
            ? data.taxAmount
            : numericToNumber(row.taxAmount);
        const nextTaxStr = formatNumeric2(nextTaxNum);
        recordDiff("taxAmount", row.taxAmount, nextTaxStr);

        const nextTotalNum =
          data.totalAmount !== undefined
            ? data.totalAmount
            : numericToNumber(row.totalAmount);
        const nextTotalStr = formatNumeric2(nextTotalNum);
        recordDiff("totalAmount", row.totalAmount, nextTotalStr);

        const nextLines = parsedLines.lines ?? row.extractedLines ?? [];
        if (parsedLines.lines !== undefined) {
          const beforeLines = JSON.stringify(row.extractedLines ?? []);
          const afterLines = JSON.stringify(nextLines);
          recordDiff("lines", beforeLines, afterLines);
        }

        const matchedVendor = await matchVendorForCompany(tx, data.companyId, {
          explicitVendorId:
            data.matchedVendorId !== undefined
              ? data.matchedVendorId
              : row.matchedVendorId,
          name: nextSupplierName,
          vatNumber: nextSupplierVat,
          registrationNumber: nextSupplierReg,
        });
        const nextMatchedVendorId = matchedVendor?.id ?? null;
        if (data.matchedVendorId !== undefined) {
          recordDiff(
            "matchedVendorId",
            row.matchedVendorId,
            nextMatchedVendorId,
          );
        }

        // Preserve buyer VAT mismatch detection when original was UBL XML
        let buyerVatNumber: string | null = null;
        if (
          row.sourceChannel === ReviewSourceChannel.UBL_XML &&
          row.rawPayloadText
        ) {
          const reparsed = parseInboundUblXml(row.rawPayloadText);
          if (reparsed.ok) {
            buyerVatNumber = reparsed.document.customer.vatNumber;
          }
        }

        const duplicateCandidateBillIds = await findDuplicateBillCandidates(
          tx,
          {
            companyId: data.companyId,
            sourceSha256: row.sourceSha256,
            supplierName: nextSupplierName,
            supplierVatNumber: nextSupplierVat,
            documentNumber: nextDocumentNumber,
            excludeReviewId: row.id,
          },
        );

        const confidence = evaluateDocumentConfidence({
          sourceChannel: row.sourceChannel,
          supplierName: nextSupplierName,
          supplierVatNumber: nextSupplierVat,
          supplierRegistrationNumber: nextSupplierReg,
          supplierIban: nextSupplierIban,
          matchedVendorId: nextMatchedVendorId,
          buyerVatNumber,
          companyVatNumber: companyRow?.vatNumber ?? null,
          documentNumber: nextDocumentNumber,
          issueDate: nextIssueDate,
          dueDate: nextDueDate,
          currency: nextCurrency,
          subtotal: nextSubtotalNum,
          taxAmount: nextTaxNum,
          totalAmount: nextTotalNum,
          lines: nextLines,
          duplicateCandidateBillIds,
          manuallyCorrectedFields,
        });

        const nextResolutionNote =
          data.resolutionNote !== undefined
            ? data.resolutionNote.trim() || null
            : row.resolutionNote;

        if (data.action === ReviewResolveAction.REJECT) {
          if (!nextResolutionNote) {
            return fail({
              message: t("errors.missingResolutionNote"),
              errorType: ErrorResponseTypes.VALIDATION_ERROR,
            });
          }

          const [updated] = await tx
            .update(supplierDocumentReviewItems)
            .set({
              status: ReviewStatus.REJECTED,
              documentType: nextDocumentType,
              supplierName: nextSupplierName,
              supplierVatNumber: nextSupplierVat,
              supplierRegistrationNumber: nextSupplierReg,
              supplierIban: nextSupplierIban,
              matchedVendorId: nextMatchedVendorId,
              documentNumber: nextDocumentNumber,
              issueDate: nextIssueDate,
              dueDate: nextDueDate,
              currency: nextCurrency,
              subtotal: nextSubtotalStr,
              taxAmount: nextTaxStr,
              totalAmount: nextTotalStr,
              extractedLines: nextLines,
              fieldConfidences: confidence.fieldConfidences,
              overallConfidence: confidence.overallConfidenceString,
              uncertaintyReasons: confidence.uncertaintyReasons,
              duplicateCandidateBillIds,
              correctionHistory: nextCorrections,
              resolutionNote: nextResolutionNote,
              resolvedByUserId: userId,
              resolvedAt: now,
              revision: row.revision + 1,
              updatedAt: now,
            })
            .where(eq(supplierDocumentReviewItems.id, row.id))
            .returning();

          if (!updated) {
            return fail({
              message: t("errors.server.description"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          logger.info("Supplier document review item rejected", {
            reviewId: updated.id,
            companyId: updated.companyId,
            actorUserId: userId,
          });

          return success({
            item: toReviewItemDto(updated),
            createdBillId: null,
            archivedOriginalId: null,
          });
        }

        if (data.action === ReviewResolveAction.SAVE_CORRECTIONS) {
          const [updated] = await tx
            .update(supplierDocumentReviewItems)
            .set({
              documentType: nextDocumentType,
              supplierName: nextSupplierName,
              supplierVatNumber: nextSupplierVat,
              supplierRegistrationNumber: nextSupplierReg,
              supplierIban: nextSupplierIban,
              matchedVendorId: nextMatchedVendorId,
              documentNumber: nextDocumentNumber,
              issueDate: nextIssueDate,
              dueDate: nextDueDate,
              currency: nextCurrency,
              subtotal: nextSubtotalStr,
              taxAmount: nextTaxStr,
              totalAmount: nextTotalStr,
              extractedLines: nextLines,
              fieldConfidences: confidence.fieldConfidences,
              overallConfidence: confidence.overallConfidenceString,
              uncertaintyReasons: confidence.uncertaintyReasons,
              duplicateCandidateBillIds,
              correctionHistory: nextCorrections,
              resolutionNote: nextResolutionNote,
              revision: row.revision + 1,
              updatedAt: now,
            })
            .where(eq(supplierDocumentReviewItems.id, row.id))
            .returning();

          if (!updated) {
            return fail({
              message: t("errors.server.description"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            });
          }

          return success({
            item: toReviewItemDto(updated),
            createdBillId: null,
            archivedOriginalId: null,
          });
        }

        // Action: APPROVE_TO_DRAFT — creates AT MOST ONE BillStatus.DRAFT AP bill, NEVER posts to GL!
        if (!nextSupplierName || !nextIssueDate || !nextCurrency) {
          return fail({
            message: t("errors.missingApprovalFields"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        if (!isSupportedCurrency(nextCurrency)) {
          return fail({
            message: t("errors.invalidCurrency", { currency: nextCurrency }),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const billDateObj = new Date(`${nextIssueDate}T00:00:00Z`);
        const dueDateObj = nextDueDate
          ? new Date(`${nextDueDate}T00:00:00Z`)
          : null;
        if (
          !Number.isFinite(billDateObj.getTime()) ||
          (dueDateObj && !Number.isFinite(dueDateObj.getTime()))
        ) {
          return fail({
            message: t("errors.missingApprovalFields"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const billLinesToInsert =
          nextLines.length > 0
            ? nextLines.map((line, sortOrder) => ({
                description: line.description,
                quantity: roundToFour(Math.abs(line.quantity) || 1),
                unitPrice: roundToFour(Math.abs(line.unitPrice)),
                taxRate: roundToFour(Math.max(0, Math.min(1, line.taxRate))),
                taxAmount: roundToFour(Math.abs(line.taxAmount)),
                lineTotal: roundToFour(Math.abs(line.lineTotal)),
                sortOrder,
              }))
            : nextTotalNum !== null && nextTotalNum > 0
              ? [
                  {
                    description:
                      nextDocumentNumber ??
                      row.sourceFilename ??
                      nextSupplierName,
                    quantity: 1,
                    unitPrice: roundToFour(
                      nextSubtotalNum !== null && nextSubtotalNum >= 0
                        ? nextSubtotalNum
                        : nextTotalNum - (nextTaxNum ?? 0),
                    ),
                    taxRate:
                      nextSubtotalNum &&
                      nextSubtotalNum > 0 &&
                      nextTaxNum !== null &&
                      nextTaxNum >= 0
                        ? roundToFour(Math.min(1, nextTaxNum / nextSubtotalNum))
                        : 0,
                    taxAmount: roundToFour(Math.max(0, nextTaxNum ?? 0)),
                    lineTotal: roundToFour(nextTotalNum),
                    sortOrder: 0,
                  },
                ]
              : [];

        if (billLinesToInsert.length === 0) {
          return fail({
            message: t("errors.missingApprovalFields"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const lineSummary = summarizeBillLines(billLinesToInsert);
        if (!lineSummary.valid) {
          return fail({
            message: t("errors.missingApprovalFields"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const billSubtotal = roundToTwo(lineSummary.subtotal);
        const billTaxAmount = roundToTwo(lineSummary.taxAmount);
        const billTotal = roundToTwo(lineSummary.total);
        const lineSettlement = supportsLineCentSettlement(nextCurrency)
          ? LINE_SETTLEMENT_V1
          : undefined;

        const [createdBill] = await tx
          .insert(paymentBills)
          .values({
            companyId: data.companyId,
            vendorId: nextMatchedVendorId,
            supplierName: nextSupplierName,
            supplierVatNumber: nextSupplierVat,
            billNumber: nextDocumentNumber,
            billDate: billDateObj,
            dueDate: dueDateObj,
            currency: nextCurrency,
            status: BillStatus.DRAFT,
            subtotal: billSubtotal,
            taxAmount: billTaxAmount,
            total: billTotal,
            notes: nextResolutionNote,
            metadata: {
              vendorId: nextMatchedVendorId ?? undefined,
              supplierDocumentReviewId: row.id,
              sourceChannel: row.sourceChannel,
              sourceSha256: row.sourceSha256,
              documentType: nextDocumentType,
              supplierIban: nextSupplierIban ?? undefined,
              lineSettlement,
            },
          })
          .returning();

        if (!createdBill) {
          return fail({
            message: t("errors.server.description"),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }

        await tx.insert(paymentBillLines).values(
          billLinesToInsert.map((line) => ({
            billId: createdBill.id,
            description: line.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            taxRate: line.taxRate,
            taxAmount: line.taxAmount,
            lineTotal: line.lineTotal,
            sortOrder: line.sortOrder,
          })),
        );

        let archivedOriginalId: string | null = null;
        if (
          row.sourceChannel === ReviewSourceChannel.UBL_XML &&
          row.rawPayloadText
        ) {
          const xmlBytes = Buffer.from(row.rawPayloadText, "utf8");
          const documentYear = billDateObj.getUTCFullYear();
          if (
            xmlBytes.length > 0 &&
            documentYear >= 1900 &&
            documentYear <= 9999
          ) {
            const digest = sha256(xmlBytes);
            const country = companyRow?.country?.trim().toUpperCase() ?? null;
            const retention = archiveRetention({
              country,
              documentDate: nextIssueDate,
              accountingYear: documentYear,
              accountingDocument: false,
            });
            const archiveFilename = (
              row.sourceFilename?.trim() ||
              `${nextDocumentNumber ?? `ubl-${row.id.slice(0, 8)}`}.xml`
            ).slice(0, 140);
            const archiveBillNumber = (
              nextDocumentNumber ?? `UBL-${row.id.slice(0, 8)}`
            ).slice(0, 200);

            const [archived] = await tx
              .insert(accountingOriginals)
              .values({
                ...retention,
                companyId: data.companyId,
                billId: createdBill.id,
                documentDate: nextIssueDate,
                documentYear,
                billNumber: archiveBillNumber,
                supplier: nextSupplierName.slice(0, 250),
                amount: billTotal.toFixed(2),
                currency: nextCurrency,
                country,
                filename: archiveFilename.endsWith(".xml")
                  ? archiveFilename
                  : `${archiveFilename}.xml`,
                mimeType: "application/xml",
                extension: "xml",
                length: xmlBytes.length,
                contents: sql`decode(${xmlBytes.toString("hex")}, 'hex')`,
                sha256: digest,
                recordedBy: userId,
                platform,
              })
              .onConflictDoNothing({
                target: [
                  accountingOriginals.companyId,
                  accountingOriginals.billId,
                  accountingOriginals.sha256,
                ],
              })
              .returning({ id: accountingOriginals.id });
            archivedOriginalId = archived?.id ?? null;
          }
        }

        const [updated] = await tx
          .update(supplierDocumentReviewItems)
          .set({
            status: ReviewStatus.APPROVED_TO_DRAFT,
            documentType: nextDocumentType,
            supplierName: nextSupplierName,
            supplierVatNumber: nextSupplierVat,
            supplierRegistrationNumber: nextSupplierReg,
            supplierIban: nextSupplierIban,
            matchedVendorId: nextMatchedVendorId,
            documentNumber: nextDocumentNumber,
            issueDate: nextIssueDate,
            dueDate: nextDueDate,
            currency: nextCurrency,
            subtotal: formatNumeric2(billSubtotal),
            taxAmount: formatNumeric2(billTaxAmount),
            totalAmount: formatNumeric2(billTotal),
            extractedLines: nextLines,
            fieldConfidences: confidence.fieldConfidences,
            overallConfidence: confidence.overallConfidenceString,
            uncertaintyReasons: confidence.uncertaintyReasons,
            duplicateCandidateBillIds,
            correctionHistory: nextCorrections,
            createdBillId: createdBill.id,
            resolutionNote: nextResolutionNote,
            resolvedByUserId: userId,
            resolvedAt: now,
            revision: row.revision + 1,
            updatedAt: now,
          })
          .where(eq(supplierDocumentReviewItems.id, row.id))
          .returning();

        if (!updated) {
          return fail({
            message: t("errors.server.description"),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }

        logger.info("Supplier document review approved to draft AP bill", {
          reviewId: updated.id,
          companyId: updated.companyId,
          createdBillId: createdBill.id,
          archivedOriginalId,
          lineCount: billLinesToInsert.length,
        });

        return success({
          item: toReviewItemDto(updated),
          createdBillId: createdBill.id,
          archivedOriginalId,
        });
      });
    } catch (error) {
      logger.error(
        "Failed to resolve supplier document review item",
        parseError(error),
      );
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
