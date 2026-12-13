/**
 * OSS / IOSS worksheet from the issued sales documents. Credit notes take
 * the customer and supply day of the invoice they correct.
 */

import "server-only";

import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { CompanyMemberRole } from "@/companies/enum";
import { paymentInvoiceLines, paymentInvoices } from "@/payment/db";
import { InvoiceStatus } from "@/payment/enum";

import { VatTreatment } from "../../compliance/enum";
import {
  type LegalSnapshot,
  readLegalSnapshot,
} from "../../compliance/legal-snapshot";
import {
  aggregateOss,
  buildOssCsv,
  type OssDocument,
  type OssDocumentLine,
  type OssSchemeKey,
  parseOssPeriod,
  periodKeyOf,
} from "../calculator";
import { OssExclusion, OssScheme } from "../enum";
import { EU_OSS, isEuMemberState } from "../profile";
import { intlFail, loadIntlTaxCompany } from "../shared";
import type { OssReturnRequest, OssReturnResponse } from "./definition";

const MAX_DOCUMENTS = 20_000;
const CHUNK = 1_000;
const OSS_EXCLUSION_KEYS = [
  "DOMESTIC",
  "B2B",
  "OUTSIDE_SCHEME",
  "NOT_TAXED",
  "NO_COUNTRY",
] as const satisfies readonly (keyof typeof OssExclusion)[];

const SCHEME_KEYS: Record<
  (typeof OssScheme)[keyof typeof OssScheme],
  OssSchemeKey
> = {
  [OssScheme.UNION]: "UNION",
  [OssScheme.NON_UNION]: "NON_UNION",
  [OssScheme.IMPORT]: "IMPORT",
};

const correctionMetadata = z.object({ originalInvoiceId: z.uuid() });
/** Sales documents flag goods shipped from outside the EU (import scheme). */
const importMetadata = z.object({ importScheme: z.literal(true) });

