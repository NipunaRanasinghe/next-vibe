import "server-only";

import { createHash } from "node:crypto";

import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import {
  type CountryLanguage,
  CurrenciesArr,
} from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import {
  accountNodes,
  journalEntries,
  journalEntryLines,
} from "@/chart-of-accounts/db";
import {
  AccountSubtype,
  AccountType,
  JournalEntryStatus,
  JournalSourceType,
  LineType,
} from "@/chart-of-accounts/enum";
import { lookupExchangeRate } from "@/chart-of-accounts/exchange-rates/ecb";
import {
  type AutoPostLine,
  postJournalEntry,
} from "@/chart-of-accounts/shared/auto-post";
import {
  journalAmountUnits,
  validateJournalLines,
} from "@/chart-of-accounts/shared/journal-validation";
import {
  findOpenPeriod,
  type LedgerTransaction,
  lockLedgerCompany,
} from "@/chart-of-accounts/shared/ledger-write";
import {
  isCompanyOwnerUser,
  loadCompanyOwnerEquityAccounts,
} from "@/chart-of-accounts/shared/owner-equity-db";
import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { creditPacks, creditTransactions, creditWallets } from "@/credits/db";
import { CreditPackType, CreditTransactionType } from "@/credits/enum";
import { nextCompanyInvoiceSequence } from "@/finance/document-number";
import { supplierEvidenceRecords } from "@/finance/supplier-evidence/db";
import { catalogProducts } from "@/products/db";
import { evaluateInvoiceIssue } from "@/tax/compliance/invoice-issue";
import { CompanyTaxRegime } from "@/tax/regime/enum";
import { getCompanyTaxRegime } from "@/tax/regime/policy";

import {
  paymentInvoiceLines,
  paymentInvoices,
  paymentTransactions,
} from "../db";
import {
  CheckoutMode,
  InvoiceStatus,
  PaymentProvider,
  PaymentStatus,
} from "../enum";
import { paymentEnv } from "../env";
import { findCheckoutDraftForUpdate } from "../invoice/checkout-drafts";
import { minorToDecimal } from "../money";
import { germanSmallBusinessRevenueCode } from "./constants";
import {
  paymentAccountingEvidence,
  paymentAccountingOffers,
  paymentAccountingPostings,
  paymentAccountingRecognitionPolicies,
  paymentAccountingRecognitions,
  paymentAccountingServiceRecognitions,
} from "./db";
import type definition from "./definition";
import { type AccountingEvidence, merchantCredentialId } from "./evidence";
import type { scopedTranslation } from "./i18n";
import { matchAccountingTransaction } from "./match-transaction";
import { providerIssuedFor, providerIssuesInvoice } from "./provider-document";
import { readSaleCarryingAmount } from "./recognition/carrying-amount";
import {
  type RecognizedPackRefund,
  resolveRecognizedPackRefund,
} from "./recognized-pack-refund";
import { allocateVerifiedRefund } from "./refund-allocation";
import {
  companyDocumentDay,
  documentDayDate,
  findSaleDocument,
  issueProviderDocument,
  ProviderDocumentIssuer,
} from "./sale-document";

type Offer = typeof paymentAccountingOffers.$inferSelect;
type Evidence = typeof paymentAccountingEvidence.$inferSelect;

interface ReviewedSale {
  transactionId: string;
  mappingId: string;
  merchantId: string;
  currency: string;
}

export type SalesAccountingResult =
  | {
      status: "posted" | "alreadyPosted";
      invoiceId: string | null;
      journalEntryId: string;
    }
  | {
      status: "feeBillLinked";
      billId: string;
    }
  | {
      status: "ready";
      currency: string;
      grossMinor: number;
      netMinor: number;
      taxMinor: number;
      feeMinor: number | null;
      recognizedMinor?: number;
      remainingLiabilityMinor?: number;
      sale?: ReviewedSale;
    }
  | {
      status:
        | "forbidden"
        | "missingEvidence"
        | "missingMapping"
        | "unsupportedCurrency"
        | "unmatchedTransaction"
        | "unverifiedTax"
        | "invalidAccounts"
        | "periodClosed"
        | "unverifiedRefundAllocation"
        | "deferredRefundNeedsReview"
        | "feeNeedsBill"
        | "taxRegimeConflict"
        | "inconsistentEvidence"
        | "postingFailed";
      invoiceId?: string;
      creditsConsumed?: number;
      creditsGranted?: number;
      recognizedMinor?: number;
      remainingLiabilityMinor?: number;
      currency?: string;
    };

const prepaidOffer = z.object({
  type: z.enum(["credit_pack", "subscription"]),
});
const purchasedPack = z.object({ type: z.literal("credit_pack") });
/** What a promoted checkout draft keeps (callback type, checkout ids) */
const checkoutDraftMetadata = z.record(z.string(), z.json());
const maximumInvoiceMinor = 9_999_999_999;

/** Translate each side cumulatively so a split never changes the translated total. */
function translateProcessorLines(
  lines: AutoPostLine[],
  functionalCurrency: string,
  rate: number,
): AutoPostLine[] {
  if (lines.every(({ currency }) => currency === functionalCurrency)) {
    return lines;
  }
  const nativeUnits = { debit: 0, credit: 0 };
  const rateUnits = BigInt(Math.round(rate * 100_000_000));
  const translate = (minor: number): bigint =>
    (BigInt(minor) * rateUnits + BigInt(500_000)) / BigInt(1_000_000);
  return lines.map((line) => {
    const side = line.type === LineType.DEBIT ? "debit" : "credit";
    const previous = translate(nativeUnits[side]);
    nativeUnits[side] += Math.round(line.amount * 100);
    return {
      ...line,
      functionalCurrency,
      exchangeRate: rate,
      functionalAmount:
        Number(translate(nativeUnits[side]) - previous) / 10_000,
    };
  });
}

