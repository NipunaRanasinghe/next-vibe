import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq } from "drizzle-orm";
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
import {
  type InboundUblValidationIssue,
  MAX_INBOUND_UBL_BYTES,
  parseInboundUblXml,
} from "@/finance/e-invoice/inbound-ubl";

import { evaluateDocumentConfidence } from "../confidence";
import { supplierDocumentReviewItems } from "../db";
import {
  ReviewDocumentType,
  type ReviewDocumentTypeValue,
  type ReviewExtractedLine,
  reviewExtractedLineSchema,
  ReviewSourceChannel,
  type ReviewSourceChannelValue,
  ReviewStatus,
} from "../enum";
import { scopedTranslation } from "../i18n";
import {
  findDuplicateBillCandidates,
  formatNumeric2,
  matchVendorForCompany,
  toReviewItemDto,
} from "../shared";
import type {
  ReviewIntakeRequestOutput,
  ReviewIntakeResponseOutput,
} from "./definition";

const linesArraySchema = z.array(reviewExtractedLineSchema).max(500);
const confidenceHintsSchema = z.record(z.string(), z.number().min(0).max(1));

function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function parseLinesInput(
  raw: ReviewIntakeRequestOutput["extractedLines"],
): { ok: true; lines: ReviewExtractedLine[] } | { ok: false } {
  if (raw === undefined) {
    return { ok: true, lines: [] };
  }
  if (Array.isArray(raw)) {
    const parsed = linesArraySchema.safeParse(raw);
    return parsed.success ? { ok: true, lines: parsed.data } : { ok: false };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, lines: [] };
  }
  try {
    const parsed = linesArraySchema.safeParse(JSON.parse(trimmed));
    return parsed.success ? { ok: true, lines: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

function parseHintsInput(
  raw: ReviewIntakeRequestOutput["rawConfidenceHints"],
): { ok: true; hints: Record<string, number> } | { ok: false } {
  if (raw === undefined) {
    return { ok: true, hints: {} };
  }
  if (typeof raw !== "string") {
    const parsed = confidenceHintsSchema.safeParse(raw);
    return parsed.success ? { ok: true, hints: parsed.data } : { ok: false };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, hints: {} };
  }
  try {
    const parsed = confidenceHintsSchema.safeParse(JSON.parse(trimmed));
    return parsed.success ? { ok: true, hints: parsed.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

export class SupplierDocumentReviewIntakeRepository {
  static async intake(
    userId: string,
    data: ReviewIntakeRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage = defaultLocale,
  ): Promise<ResponseType<ReviewIntakeResponseOutput>> {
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

      const rawXml = data.ublXml ?? "";
      let sourceChannel: typeof ReviewSourceChannelValue;
      let documentType: typeof ReviewDocumentTypeValue;
      let sourceFilename: string | null = data.sourceFilename?.trim() || null;
      let sourceMimeType: string | null = data.sourceMimeType?.trim() || null;
      let sourceSha256: string;
      let rawPayloadText: string | null;
      let supplierName: string | null;
      let supplierVatNumber: string | null;
      let supplierRegistrationNumber: string | null;
      let supplierIban: string | null;
      let buyerVatNumber: string | null;
      let documentNumber: string | null;
      let issueDate: string | null;
      let dueDate: string | null;
      let currency: string | null;
      let subtotal: number | null;
      let taxAmount: number | null;
      let totalAmount: number | null;
      let extractedLines: ReviewExtractedLine[];
      let ublValidationIssues: InboundUblValidationIssue[] = [];
      let rawConfidenceHints: Record<string, number> = {};

      if (rawXml.trim().length > 0) {
        const parsed = parseInboundUblXml(rawXml);
        if (!parsed.ok) {
          return fail({
            message: t("errors.invalidXml", { detail: parsed.message }),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }
        const doc = parsed.document;
        sourceChannel = ReviewSourceChannel.UBL_XML;
        documentType =
          doc.documentType === "CREDIT_NOTE"
            ? ReviewDocumentType.CREDIT_NOTE
            : ReviewDocumentType.INVOICE;
        sourceFilename =
          sourceFilename ?? `${doc.documentNumber ?? "ubl-invoice"}.xml`;
        sourceMimeType = sourceMimeType ?? "application/xml";
        sourceSha256 = sha256Hex(rawXml);
        rawPayloadText =
          Buffer.byteLength(rawXml, "utf8") <= MAX_INBOUND_UBL_BYTES
            ? rawXml
            : null;
        supplierName = doc.supplier.name;
        supplierVatNumber = doc.supplier.vatNumber;
        supplierRegistrationNumber =
          doc.supplier.registrationNumber ?? doc.supplier.taxId;
        supplierIban = doc.paymentMeans.iban;
        buyerVatNumber = doc.customer.vatNumber;
        documentNumber = doc.documentNumber;
        issueDate = doc.issueDate;
        dueDate = doc.dueDate;
        currency = doc.currency;
        subtotal =
          doc.totals.taxExclusiveAmount ?? doc.totals.lineExtensionAmount;
        taxAmount = doc.totals.taxAmount;
        totalAmount = doc.totals.payableAmount ?? doc.totals.taxInclusiveAmount;
        extractedLines = doc.lines.map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxRate: line.taxRate,
          taxAmount: line.taxAmount,
          lineTotal: line.lineTotal,
          ...(line.vatCategory ? { vatCategory: line.vatCategory } : {}),
        }));
        ublValidationIssues = doc.validationIssues;
      } else {
        const linesParsed = parseLinesInput(data.extractedLines);
        const hintsParsed = parseHintsInput(data.rawConfidenceHints);
        if (!linesParsed.ok || !hintsParsed.ok) {
          return fail({
            message: t("errors.validation.description"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        const hasAnyField = Boolean(
          data.supplierName?.trim() ||
          data.supplierVatNumber?.trim() ||
          data.documentNumber?.trim() ||
          data.issueDate ||
          data.totalAmount !== undefined ||
          linesParsed.lines.length > 0 ||
          sourceFilename,
        );
        if (!hasAnyField) {
          return fail({
            message: t("errors.missingPayload"),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
        }

        sourceChannel = data.sourceChannel ?? ReviewSourceChannel.MANUAL_INTAKE;
        documentType = data.documentType ?? ReviewDocumentType.INVOICE;
        supplierName = data.supplierName?.trim() || null;
        supplierVatNumber = data.supplierVatNumber?.trim() || null;
        supplierRegistrationNumber =
          data.supplierRegistrationNumber?.trim() || null;
        supplierIban = data.supplierIban?.trim() || null;
        buyerVatNumber = data.buyerVatNumber?.trim() || null;
        documentNumber = data.documentNumber?.trim() || null;
        issueDate = data.issueDate ?? null;
        dueDate = data.dueDate ?? null;
        currency = data.currency ? data.currency.trim().toUpperCase() : null;
        subtotal = data.subtotal ?? null;
        taxAmount = data.taxAmount ?? null;
        totalAmount = data.totalAmount ?? null;
        extractedLines = linesParsed.lines;
        rawConfidenceHints = hintsParsed.hints;

        const canonicalPayload = JSON.stringify({
          sourceChannel,
          documentType,
          sourceFilename,
          supplierName,
          supplierVatNumber,
          supplierRegistrationNumber,
          supplierIban,
          buyerVatNumber,
          documentNumber,
          issueDate,
          dueDate,
          currency,
          subtotal,
          taxAmount,
          totalAmount,
          extractedLines,
        });
        sourceSha256 = sha256Hex(canonicalPayload);
        rawPayloadText =
          Buffer.byteLength(canonicalPayload, "utf8") <= MAX_INBOUND_UBL_BYTES
            ? canonicalPayload
            : null;
      }

      return await db.transaction(async (tx) => {
        const locked = await lockLedgerCompany(tx, data.companyId);
        if (!locked) {
          return fail({
            message: t("errors.forbidden.description"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }

        const [companyRow] = await tx
          .select({ vatNumber: companies.vatNumber })
          .from(companies)
          .where(eq(companies.id, data.companyId))
          .limit(1);

        if (!data.forceDuplicate) {
          const [existing] = await tx
            .select()
            .from(supplierDocumentReviewItems)
            .where(
              and(
                eq(supplierDocumentReviewItems.companyId, data.companyId),
                eq(supplierDocumentReviewItems.sourceSha256, sourceSha256),
              ),
            )
            .orderBy(desc(supplierDocumentReviewItems.createdAt))
            .limit(1);
          if (existing) {
            return success({
              item: toReviewItemDto(existing),
              reused: true,
            });
          }
        }

        const matchedVendor = await matchVendorForCompany(tx, data.companyId, {
          name: supplierName,
          vatNumber: supplierVatNumber,
          registrationNumber: supplierRegistrationNumber,
        });

        const duplicateCandidateBillIds = await findDuplicateBillCandidates(
          tx,
          {
            companyId: data.companyId,
            sourceSha256,
            supplierName,
            supplierVatNumber,
            documentNumber,
          },
        );

        const confidence = evaluateDocumentConfidence({
          sourceChannel,
          supplierName,
          supplierVatNumber,
          supplierRegistrationNumber,
          supplierIban,
          matchedVendorId: matchedVendor?.id ?? null,
          buyerVatNumber,
          companyVatNumber: companyRow?.vatNumber ?? null,
          documentNumber,
          issueDate,
          dueDate,
          currency,
          subtotal,
          taxAmount,
          totalAmount,
          lines: extractedLines,
          ublValidationIssues,
          rawConfidenceHints,
          duplicateCandidateBillIds,
        });

        const [inserted] = await tx
          .insert(supplierDocumentReviewItems)
          .values({
            companyId: data.companyId,
            sourceChannel,
            status: ReviewStatus.PENDING_REVIEW,
            documentType,
            sourceFilename,
            sourceMimeType,
            sourceSha256,
            rawPayloadText,
            supplierName,
            supplierVatNumber,
            supplierRegistrationNumber,
            supplierIban,
            matchedVendorId: matchedVendor?.id ?? null,
            documentNumber,
            issueDate,
            dueDate,
            currency,
            subtotal: formatNumeric2(subtotal),
            taxAmount: formatNumeric2(taxAmount),
            totalAmount: formatNumeric2(totalAmount),
            extractedLines,
            fieldConfidences: confidence.fieldConfidences,
            overallConfidence: confidence.overallConfidenceString,
            uncertaintyReasons: confidence.uncertaintyReasons,
            duplicateCandidateBillIds,
            correctionHistory: [],
            submittedByUserId: userId,
            revision: 1,
          })
          .returning();

        if (!inserted) {
          return fail({
            message: t("errors.server.description"),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }

        logger.info("Supplier document queued for human review", {
          reviewId: inserted.id,
          companyId: inserted.companyId,
          sourceChannel: inserted.sourceChannel,
          overallConfidence: inserted.overallConfidence,
          uncertaintyCount: inserted.uncertaintyReasons.length,
          duplicateCount: inserted.duplicateCandidateBillIds.length,
        });

        return success({
          item: toReviewItemDto(inserted),
          reused: false,
        });
      });
    } catch (error) {
      logger.error(
        "Failed to intake supplier document for review",
        parseError(error),
      );
      return fail({
        message: t("errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