export class OssReturnRepository {
  static async prepare(
    data: OssReturnRequest,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<OssReturnResponse>> {
    const scheme = SCHEME_KEYS[data.scheme];
    const monthly = scheme === "IMPORT";
    const periodValue =
      data.period && data.period.length > 0
        ? data.period
        : periodKeyOf(new Date().toISOString().slice(0, 10), monthly);
    const period = parseOssPeriod(periodValue, monthly);
    if (!period) {
      return intlFail(
        locale,
        "errors.periodFormat",
        ErrorResponseTypes.VALIDATION_ERROR,
      );
    }
    try {
      const company = await loadIntlTaxCompany(
        userId,
        data.companyId,
        CompanyMemberRole.VIEWER,
        logger,
        locale,
      );
      if (!company.success) {
        return company;
      }
      const established = isEuMemberState(company.data.country);
      if (
        (scheme === "UNION" && !established) ||
        (scheme === "NON_UNION" && established)
      ) {
        return intlFail(
          locale,
          "errors.schemeNotApplicable",
          ErrorResponseTypes.VALIDATION_ERROR,
          {
            country: company.data.country,
          },
        );
      }

      const supplyDay = sql<string>`coalesce(${paymentInvoices.metadata}->'legal'->>'supplyDate', ${paymentInvoices.invoiceDate}::text)`;
      const rows = await db
        .select({
          id: paymentInvoices.id,
          currency: paymentInvoices.currency,
          invoiceDate: paymentInvoices.invoiceDate,
          metadata: paymentInvoices.metadata,
        })
        .from(paymentInvoices)
        .where(
          and(
            eq(paymentInvoices.companyId, data.companyId),
            notInArray(paymentInvoices.status, [
              InvoiceStatus.DRAFT,
              InvoiceStatus.VOID,
            ]),
            sql`${supplyDay} between ${period.from} and ${period.through}`,
          ),
        )
        .limit(MAX_DOCUMENTS + 1);
      if (rows.length > MAX_DOCUMENTS) {
        return intlFail(
          locale,
          "errors.tooMany",
          ErrorResponseTypes.VALIDATION_ERROR,
        );
      }

      // Originals of credit notes, wherever their period lies.
      const originalIds = new Set<string>();
      for (const row of rows) {
        const parsed = correctionMetadata.safeParse(row.metadata);
        if (parsed.success) {
          originalIds.add(parsed.data.originalInvoiceId);
        }
      }
      const originals = new Map<
        string,
        { legal: LegalSnapshot | null; invoiceDate: string }
      >();
      if (originalIds.size > 0) {
        const found = await db
          .select({
            id: paymentInvoices.id,
            invoiceDate: paymentInvoices.invoiceDate,
            metadata: paymentInvoices.metadata,
          })
          .from(paymentInvoices)
          .where(
            and(
              eq(paymentInvoices.companyId, data.companyId),
              inArray(paymentInvoices.id, [...originalIds]),
            ),
          );
        for (const original of found) {
          originals.set(original.id, {
            legal: readLegalSnapshot(original.metadata),
            invoiceDate: original.invoiceDate,
          });
        }
      }

      const linesByDoc = new Map<string, OssDocumentLine[]>();
      const ids = rows.map((row) => row.id);
      for (let start = 0; start < ids.length; start += CHUNK) {
        const lines = await db
          .select({
            invoiceId: paymentInvoiceLines.invoiceId,
            taxRate: paymentInvoiceLines.taxRate,
            taxAmount: paymentInvoiceLines.taxAmount,
            lineTotal: paymentInvoiceLines.lineTotal,
          })
          .from(paymentInvoiceLines)
          .where(
            inArray(
              paymentInvoiceLines.invoiceId,
              ids.slice(start, start + CHUNK),
            ),
          );
        for (const line of lines) {
          const list = linesByDoc.get(line.invoiceId) ?? [];
          list.push({
            taxRate: line.taxRate,
            taxAmount: line.taxAmount,
            lineTotal: line.lineTotal,
          });
          linesByDoc.set(line.invoiceId, list);
        }
      }

      const docs: OssDocument[] = rows.map((row) => {
        const correction = correctionMetadata.safeParse(row.metadata);
        const original = correction.success
          ? originals.get(correction.data.originalInvoiceId)
          : undefined;
        const legal = original
          ? original.legal
          : readLegalSnapshot(row.metadata);
        const ownSupply = legal?.supplyDate ?? row.invoiceDate;
        return {
          id: row.id,
          currency: row.currency,
          customerCountry: legal?.customer?.country ?? null,
          customerVatId: legal?.customer?.vatNumber ?? null,
          vatCharged: legal?.treatment === VatTreatment.DOMESTIC,
          supplyDate: correction.success ? row.invoiceDate : ownSupply,
          correctsSupplyDate: original
            ? (original.legal?.supplyDate ?? original.invoiceDate)
            : null,
          importedGoods: importMetadata.safeParse(row.metadata).success,
          lines: linesByDoc.get(row.id) ?? [],
        };
      });

      const aggregate = aggregateOss(
        docs,
        scheme,
        company.data.country,
        period,
      );
      const filing = [...aggregate.rows, ...aggregate.corrections].filter(
        (row) => row.currency === EU_OSS.filingCurrency,
      );
      const filingNet = aggregate.rows
        .filter((row) => row.currency === EU_OSS.filingCurrency)
        .reduce((sum, row) => sum + row.netCents, 0);
      return success({
        companyName: company.data.name,
        reportPeriod: period.key,
        from: period.from,
        through: period.through,
        filingCurrency: EU_OSS.filingCurrency,
        rows: aggregate.rows,
        corrections: aggregate.corrections,
        excluded: OSS_EXCLUSION_KEYS.filter(
          (reason) => aggregate.excluded[reason] > 0,
        ).map((reason) => ({
          reason: OssExclusion[reason],
          count: aggregate.excluded[reason],
        })),
        totalVatCents: filing.reduce((sum, row) => sum + row.vatCents, 0),
        thresholdExceededInPeriod:
          scheme === "UNION" && filingNet > EU_OSS.thresholdCents,
        nonFilingCurrencies: [
          ...new Set(
            [...aggregate.rows, ...aggregate.corrections]
              .map((row) => row.currency)
              .filter((currency) => currency !== EU_OSS.filingCurrency),
          ),
        ],
        csv: buildOssCsv(aggregate.rows, aggregate.corrections),
        legalBasis: EU_OSS.legalBasis,
      });
    } catch (error) {
      logger.error("OSS worksheet failed", parseError(error));
      return intlFail(
        locale,
        "errors.server.description",
        ErrorResponseTypes.INTERNAL_ERROR,
      );
    }
  }
}