async function translateDeferredRefund(
  tx: LedgerTransaction,
  sale: typeof paymentAccountingPostings.$inferSelect,
  offer: Offer,
  lines: AutoPostLine[],
  functionalCurrency: string,
  refund: RecognizedPackRefund | undefined,
): Promise<AutoPostLine[] | undefined> {
  const carrying = await readSaleCarryingAmount(
    tx,
    sale,
    offer.considerationAccountId,
    functionalCurrency,
  );
  if (!carrying) {
    return undefined;
  }
  const released = new Map<string, { minor: number; units: bigint }>();
  const recognition = paymentAccountingRecognitions;
  for (const { account, minor } of refund?.revenue ?? []) {
    const rows = await tx
      .select({ line: journalEntryLines })
      .from(recognition)
      .innerJoin(
        journalEntryLines,
        eq(journalEntryLines.journalEntryId, recognition.journalEntryId),
      )
      .where(
        and(
          eq(recognition.postingId, sale.id),
          eq(journalEntryLines.accountId, account.id),
          eq(journalEntryLines.type, LineType.CREDIT),
        ),
      );
    let units = BigInt(0);
    let nativeMinor = 0;
    for (const { line } of rows) {
      const amount =
        line.functionalAmount && journalAmountUnits(line.functionalAmount);
      if (
        !amount ||
        line.currency !== sale.currency ||
        line.functionalCurrency !== functionalCurrency ||
        line.exchangeRate !== carrying.rate
      ) {
        return undefined;
      }
      units += amount;
      nativeMinor += Math.round(line.amount * 100);
    }
    if (nativeMinor !== minor) {
      return undefined;
    }
    released.set(account.id, { minor, units });
  }
  const remaining =
    carrying.units -
    [...released.values()].reduce(
      (total, { units }) => total + units,
      BigInt(0),
    );
  const liabilityMinor = refund?.liabilityMinor ?? sale.netMinor;
  if (
    remaining < BigInt(0) ||
    (remaining === BigInt(0)) !== (liabilityMinor === 0)
  ) {
    return undefined;
  }
  released.set(offer.considerationAccountId, {
    units: remaining,
    minor: liabilityMinor,
  });

  let balance = BigInt(0);
  const translated: AutoPostLine[] = [];
  for (const line of lines) {
    const historical = line.accountNodeId && released.get(line.accountNodeId);
    if (
      historical &&
      (line.type !== LineType.DEBIT || line.amount !== historical.minor / 100)
    ) {
      return undefined;
    }
    const units = historical
      ? historical.units
      : line.functionalAmount && journalAmountUnits(line.functionalAmount);
    if (!units) {
      return undefined;
    }
    balance += line.type === LineType.DEBIT ? units : -units;
    translated.push(
      historical
        ? {
            ...line,
            functionalAmount: Number(units) / 10_000,
            exchangeRate: carrying.rate,
          }
        : line,
    );
  }
  if (balance === BigInt(0)) {
    return translated;
  }
  const gain = balance > BigInt(0);
  const subtype = gain
    ? AccountSubtype.FINANCIAL_INCOME
    : AccountSubtype.FINANCIAL_EXPENSE;
  const [account] = await tx
    .select({ id: accountNodes.id })
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, sale.companyId),
        eq(accountNodes.subtype, subtype),
        eq(accountNodes.isActive, true),
        eq(accountNodes.isPostable, true),
      ),
    )
    .orderBy(accountNodes.code, accountNodes.id)
    .limit(1);
  if (!account) {
    return undefined;
  }
  translated.push({
    subtype,
    accountNodeId: account.id,
    type: gain ? LineType.CREDIT : LineType.DEBIT,
    amount: Math.abs(Number(balance)) / 10_000,
    currency: functionalCurrency,
  });
  return translated;
}

async function resolveAccounts(
  tx: LedgerTransaction,
  offer: Offer,
): Promise<
  | {
      receivable: typeof accountNodes.$inferSelect;
      clearing: typeof accountNodes.$inferSelect;
      consideration: typeof accountNodes.$inferSelect;
      vat: typeof accountNodes.$inferSelect | undefined;
      expense: typeof accountNodes.$inferSelect | undefined;
    }
  | undefined
> {
  const ids = [
    offer.receivableAccountId,
    offer.clearingAccountId,
    offer.considerationAccountId,
    offer.vatAccountId,
    offer.expenseAccountId,
  ].filter((id) => id !== null);
  if (ids.length !== new Set(ids).size) {
    return undefined;
  }
  const accounts = await tx
    .select()
    .from(accountNodes)
    .where(
      and(
        eq(accountNodes.companyId, offer.companyId),
        eq(accountNodes.isActive, true),
        eq(accountNodes.isPostable, true),
        inArray(accountNodes.id, ids),
      ),
    );
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const receivable = byId.get(offer.receivableAccountId);
  const clearing = byId.get(offer.clearingAccountId);
  const consideration = byId.get(offer.considerationAccountId);
  const vat = offer.vatAccountId ? byId.get(offer.vatAccountId) : undefined;
  const expense = offer.expenseAccountId
    ? byId.get(offer.expenseAccountId)
    : undefined;
  const validClearing =
    (clearing?.type === AccountType.ASSET &&
      clearing.subtype === AccountSubtype.CURRENT_ASSET) ||
    clearing?.type === AccountType.EQUITY;
  if (
    receivable?.type !== AccountType.ASSET ||
    receivable.subtype !== AccountSubtype.ACCOUNTS_RECEIVABLE ||
    !validClearing ||
    consideration?.type !==
      (offer.recognition === "deferred"
        ? AccountType.LIABILITY
        : AccountType.REVENUE) ||
    (offer.vatAccountId &&
      (vat?.type !== AccountType.LIABILITY ||
        vat.subtype !== AccountSubtype.VAT_PAYABLE)) ||
    (offer.expenseAccountId && expense?.type !== AccountType.EXPENSE)
  ) {
    return undefined;
  }
  return { receivable, clearing, consideration, vat, expense };
}

export class SalesAccountingRepository {
  static async saveOffer(
    userId: string,
    input: Omit<
      typeof paymentAccountingOffers.$inferInsert,
      "id" | "createdAt"
    >,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<
    | { status: "saved"; id: string }
    | {
        status:
          | "forbidden"
          | "invalidAccounts"
          | "missingProduct"
          | "unsupportedCurrency"
          | "conflict";
      }
  > {
    const access = await CompanyAuthRepository.requireMember(
      userId,
      input.companyId,
      CompanyMemberRole.ACCOUNTANT,
      logger,
      locale,
    );
    if (!access.success) {
      return { status: "forbidden" };
    }
    return db.transaction(async (tx) => {
      const company = await lockLedgerCompany(tx, input.companyId);
      if (
        !company ||
        !CurrenciesArr.some((currency) => currency === input.currency)
      ) {
        return { status: "unsupportedCurrency" };
      }
      const [product] = await tx
        .select({
          id: catalogProducts.id,
          tax: catalogProducts.defaultTaxRate,
          sku: catalogProducts.sku,
        })
        .from(catalogProducts)
        .where(
          and(
            eq(catalogProducts.id, input.productId),
            eq(catalogProducts.companyId, input.companyId),
            eq(catalogProducts.isActive, true),
          ),
        );
      if (!product?.sku || (input.allowUnstatedZeroTax && product.tax !== 0)) {
        return { status: "missingProduct" };
      }
      const [mapping] = await tx
        .insert(paymentAccountingOffers)
        .values({ ...input, active: true })
        .onConflictDoNothing()
        .returning();
      if (!mapping) {
        return { status: "conflict" };
      }
      const accounts = await resolveAccounts(tx, mapping);
      const cashRevenue =
        accounts?.consideration.code === germanSmallBusinessRevenueCode;
      if (
        !accounts ||
        (cashRevenue &&
          (company.country !== "DE" ||
            company.currency !== "EUR" ||
            product.tax !== 0 ||
            (await getCompanyTaxRegime(tx, input.companyId, new Date()))
              .code !== CompanyTaxRegime.DE_SMALL_BUSINESS))
      ) {
        await tx
          .delete(paymentAccountingOffers)
          .where(eq(paymentAccountingOffers.id, mapping.id));
        return { status: "invalidAccounts" };
      }
      return { status: "saved", id: mapping.id };
    });
  }

  static async postConfigured(
    evidenceId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<SalesAccountingResult> {
    const [evidence] = await db
      .select()
      .from(paymentAccountingEvidence)
      .where(eq(paymentAccountingEvidence.id, evidenceId));
    if (!evidence) {
      return { status: "missingEvidence" };
    }
    let companyId: string | undefined;
    if (evidence.sourceKind === "sale") {
      const mappings = await db
        .select({
          companyId: paymentAccountingOffers.companyId,
          currency: paymentAccountingOffers.currency,
          active: paymentAccountingOffers.active,
        })
        .from(paymentAccountingOffers)
        .where(
          and(
            eq(paymentAccountingOffers.provider, evidence.provider),
            eq(paymentAccountingOffers.merchantId, evidence.merchantId),
            eq(paymentAccountingOffers.offerId, evidence.offerId ?? ""),
          ),
        );
      const exact = mappings.find(
        ({ currency }) => currency === evidence.currency,
      );
      if (!exact?.active) {
        logger.warn(
          "Sale posting needs an active exact merchant offer mapping",
          {
            provider: evidence.provider,
            offerId: evidence.offerId,
            currency: evidence.currency,
            exactMappingInactive: exact !== undefined,
            activeCurrencies: mappings
              .filter(({ active }) => active)
              .map(({ currency }) => currency)
              .toSorted(),
          },
        );
        return { status: "missingMapping" };
      }
      companyId = exact.companyId;
    } else if (evidence.paymentIntentId) {
      const [original] = await db
        .select({ companyId: paymentAccountingPostings.companyId })
        .from(paymentAccountingPostings)
        .innerJoin(
          paymentTransactions,
          eq(paymentTransactions.id, paymentAccountingPostings.transactionId),
        )
        .where(
          and(
            eq(paymentAccountingPostings.sourceKind, "sale"),
            eq(paymentAccountingPostings.provider, evidence.provider),
            eq(paymentAccountingPostings.merchantId, evidence.merchantId),
            evidence.sourceKind === "fee" &&
              evidence.provider === PaymentProvider.STRIPE
              ? undefined
              : eq(paymentAccountingPostings.currency, evidence.currency),
            eq(
              paymentTransactions.providerPaymentIntentId,
              evidence.paymentIntentId,
            ),
          ),
        );
      companyId = original?.companyId;
    }
    if (!companyId) {
      return {
        status:
          evidence.sourceKind === "fee" ? "feeNeedsBill" : "missingMapping",
      };
    }
    const [company] = await db
      .select({ owner: companies.ownerUserId })
      .from(companies)
      .where(eq(companies.id, companyId));
    if (!company?.owner) {
      return { status: "forbidden" };
    }
    const result = await this.reconcile(
      company.owner,
      companyId,
      evidenceId,
      false,
      logger,
      locale,
    );
    // Fees of the payment post after its sale, refund or dispute: the sale's
    // processing fees, and issuer alert or dispute fees Whop charges later.
    if (
      evidence.sourceKind !== "fee" &&
      (result.status === "posted" || result.status === "alreadyPosted")
    ) {
      const transaction = await matchAccountingTransaction(db, evidence);
      if (transaction?.providerPaymentIntentId) {
        const fees = await db
          .select({ id: paymentAccountingEvidence.id })
          .from(paymentAccountingEvidence)
          .where(
            and(
              eq(paymentAccountingEvidence.provider, evidence.provider),
              eq(paymentAccountingEvidence.merchantId, evidence.merchantId),
              eq(paymentAccountingEvidence.sourceKind, "fee"),
              eq(
                paymentAccountingEvidence.paymentIntentId,
                transaction.providerPaymentIntentId,
              ),
            ),
          );
        for (const fee of fees) {
          await this.reconcile(
            company.owner,
            companyId,
            fee.id,
            false,
            logger,
            locale,
          );
        }
      }
    }
    return result;
  }

  static async list(
    userId: string,
    companyId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<
    { status: "forbidden" } | { status: "listed"; evidence: Evidence[] }
  > {
    const access = await CompanyAuthRepository.requireMember(
      userId,
      companyId,
      CompanyMemberRole.ACCOUNTANT,
      logger,
      locale,
    );
    if (!access.success) {
      return { status: "forbidden" };
    }
    const source = paymentAccountingEvidence;
    const mappings = paymentAccountingOffers;
    const postings = paymentAccountingPostings;
    const transactions = paymentTransactions;
    const evidence = await db
      .select()
      .from(source)
      .where(
        sql`
      ( ${source.sourceKind} = 'sale' and exists (
        select 1 from ${mappings}
        where ${mappings.companyId} = ${companyId}
          and ${mappings.active} = true
          and ${mappings.provider} = ${source.provider}
          and ${mappings.merchantId} = ${source.merchantId}
          and ${mappings.offerId} = ${source.offerId}
          and ${mappings.currency} = ${source.currency}
      )) or ( ${source.sourceKind} <> 'sale' and exists (
        select 1 from ${postings}
        inner join ${transactions} on ${transactions.id} = ${postings.transactionId}
        where ${postings.companyId} = ${companyId}
          and ${postings.sourceKind} = 'sale'
          and ${postings.provider} = ${source.provider}
          and ${postings.merchantId} = ${source.merchantId}
          and (${postings.currency} = ${source.currency}
            or (${source.sourceKind} = 'fee' and ${source.provider} = ${PaymentProvider.STRIPE}))
          and ${transactions.providerPaymentIntentId} = ${source.paymentIntentId}
      ))
    `,
      )
      .orderBy(desc(source.sourceDate), desc(source.id))
      .limit(50);
    return { status: "listed", evidence };
  }

  static async reconcile(
    userId: string,
    companyId: string,
    evidenceId: string,
    dryRun: boolean,
    logger: EndpointLogger,
    locale: CountryLanguage,
    options?: {
      verify?: (tx: LedgerTransaction) => Promise<boolean>;
      issuedBy?: ProviderDocumentIssuer;
    },
  ): Promise<SalesAccountingResult> {
    return this.reconcileSource(
      userId,
      companyId,
      { evidenceId, dryRun, verify: options?.verify },
      logger,
      locale,
      options?.issuedBy,
    );
  }

  static async previewEvidence(
    userId: string,
    companyId: string,
    evidence: AccountingEvidence,
    logger: EndpointLogger,
    locale: CountryLanguage,
    reviewedSale?: ReviewedSale,
  ): Promise<SalesAccountingResult> {
    return this.reconcileSource(
      userId,
      companyId,
      { evidence, dryRun: true, reviewedSale },
      logger,
      locale,
    );
  }

  private static async readPreviewEvidence(
    tx: LedgerTransaction,
    source: AccountingEvidence,
  ): Promise<(Omit<Evidence, "id"> & { id: string | null }) | undefined> {
    const table = paymentAccountingEvidence;
    const [existing] = await tx
      .select()
      .from(table)
      .where(
        and(
          eq(table.provider, source.provider),
          eq(table.merchantId, source.merchantId),
          eq(table.sourceKind, source.sourceKind),
          eq(table.externalId, source.externalId),
        ),
      );
    const refund = source.sourceKind === "refund";
    const tax = source.taxMinor ?? null;
    const invoice = source.invoiceReference ?? null;
    if (
      existing &&
      (existing.servicePeriodConflict ||
        existing.currency !== source.currency ||
        existing.grossMinor !== source.grossMinor ||
        existing.feeMinor !== (source.feeMinor ?? null) ||
        existing.offerId !== (source.offerId ?? null) ||
        existing.paymentIntentId !== (source.paymentIntentId ?? null) ||
        existing.checkoutId !== (source.checkoutId ?? null) ||
        (source.provider === PaymentProvider.WHOP &&
          existing.sourceDate.getTime() !== source.sourceDate.getTime()) ||
        (existing.invoiceReference !== invoice &&
          (!refund || (existing.invoiceReference && invoice))) ||
        (existing.taxMinor !== tax &&
          (!refund ||
            (tax !== null && (existing.taxMinor !== null || !invoice)))))
    ) {
      return undefined;
    }
    return {
      ...source,
      id: existing?.id ?? null,
      createdAt: existing?.createdAt ?? source.sourceDate,
      sourceDate: existing?.sourceDate ?? source.sourceDate,
      checkoutId: source.checkoutId ?? null,
      invoiceReference: existing?.invoiceReference ?? invoice,
      paymentIntentId: source.paymentIntentId ?? null,
      offerId: source.offerId ?? null,
      taxMinor: existing?.taxMinor ?? tax,
      feeMinor: source.feeMinor ?? null,
      servicePeriodStart:
        existing?.servicePeriodStart ?? source.servicePeriodStart ?? null,
      servicePeriodEnd:
        existing?.servicePeriodEnd ?? source.servicePeriodEnd ?? null,
      serviceNetMinor:
        existing?.serviceNetMinor ?? source.serviceNetMinor ?? null,
      servicePeriodConflict: source.servicePeriodConflict ?? false,
    };
  }

  private static async reconcileSource(
    userId: string,
    companyId: string,
    source:
      | {
          evidenceId: string;
          dryRun: boolean;
          verify?: (tx: LedgerTransaction) => Promise<boolean>;
        }
      | {
          evidence: AccountingEvidence;
          dryRun: true;
          reviewedSale?: ReviewedSale;
        },
    logger: EndpointLogger,
    locale: CountryLanguage,
    issuedBy: ProviderDocumentIssuer = ProviderDocumentIssuer.LIVE,
  ): Promise<SalesAccountingResult> {
    const { dryRun } = source;
    const access = await CompanyAuthRepository.requireMember(
      userId,
      companyId,
      CompanyMemberRole.ACCOUNTANT,
      logger,
      locale,
    );
    if (!access.success) {
      return { status: "forbidden" };
    }
    try {
      return await db.transaction(async (tx) => {
        if ("verify" in source && source.verify) {
          await tx.execute(
            sql`set transaction isolation level repeatable read`,
          );
        }
        const company = await lockLedgerCompany(tx, companyId);
        if (!company) {
          return { status: "forbidden" };
        }
        if ("verify" in source && source.verify && !(await source.verify(tx))) {
          return { status: "inconsistentEvidence" };
        }
        const evidence =
          "evidenceId" in source
            ? (
                await tx
                  .select()
                  .from(paymentAccountingEvidence)
                  .where(eq(paymentAccountingEvidence.id, source.evidenceId))
                  .for("update")
              )[0]
            : await this.readPreviewEvidence(tx, source.evidence);
        if (!evidence) {
          return {
            status:
              "evidenceId" in source
                ? "missingEvidence"
                : "inconsistentEvidence",
          };
        }
        const whop = evidence.provider === PaymentProvider.WHOP;
        const identity = and(
          eq(paymentAccountingPostings.provider, evidence.provider),
          eq(paymentAccountingPostings.merchantId, evidence.merchantId),
          eq(paymentAccountingPostings.sourceKind, evidence.sourceKind),
          eq(paymentAccountingPostings.externalId, evidence.externalId),
        );
        const [previous] = await tx
          .select()
          .from(paymentAccountingPostings)
          .where(identity);
        if (previous) {
          return previous.companyId === companyId
            ? {
                status: "alreadyPosted",
                invoiceId: previous.invoiceId,
                journalEntryId: previous.journalEntryId,
              }
            : { status: "missingEvidence" };
        }

        const transaction = await matchAccountingTransaction(tx, evidence);
        if (!transaction) {
          return { status: "unmatchedTransaction" };
        }
        const [original] = await tx
          .select()
          .from(paymentAccountingPostings)
          .where(
            and(
              eq(paymentAccountingPostings.transactionId, transaction.id),
              eq(paymentAccountingPostings.sourceKind, "sale"),
            ),
          );
        if (
          original &&
          (original.companyId !== companyId ||
            original.provider !== evidence.provider ||
            original.merchantId !== evidence.merchantId ||
            (original.currency !== evidence.currency &&
              !(
                evidence.sourceKind === "fee" &&
                evidence.provider === PaymentProvider.STRIPE
              )))
        ) {
          return { status: "missingEvidence" };
        }
        if (evidence.sourceKind === "sale" && original) {
          if (
            evidence.grossMinor !== original.grossMinor ||
            (evidence.taxMinor !== null &&
              evidence.taxMinor !== original.taxMinor)
          ) {
            return { status: "inconsistentEvidence" };
          }
          return {
            status: "alreadyPosted",
            invoiceId: original.invoiceId,
            journalEntryId: original.journalEntryId,
          };
        }
        const plannedFeeSale =
          "reviewedSale" in source &&
          evidence.sourceKind === "fee" &&
          source.reviewedSale?.transactionId === transaction.id &&
          source.reviewedSale.merchantId === evidence.merchantId &&
          (evidence.provider === PaymentProvider.STRIPE ||
            source.reviewedSale.currency === evidence.currency)
            ? source.reviewedSale
            : undefined;
        if (evidence.sourceKind !== "sale" && !original && !plannedFeeSale) {
          return { status: "unmatchedTransaction" };
        }
        const feeMappingId = original?.mappingId ?? plannedFeeSale?.mappingId;
        const chargeback = evidence.sourceKind === "chargeback";
        if ((evidence.sourceKind === "fee" || chargeback) && feeMappingId) {
          const feeMinor = chargeback ? evidence.grossMinor : evidence.feeMinor;
          if (
            !Number.isSafeInteger(feeMinor) ||
            !feeMinor ||
            feeMinor < 0 ||
            feeMinor > evidence.grossMinor ||
            evidence.grossMinor > maximumInvoiceMinor
          ) {
            return { status: "inconsistentEvidence" };
          }
          const [linkedFee] =
            !chargeback && evidence.id
              ? await tx
                  .select({
                    billId: supplierEvidenceRecords.billId,
                    grossAmount: supplierEvidenceRecords.grossAmount,
                  })
                  .from(supplierEvidenceRecords)
                  .where(
                    and(
                      eq(supplierEvidenceRecords.companyId, companyId),
                      eq(supplierEvidenceRecords.sourceScope, "processor-fee"),
                      eq(
                        supplierEvidenceRecords.externalReference,
                        evidence.id,
                      ),
                      eq(supplierEvidenceRecords.currency, evidence.currency),
                    ),
                  )
              : [];
          if (linkedFee) {
            return linkedFee.billId &&
              Number(linkedFee.grossAmount) === feeMinor / 100
              ? { status: "feeBillLinked", billId: linkedFee.billId }
              : { status: "feeNeedsBill" };
          }
          if (chargeback && original) {
            const [reversals] = await tx
              .select({
                minor:
                  sql<number>`coalesce(sum(${paymentAccountingPostings.grossMinor}), 0)`.mapWith(
                    Number,
                  ),
              })
              .from(paymentAccountingPostings)
              .where(
                and(
                  eq(paymentAccountingPostings.companyId, companyId),
                  eq(paymentAccountingPostings.transactionId, transaction.id),
                  inArray(paymentAccountingPostings.sourceKind, [
                    "refund",
                    "chargeback",
                  ]),
                ),
              );
            if (
              evidence.sourceDate < original.sourceDate ||
              feeMinor + (reversals?.minor ?? 0) > original.grossMinor
            ) {
              return { status: "unverifiedRefundAllocation" };
            }
          }
          const [feeOffer] = await tx
            .select()
            .from(paymentAccountingOffers)
            .where(
              and(
                eq(paymentAccountingOffers.id, feeMappingId),
                eq(paymentAccountingOffers.companyId, companyId),
              ),
            );
          if (!feeOffer?.expenseAccountId) {
            return { status: chargeback ? "missingMapping" : "feeNeedsBill" };
          }
          if (
            chargeback &&
            (feeOffer.recognition === "deferred" || original?.taxMinor !== 0)
          ) {
            return { status: "unverifiedRefundAllocation" };
          }
          const feeAccounts = await resolveAccounts(tx, feeOffer);
          if (!feeAccounts?.expense) {
            return { status: "invalidAccounts" };
          }
          if (
            chargeback &&
            feeAccounts.consideration.code === germanSmallBusinessRevenueCode
          ) {
            return { status: "unverifiedRefundAllocation" };
          }
          if (!(await findOpenPeriod(tx, companyId, evidence.sourceDate))) {
            return { status: "periodClosed" };
          }
          const functionalCurrency = (company.currency ?? "EUR").toUpperCase();
          const rate = await lookupExchangeRate(
            tx,
            evidence.currency,
            functionalCurrency,
            evidence.sourceDate,
            companyId,
          );
          if (!rate || rate.rate <= 0) {
            return { status: "unsupportedCurrency" };
          }
          const lines = translateProcessorLines(
            [
              {
                accountNodeId: feeAccounts.expense.id,
                subtype: feeAccounts.expense.subtype,
                type: LineType.DEBIT,
                amount: feeMinor / 100,
                currency: evidence.currency,
              },
              {
                accountNodeId: feeAccounts.clearing.id,
                subtype: feeAccounts.clearing.subtype,
                type: LineType.CREDIT,
                amount: feeMinor / 100,
                currency: evidence.currency,
              },
            ],
            functionalCurrency,
            rate.rate,
          );
          if (validateJournalLines(lines, functionalCurrency)) {
            return { status: "unsupportedCurrency" };
          }
          if (dryRun) {
            return {
              status: "ready",
              currency: evidence.currency,
              grossMinor: feeMinor,
              netMinor: feeMinor,
              taxMinor: 0,
              feeMinor: evidence.feeMinor,
            };
          }
          if (!evidence.id) {
            return { status: "missingEvidence" };
          }
          const journalEntryId = await postJournalEntry(
            {
              companyId,
              date: evidence.sourceDate,
              description: evidence.externalId,
              sourceType: JournalSourceType.SUPPLIER_EVIDENCE,
              sourceId: evidence.id,
              lines,
              logger,
              postedByUserId: userId,
            },
            tx,
          );
          if (!journalEntryId) {
            return tx.rollback();
          }
          await tx.insert(paymentAccountingPostings).values({
            companyId,
            mappingId: feeMappingId,
            transactionId: transaction.id,
            journalEntryId,
            provider: evidence.provider,
            merchantId: evidence.merchantId,
            sourceKind: evidence.sourceKind,
            externalId: evidence.externalId,
            currency: evidence.currency,
            grossMinor: feeMinor,
            netMinor: feeMinor,
            taxMinor: 0,
            feeMinor: evidence.feeMinor,
            sourceDate: evidence.sourceDate,
            evidenceDigest: createHash("sha256")
              .update(JSON.stringify(evidence))
              .digest("hex"),
          });
          return { status: "posted", invoiceId: null, journalEntryId };
        }

        if (
          evidence.sourceKind === "refund" &&
          original &&
          evidence.sourceDate < original.sourceDate
        ) {
          return { status: "unverifiedRefundAllocation" };
        }

        const [offer] = await tx
          .select()
          .from(paymentAccountingOffers)
          .where(
            and(
              eq(paymentAccountingOffers.companyId, companyId),
              eq(paymentAccountingOffers.provider, evidence.provider),
              eq(paymentAccountingOffers.merchantId, evidence.merchantId),
              eq(paymentAccountingOffers.currency, evidence.currency),
              original
                ? eq(paymentAccountingOffers.id, original.mappingId)
                : eq(paymentAccountingOffers.offerId, evidence.offerId ?? ""),
              eq(paymentAccountingOffers.active, true),
            ),
          );
        if (!offer) {
          return { status: "missingMapping" };
        }
        if (transaction.currency !== evidence.currency) {
          return { status: "unsupportedCurrency" };
        }
        const [product] = await tx
          .select()
          .from(catalogProducts)
          .where(
            and(
              eq(catalogProducts.id, offer.productId),
              eq(catalogProducts.companyId, companyId),
              eq(catalogProducts.isActive, true),
            ),
          );
        if (!product?.sku) {
          return { status: "missingMapping" };
        }
        // Whop handles buyer tax. The mapping attests to zero merchant VAT
        // on the separate merchant consideration.
        if (
          whop &&
          (!offer.allowUnstatedZeroTax ||
            product.defaultTaxRate !== 0 ||
            (evidence.taxMinor !== null && evidence.taxMinor !== 0))
        ) {
          return { status: "unverifiedTax" };
        }
        if (
          !Number.isSafeInteger(evidence.grossMinor) ||
          evidence.grossMinor <= 0 ||
          evidence.grossMinor > maximumInvoiceMinor
        ) {
          return { status: "inconsistentEvidence" };
        }
        let deferredRefund: RecognizedPackRefund | undefined;
        let tax =
          evidence.taxMinor ??
          (offer.allowUnstatedZeroTax && product.defaultTaxRate === 0
            ? 0
            : undefined);
        if (evidence.sourceKind === "refund") {
          if (
            evidence.invoiceReference &&
            transaction.providerInvoiceId !== evidence.invoiceReference
          ) {
            return { status: "unverifiedRefundAllocation" };
          }
          if (offer.recognition === "deferred") {
            const [pack] =
              purchasedPack.safeParse(transaction.metadata).success &&
              transaction.providerSessionId
                ? await tx
                    .select({
                      granted: creditPacks.originalAmount,
                      remaining: creditPacks.remaining,
                      fullyClawedBack: sql<boolean>`(
                        select coalesce(sum(abs(${creditTransactions.amount})), 0)
                        from ${creditTransactions}
                        where ${creditTransactions.packId} = ${creditPacks.id}
                          and ${creditTransactions.walletId} = ${creditPacks.walletId}
                          and ${creditTransactions.type} = ${CreditTransactionType.REFUND}
                          and ${creditTransactions.amount} < 0
                          and ${creditTransactions.metadata}->>'reason' = 'payment_refund'
                          and ${creditTransactions.metadata}->>'originalTransactionId' = ${transaction.id}
                      ) = ${creditPacks.originalAmount}`,
                      consumed: sql<number>`coalesce((
                    select sum(abs(${creditTransactions.amount}))
                    from ${creditTransactions}
                    where ${creditTransactions.packId} = ${creditPacks.id}
                      and ${creditTransactions.type} = ${CreditTransactionType.USAGE}
                      and ${creditTransactions.amount} < 0
                  ), 0)`.mapWith(Number),
                    })
                    .from(creditPacks)
                    .innerJoin(
                      creditWallets,
                      eq(creditWallets.id, creditPacks.walletId),
                    )
                    .where(
                      and(
                        transaction.userId === null
                          ? sql`false`
                          : eq(creditWallets.userId, transaction.userId),
                        eq(creditPacks.type, CreditPackType.PERMANENT),
                        sql`${creditPacks.metadata}->>'sessionId' = ${transaction.providerSessionId}`,
                      ),
                    )
                : [];
            const [allocation] = original
              ? await tx
                  .select({
                    recognized:
                      sql<number>`coalesce(sum(${paymentAccountingRecognitions.netMinor}), 0)`.mapWith(
                        Number,
                      ),
                  })
                  .from(paymentAccountingRecognitions)
                  .where(
                    eq(paymentAccountingRecognitions.postingId, original.id),
                  )
              : [];
            const serviceRecords = paymentAccountingServiceRecognitions;
            const [serviceAllocation] = original
              ? await tx
                  .select({
                    recognized:
                      sql<number>`coalesce(sum(${serviceRecords.netMinor}), 0)`.mapWith(
                        Number,
                      ),
                  })
                  .from(serviceRecords)
                  .where(eq(serviceRecords.postingId, original.id))
              : [];
            const recognizedMinor =
              (allocation?.recognized ?? 0) +
              (serviceAllocation?.recognized ?? 0);
            const unusedAndRecovered =
              transaction.status === PaymentStatus.REFUNDED &&
              original?.grossMinor === evidence.grossMinor &&
              pack?.fullyClawedBack &&
              pack.remaining === 0 &&
              pack.consumed === 0 &&
              recognizedMinor === 0;
            if (
              !unusedAndRecovered &&
              original &&
              pack &&
              recognizedMinor > 0 &&
              !serviceAllocation?.recognized &&
              transaction.status === PaymentStatus.REFUNDED &&
              original.grossMinor === evidence.grossMinor
            ) {
              deferredRefund = await resolveRecognizedPackRefund(
                tx,
                original,
                offer,
                evidence,
                transaction,
              );
            }
            const unrecognizedWhopSubscription =
              whop &&
              transaction.mode === CheckoutMode.SUBSCRIPTION &&
              transaction.status === PaymentStatus.REFUNDED &&
              original?.grossMinor === evidence.grossMinor &&
              recognizedMinor === 0;
            if (
              !unusedAndRecovered &&
              !deferredRefund &&
              !unrecognizedWhopSubscription
            ) {
              return {
                status: "deferredRefundNeedsReview",
                invoiceId: original?.invoiceId ?? undefined,
                creditsConsumed: pack?.consumed,
                creditsGranted: pack?.granted,
                recognizedMinor: original ? recognizedMinor : undefined,
                remainingLiabilityMinor: original
                  ? original.netMinor - recognizedMinor
                  : undefined,
                currency: evidence.currency,
              };
            }
          }
          if (!original || (!whop && !original.invoiceId)) {
            return { status: "unverifiedRefundAllocation" };
          }
          if (whop) {
            const [sourceJournal] = await tx
              .select({ id: journalEntries.id })
              .from(journalEntries)
              .where(
                and(
                  eq(journalEntries.id, original.journalEntryId),
                  eq(journalEntries.companyId, companyId),
                  eq(journalEntries.status, JournalEntryStatus.POSTED),
                ),
              );
            if (!sourceJournal || original.taxMinor !== 0) {
              return { status: "unverifiedRefundAllocation" };
            }
          }
          const refunds = await tx
            .select({
              invoiceId: paymentAccountingPostings.invoiceId,
              grossMinor: paymentAccountingPostings.grossMinor,
              taxMinor: paymentAccountingPostings.taxMinor,
            })
            .from(paymentAccountingPostings)
            .where(
              and(
                eq(paymentAccountingPostings.companyId, companyId),
                eq(paymentAccountingPostings.transactionId, transaction.id),
                eq(paymentAccountingPostings.sourceKind, "refund"),
              ),
            );
          const credits = original.invoiceId
            ? await tx
                .select({ id: paymentInvoices.id })
                .from(paymentInvoices)
                .where(
                  and(
                    eq(paymentInvoices.companyId, companyId),
                    sql`${paymentInvoices.metadata}->>'originalInvoiceId' = ${original.invoiceId}`,
                  ),
                )
            : [];
          if (
            credits.some(
              ({ id }) => !refunds.some(({ invoiceId }) => invoiceId === id),
            )
          ) {
            return { status: "unverifiedRefundAllocation" };
          }
          const used = refunds.reduce(
            (total, refund) => ({
              grossMinor: total.grossMinor + refund.grossMinor,
              taxMinor: total.taxMinor + refund.taxMinor,
            }),
            { grossMinor: 0, taxMinor: 0 },
          );
          const [losses] = await tx
            .select({
              minor:
                sql<number>`coalesce(sum(${paymentAccountingPostings.grossMinor}), 0)`.mapWith(
                  Number,
                ),
            })
            .from(paymentAccountingPostings)
            .where(
              and(
                eq(paymentAccountingPostings.companyId, companyId),
                eq(paymentAccountingPostings.transactionId, transaction.id),
                eq(paymentAccountingPostings.sourceKind, "chargeback"),
              ),
            );
          if (
            used.grossMinor + (losses?.minor ?? 0) + evidence.grossMinor >
            original.grossMinor
          ) {
            return { status: "unverifiedRefundAllocation" };
          }
          const allocation = allocateVerifiedRefund(
            original,
            used,
            evidence.grossMinor,
            evidence.taxMinor,
          );
          if (!allocation) {
            return {
              status: "unverifiedRefundAllocation",
              invoiceId: original.invoiceId ?? undefined,
            };
          }
          tax = allocation.taxMinor;
        }

        if (
          tax === undefined ||
          !Number.isSafeInteger(tax) ||
          tax < 0 ||
          tax > evidence.grossMinor
        ) {
          return { status: "unverifiedTax" };
        }
        const regime = await getCompanyTaxRegime(
          tx,
          companyId,
          evidence.sourceDate,
        );
        if (evidence.sourceKind === "sale" && regime.exempt && tax > 0) {
          return { status: "taxRegimeConflict" };
        }
        if (
          evidence.sourceKind === "sale" &&
          regime.code !== CompanyTaxRegime.DE_SMALL_BUSINESS
        ) {
          const [policy] = await tx
            .select({ code: accountNodes.code })
            .from(paymentAccountingRecognitionPolicies)
            .innerJoin(
              accountNodes,
              eq(
                accountNodes.id,
                paymentAccountingRecognitionPolicies.revenueAccountId,
              ),
            )
            .where(
              and(
                eq(paymentAccountingRecognitionPolicies.mappingId, offer.id),
                lte(
                  paymentAccountingRecognitionPolicies.effectiveFrom,
                  evidence.sourceDate.toISOString().slice(0, 10),
                ),
              ),
            )
            .orderBy(desc(paymentAccountingRecognitionPolicies.effectiveFrom))
            .limit(1);
          if (policy?.code === germanSmallBusinessRevenueCode) {
            return { status: "taxRegimeConflict" };
          }
        }
        const accounts = await resolveAccounts(tx, offer);
        if (!accounts || (tax > 0 && !accounts.vat)) {
          return { status: "invalidAccounts" };
        }
        // Sole-proprietor owner self-purchases (non-taxable Innenumsatz):
        // book principal to owner contribution equity (e.g. 1890) instead of
        // customer revenue, while real third-party processor fees still post.
        const ownerBuyer =
          tax === 0 &&
          (await isCompanyOwnerUser(tx, companyId, transaction.userId));
        const ownerContributionAccount = ownerBuyer
          ? (await loadCompanyOwnerEquityAccounts(tx, companyId)).contribution
          : undefined;
        const internalTestPurchase = Boolean(ownerContributionAccount);
        const considerationAccount =
          ownerContributionAccount ?? accounts.consideration;
        const cashRevenue =
          !internalTestPurchase &&
          offer.recognition === "immediate" &&
          accounts.consideration.code === germanSmallBusinessRevenueCode;
        if (cashRevenue) {
          const cashRegime =
            original && evidence.sourceKind === "refund"
              ? await getCompanyTaxRegime(tx, companyId, original.sourceDate)
              : regime;
          if (
            company.country !== "DE" ||
            company.currency !== "EUR" ||
            tax !== 0 ||
            cashRegime.code !== CompanyTaxRegime.DE_SMALL_BUSINESS ||
            (evidence.sourceKind === "sale"
              ? product.defaultTaxRate !== 0
              : original?.taxMinor !== 0)
          ) {
            return { status: "taxRegimeConflict" };
          }
        }
        // This path has matched a verified receipt. Other prepaid products
        // require their existing deferred recognition policy.
        if (
          !internalTestPurchase &&
          (transaction.mode === CheckoutMode.SUBSCRIPTION ||
            prepaidOffer.safeParse(transaction.metadata).success) &&
          offer.recognition !== "deferred" &&
          !cashRevenue
        ) {
          return { status: "missingMapping" };
        }
        if (!(await findOpenPeriod(tx, companyId, evidence.sourceDate))) {
          return { status: "periodClosed" };
        }
        const gross = evidence.grossMinor;
        const net = gross - tax;
        const line = (
          account: typeof accountNodes.$inferSelect,
          type: AutoPostLine["type"],
          amount: number,
        ): AutoPostLine => ({
          accountNodeId: account.id,
          subtype: account.subtype,
          type,
          amount: amount / 100,
          currency: evidence.currency,
        });
        const debit = (
          account: typeof accountNodes.$inferSelect,
          amount: number,
        ): AutoPostLine => line(account, LineType.DEBIT, amount);
        const credit = (
          account: typeof accountNodes.$inferSelect,
          amount: number,
        ): AutoPostLine => line(account, LineType.CREDIT, amount);
        const primaryLines: AutoPostLine[] = [];
        if (evidence.sourceKind === "refund") {
          primaryLines.push(credit(accounts.clearing, gross));
          const liability = deferredRefund?.liabilityMinor ?? net;
          if (liability > 0) {
            primaryLines.push(debit(considerationAccount, liability));
          }
          for (const { account, minor } of deferredRefund?.revenue ?? []) {
            primaryLines.push(debit(account, minor));
          }
          if (tax > 0 && accounts.vat) {
            primaryLines.push(debit(accounts.vat, tax));
          }
        } else {
          primaryLines.push(
            debit(whop ? accounts.clearing : accounts.receivable, gross),
          );
          if (net > 0) {
            primaryLines.push(credit(considerationAccount, net));
          }
          if (tax > 0 && accounts.vat) {
            primaryLines.push(credit(accounts.vat, tax));
          }
        }
        const functionalCurrency = (company.currency ?? "EUR").toUpperCase();
        const exchange = await lookupExchangeRate(
          tx,
          evidence.currency,
          functionalCurrency,
          evidence.sourceDate,
          companyId,
        );
        if (
          !exchange ||
          exchange.rate <= 0 ||
          !Number.isSafeInteger(Math.round(exchange.rate * 100_000_000))
        ) {
          return { status: "unsupportedCurrency" };
        }
        let translatedPrimary = translateProcessorLines(
          primaryLines,
          functionalCurrency,
          exchange.rate,
        );
        if (
          original &&
          evidence.sourceKind === "refund" &&
          offer.recognition === "deferred" &&
          evidence.currency !== functionalCurrency
        ) {
          const reversal = await translateDeferredRefund(
            tx,
            original,
            offer,
            translatedPrimary,
            functionalCurrency,
            deferredRefund,
          );
          if (!reversal) {
            return {
              status: "deferredRefundNeedsReview",
              invoiceId: original.invoiceId ?? undefined,
            };
          }
          translatedPrimary = reversal;
        }
        if (validateJournalLines(translatedPrimary, functionalCurrency)) {
          return { status: "unsupportedCurrency" };
        }
        if (dryRun) {
          return {
            status: "ready",
            currency: evidence.currency,
            grossMinor: gross,
            netMinor: net,
            taxMinor: tax,
            feeMinor: evidence.feeMinor,
            sale:
              evidence.sourceKind === "sale"
                ? {
                    transactionId: transaction.id,
                    mappingId: offer.id,
                    merchantId: evidence.merchantId,
                    currency: evidence.currency,
                  }
                : undefined,
            ...(deferredRefund
              ? {
                  recognizedMinor: net - deferredRefund.liabilityMinor,
                  remainingLiabilityMinor: deferredRefund.liabilityMinor,
                }
              : {}),
          };
        }

        if (!evidence.id) {
          return { status: "missingEvidence" };
        }
        let invoiceId: string | null = null;
        let receiptEntryId: string | null = null;
        // Invoice date = payment day in the company's time zone (refunds:
        // the refund day), whenever the payment is recorded.
        const documentDay = companyDocumentDay(
          evidence.sourceDate,
          company.country,
        );
        // Whop sales are booked directly against the processor clearing
        // account; their invoice is issued after the posting below.
        if (!whop) {
          const [customer] = await tx
            .select({
              privateName: users.privateName,
              publicName: users.publicName,
            })
            .from(users)
            .where(
              transaction.userId === null
                ? sql`false`
                : eq(users.id, transaction.userId),
            );
          const customerName =
            customer?.privateName?.trim() || customer?.publicName?.trim();
          const sale = evidence.sourceKind === "sale";
          const issuedAt = new Date();
          // Stripe already issued the invoice of a subscription payment: this
          // row is the bookkeeping record under Stripe's number, none of ours.
          const providerIssued =
            providerIssuesInvoice(evidence) && evidence.invoiceReference
              ? await providerIssuedFor(tx, evidence.invoiceReference)
              : null;
          const sequence = providerIssued
            ? null
            : await nextCompanyInvoiceSequence(tx, companyId);
          const invoiceNumber = providerIssued
            ? providerIssued.providerInvoiceNumber
            : `${sale ? "INV" : "CN"}-${sequence}`;
          // Invoice and supply date are the payment day (country profile
          // decides notes and checks).
          const legal = sale
            ? await evaluateInvoiceIssue(tx, {
                companyId,
                regime: regime.code,
                metadata: {
                  customerId: transaction.userId ?? undefined,
                  supplyDate: documentDay,
                },
                issueDate: documentDayDate(documentDay),
                lineRates: [net > 0 ? tax / net : 0],
                locale,
              })
            : null;
          const accountingMetadata = {
            customerId: transaction.userId,
            customerName,
            accountingEvidenceId: evidence.id,
            sourceDate: evidence.sourceDate.toISOString(),
            ...(internalTestPurchase ? { internalTestPurchase: true } : {}),
            ...(providerIssued ? { providerIssued } : {}),
            ...(legal?.snapshot ? { legal: legal.snapshot } : {}),
            ...(sale && regime.exempt && regime.notice
              ? {
                  taxExemptionNotice: regime.notice,
                }
              : {}),
            ...(evidence.sourceKind === "refund"
              ? { originalInvoiceId: original?.invoiceId }
              : {}),
          };
          const document = {
            companyId,
            invoiceNumber,
            invoiceSequenceNumber: sequence,
            invoiceDate: documentDay,
            currency: transaction.currency,
            amount: minorToDecimal(sale ? gross : -gross),
            status: sale ? InvoiceStatus.PAID : InvoiceStatus.OPEN,
            ...(sale ? { paidAt: evidence.sourceDate } : {}),
          };
          // A one-time checkout left an unnumbered draft for this payment:
          // promote it instead of issuing a second document.
          const draft =
            sale && transaction.providerSessionId
              ? await findCheckoutDraftForUpdate(
                  tx,
                  transaction.providerSessionId,
                  transaction.userId,
                )
              : undefined;
          const draftMetadata = draft
            ? checkoutDraftMetadata.safeParse(draft.metadata)
            : undefined;
          const [invoice] = draft
            ? await tx
                .update(paymentInvoices)
                .set({
                  ...document,
                  invoiceUrl: null,
                  metadata: {
                    ...(draftMetadata?.success ? draftMetadata.data : {}),
                    ...accountingMetadata,
                    promotedFromCheckoutDraft: true,
                    checkoutCreatedAt: draft.createdAt.toISOString(),
                  },
                  createdAt: issuedAt,
                  updatedAt: issuedAt,
                })
                .where(eq(paymentInvoices.id, draft.id))
                .returning({ id: paymentInvoices.id })
            : await tx
                .insert(paymentInvoices)
                .values({
                  ...document,
                  userId,
                  providerInvoiceId: `accounting:${evidence.id}`,
                  metadata: accountingMetadata,
                  createdAt: issuedAt,
                  updatedAt: issuedAt,
                })
                .returning({ id: paymentInvoices.id });
          if (!invoice) {
            return tx.rollback();
          }
          invoiceId = invoice.id;
          const direction = evidence.sourceKind === "refund" ? -1 : 1;
          await tx.insert(paymentInvoiceLines).values({
            invoiceId,
            productId: product.id,
            description: product.name,
            quantity: 1,
            unitPrice: (net * direction) / 100,
            taxRate: net > 0 ? tax / net : 0,
            taxAmount: (tax * direction) / 100,
            lineTotal: (gross * direction) / 100,
          });
        }
        const entryDescription = internalTestPurchase
          ? `Internal test purchase: ${product.name} (${evidence.externalId})`
          : `${product.name} (${evidence.externalId})`;
        const journalEntryId = await postJournalEntry(
          {
            companyId,
            date: evidence.sourceDate,
            description: entryDescription,
            sourceType: whop
              ? JournalSourceType.AR_PAYMENT
              : JournalSourceType.AR_INVOICE,
            sourceId: invoiceId ?? evidence.id,
            lines: translatedPrimary,
            logger,
            postedByUserId: userId,
          },
          tx,
        );
        if (!journalEntryId) {
          return tx.rollback();
        }

        if (invoiceId) {
          await tx
            .update(paymentInvoices)
            .set({ journalEntryId })
            .where(eq(paymentInvoices.id, invoiceId));
        }
        if (invoiceId && evidence.sourceKind === "sale") {
          receiptEntryId = await postJournalEntry(
            {
              companyId,
              date: evidence.sourceDate,
              description: `${product.name} (${evidence.externalId})`,
              sourceType: JournalSourceType.AR_PAYMENT,
              sourceId: invoiceId,
              lines: translateProcessorLines(
                [
                  debit(accounts.clearing, gross),
                  credit(accounts.receivable, gross),
                ],
                functionalCurrency,
                exchange.rate,
              ),
              logger,
              postedByUserId: userId,
            },
            tx,
          );
          if (!receiptEntryId) {
            return tx.rollback();
          }
        }
        const posting: typeof paymentAccountingPostings.$inferInsert = {
          companyId,
          mappingId: offer.id,
          transactionId: transaction.id,
          invoiceId,
          journalEntryId,
          receiptEntryId,
          provider: evidence.provider,
          merchantId: evidence.merchantId,
          sourceKind: evidence.sourceKind,
          externalId: evidence.externalId,
          currency: evidence.currency,
          grossMinor: gross,
          netMinor: net,
          taxMinor: tax,
          feeMinor: evidence.feeMinor,
          sourceDate: evidence.sourceDate,
          evidenceDigest: createHash("sha256")
            .update(JSON.stringify(evidence))
            .digest("hex"),
        };
        await tx.insert(paymentAccountingPostings).values(posting);
        if (whop && evidence.id) {
          // The posting keeps invoice_id empty (Whop's ledger link is the
          // evidence); the document points at the journal entry.
          const documentId = await issueProviderDocument(tx, {
            companyId,
            country: company.country,
            evidenceId: evidence.id,
            externalId: evidence.externalId,
            sourceKind: evidence.sourceKind === "sale" ? "sale" : "refund",
            customerUserId: transaction.userId,
            currency: transaction.currency,
            grossMinor: gross,
            netMinor: net,
            taxMinor: tax,
            sourceDate: evidence.sourceDate,
            journalEntryId,
            product: { id: product.id, name: product.name },
            regime: regime.code,
            exemptionNotice:
              regime.exempt && regime.notice ? regime.notice : null,
            originalInvoiceId: original
              ? await findSaleDocument(tx, companyId, original)
              : null,
            internalTestPurchase,
            locale,
            issuedBy,
          });
          if (!documentId) {
            return tx.rollback();
          }
        }
        return { status: "posted", invoiceId, journalEntryId };
      });
    } catch {
      logger.error("Payment accounting transaction failed");
      return { status: "postingFailed" };
    }
  }
}

export async function listProcessorEvidence(
  companyId: string,
  userId: string,
  logger: EndpointLogger,
  locale: CountryLanguage,
  t: ReturnType<typeof scopedTranslation.scopedT>["t"],
): Promise<ResponseType<(typeof definition.GET)["types"]["ResponseOutput"]>> {
  const listed = await SalesAccountingRepository.list(
    userId,
    companyId,
    logger,
    locale,
  );
  if (listed.status === "forbidden") {
    return fail({
      message: t("forbidden"),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  const stripe = paymentEnv.STRIPE_WEBHOOK_SECRET
    ? merchantCredentialId(paymentEnv.STRIPE_WEBHOOK_SECRET)
    : undefined;
  return success({
    rows: listed.evidence,
    stripeTestMerchant: stripe ? `test:${stripe}` : undefined,
    stripeLiveMerchant: stripe ? `live:${stripe}` : undefined,
    nowMerchant: paymentEnv.NOWPAYMENTS_IPN_SECRET
      ? merchantCredentialId(paymentEnv.NOWPAYMENTS_IPN_SECRET)
      : undefined,
  });
}

export async function reconcileProcessorEvidence(
  companyId: string,
  evidenceIds: string,
  dryRun: boolean,
  userId: string,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<ResponseType<(typeof definition.POST)["types"]["ResponseOutput"]>> {
  const ids = [...new Set(evidenceIds.split(",").map((part) => part.trim()))];
  const results: Array<
    Awaited<ReturnType<typeof SalesAccountingRepository.reconcile>> & {
      id: string;
    }
  > = [];
  for (const id of ids) {
    const result = await SalesAccountingRepository.reconcile(
      userId,
      companyId,
      id,
      dryRun,
      logger,
      locale,
    );
    results.push({ id, ...result });
  }
  return success({ results });
}
