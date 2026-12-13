/**
 * Invoice dates, numbers and checkout drafts (dev DB integration test).
 *
 * - A sale recorded from a payment, also a recovered one, is invoiced in the
 *   regular range and dated on the payment day (company time zone), the
 *   § 19 notice kept.
 * - A paid one-time checkout's draft is promoted into the numbered invoice.
 * - Legacy drafts: a paid one is voided pointing at its invoice, an abandoned
 *   one is voided, an open one stays; a rerun changes nothing.
 * - A Stripe subscription payment is booked under Stripe's invoice number,
 *   uses none of our ranges and is never mailed; older records get their
 *   supply date and that marker from the annotation backfill, once.
 * - The one-time redate: Whop sales/refunds get their invoice/credit note,
 *   Stripe records leave our range, our numbers follow the invoice dates;
 *   a rerun changes nothing.
 */

import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  createTestUser,
  deleteTestUser,
  type TestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  accountingPeriods,
  accountNodes,
  journalEntries,
} from "@/chart-of-accounts/db";
import { AccountSubtype, AccountType } from "@/chart-of-accounts/enum";
import { companies, companyMembers } from "@/companies/db";
import { CompanyMemberRole, CompanyType } from "@/companies/enum";
import { catalogProducts } from "@/products/db";
import { ProductType } from "@/products/enum";
import { readLegalSnapshot } from "@/tax/compliance/legal-snapshot";
import { companyTaxRegimes } from "@/tax/regime/db";
import { CompanyTaxRegime } from "@/tax/regime/enum";

import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";

import { DocumentDeliveryService } from "../document-delivery/service";
import {
  paymentInvoices,
  paymentRefunds,
  paymentTransactions,
  paymentWebhooks,
} from "../db";
import {
  CheckoutMode,
  InvoiceStatus,
  PaymentProvider,
  PaymentStatus,
  RefundStatus,
} from "../enum";
import {
  applyCheckoutDraftCleanup,
  planCheckoutDraftCleanup,
  voidAbandonedCheckoutDrafts,
} from "../invoice/checkout-drafts";
import {
  paymentAccountingEvidence,
  paymentAccountingOffers,
  paymentAccountingPostings,
} from "./db";
import {
  applyInvoiceAnnotations,
  planInvoiceAnnotations,
} from "./invoice-annotations";
import { applyInvoiceRedate, planInvoiceRedate } from "./invoice-redate";
import { readProviderIssued } from "./provider-document";
import { SalesAccountingRepository } from "./repository";
import {
  accountingDocumentId,
  companyDocumentDay,
  ProviderDocumentIssuer,
} from "./sale-document";

const logger = createEndpointLogger(false, defaultLocale);
const DAY = 86_400_000;
const key = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
const merchantId = `live:acct_late${key}`;
const offerId = `price_late${key}`;
const companyId = crypto.randomUUID();
const day = (date: Date): string => date.toISOString().slice(0, 10);
const berlinDay = (date: Date): string => companyDocumentDay(date, "DE");

let owner: TestUser;
const webhookIds: string[] = [];
let buyer: TestUser;
const transactionIds: string[] = [];
const evidenceIds: Record<string, string> = {};

async function addTransaction(
  values: Partial<typeof paymentTransactions.$inferInsert>,
): Promise<string> {
  const [row] = await db
    .insert(paymentTransactions)
    .values({
      userId: buyer.user.id,
      amount: "8.00",
      currency: "EUR",
      provider: PaymentProvider.STRIPE,
      status: PaymentStatus.SUCCEEDED,
      mode: CheckoutMode.SUBSCRIPTION,
      ...values,
    })
    .returning({ id: paymentTransactions.id });
  transactionIds.push(row.id);
  return row.id;
}

async function addSaleEvidence(
  name: string,
  externalId: string,
  paidAt: Date,
  refs: { invoiceReference?: string; checkoutId?: string },
): Promise<string> {
  const [row] = await db
    .insert(paymentAccountingEvidence)
    .values({
      provider: PaymentProvider.STRIPE,
      merchantId,
      sourceKind: "sale",
      externalId,
      invoiceReference: refs.invoiceReference ?? null,
      checkoutId: refs.checkoutId ?? null,
      offerId,
      currency: "EUR",
      grossMinor: 800,
      taxMinor: 0,
      sourceDate: paidAt,
    })
    .returning({ id: paymentAccountingEvidence.id });
  evidenceIds[name] = row.id;
  return row.id;
}

async function addDraft(
  checkoutId: string,
  createdAt: Date = new Date(),
): Promise<string> {
  const [row] = await db
    .insert(paymentInvoices)
    .values({
      userId: buyer.user.id,
      providerInvoiceId: checkoutId,
      amount: "8.00",
      currency: "EUR",
      status: InvoiceStatus.DRAFT,
      invoiceUrl: `https://checkout.example.com/${checkoutId}`,
      callbackToken: crypto.randomUUID(),
      metadata: { type: "credit_pack", productId: "credits" },
      createdAt,
    })
    .returning({ id: paymentInvoices.id });
  return row.id;
}

function post(
  evidenceId: string,
): ReturnType<typeof SalesAccountingRepository.reconcile> {
  return SalesAccountingRepository.reconcile(
    owner.user.id,
    companyId,
    evidenceId,
    false,
    logger,
    defaultLocale,
  );
}

async function invoiceOf(
  result: Awaited<ReturnType<typeof post>>,
): Promise<typeof paymentInvoices.$inferSelect | undefined> {
  if (result.status !== "posted" || !result.invoiceId) {
    return undefined;
  }
  const [row] = await db
    .select()
    .from(paymentInvoices)
    .where(eq(paymentInvoices.id, result.invoiceId));
  return row;
}

describe("invoice dates, numbers and checkout drafts", () => {
  beforeAll(async () => {
    const [a, b] = await Promise.all([
      createTestUser(`late-owner-${key}@example.com`),
      createTestUser(`late-buyer-${key}@example.com`),
    ]);
    if (!a.success || !b.success) {
      expect.fail("test users not created");
      return;
    }
    owner = a.data;
    buyer = b.data;
    await db.insert(companies).values({
      id: companyId,
      name: "Late invoice fixture",
      type: CompanyType.B2B,
      ownerUserId: owner.user.id,
      currency: "EUR",
      country: "DE",
      addressLine1: "Teststrasse 1",
      postalCode: "10115",
      city: "Berlin",
    });
    await db.insert(companyMembers).values({
      companyId,
      userId: owner.user.id,
      role: CompanyMemberRole.OWNER,
    });
    await db.insert(companyTaxRegimes).values({
      companyId,
      effectiveFrom: "2020-01-01",
      regime: CompanyTaxRegime.DE_SMALL_BUSINESS,
    });
    const [receivable, clearing, revenue] = await db
      .insert(accountNodes)
      .values([
        {
          companyId,
          name: "Receivable",
          code: "1400",
          type: AccountType.ASSET,
          subtype: AccountSubtype.ACCOUNTS_RECEIVABLE,
        },
        {
          companyId,
          name: "Processor clearing",
          code: "1360",
          type: AccountType.ASSET,
          subtype: AccountSubtype.CURRENT_ASSET,
        },
        {
          companyId,
          name: "Small business revenue",
          code: "4185",
          type: AccountType.REVENUE,
          subtype: AccountSubtype.REVENUE_SERVICE,
        },
      ])
      .returning({ id: accountNodes.id });
    await db.insert(accountingPeriods).values({
      companyId,
      name: "Fixture period",
      startDate: new Date(Date.now() - 400 * DAY),
      endDate: new Date(Date.now() + 2 * DAY),
    });
    const [product] = await db
      .insert(catalogProducts)
      .values({
        companyId,
        ownerUserId: owner.user.id,
        name: "Fixture plan",
        sku: offerId,
        type: ProductType.SERVICE,
        currency: "EUR",
        defaultTaxRate: 0,
      })
      .returning({ id: catalogProducts.id });
    await db.insert(paymentAccountingOffers).values({
      companyId,
      productId: product.id,
      provider: PaymentProvider.STRIPE,
      merchantId,
      offerId,
      currency: "EUR",
      recognition: "immediate",
      receivableAccountId: receivable.id,
      clearingAccountId: clearing.id,
      considerationAccountId: revenue.id,
      active: true,
    });
  }, 60_000);

  afterAll(async () => {
    if (webhookIds.length) {
      await db
        .delete(paymentWebhooks)
        .where(inArray(paymentWebhooks.providerEventId, webhookIds));
    }
    await db
      .delete(paymentAccountingPostings)
      .where(eq(paymentAccountingPostings.companyId, companyId));
    await db
      .delete(paymentAccountingEvidence)
      .where(
        inArray(paymentAccountingEvidence.merchantId, [
          merchantId,
          `whop:biz_${key}`,
        ]),
      );
    if (buyer) {
      await db
        .delete(paymentInvoices)
        .where(eq(paymentInvoices.userId, buyer.user.id));
    }
    await db
      .delete(paymentInvoices)
      .where(eq(paymentInvoices.companyId, companyId));
    await db
      .delete(journalEntries)
      .where(eq(journalEntries.companyId, companyId));
    await db
      .delete(paymentAccountingOffers)
      .where(eq(paymentAccountingOffers.companyId, companyId));
    await db
      .delete(catalogProducts)
      .where(eq(catalogProducts.companyId, companyId));
    await db.delete(accountNodes).where(eq(accountNodes.companyId, companyId));
    await db
      .delete(accountingPeriods)
      .where(eq(accountingPeriods.companyId, companyId));
    if (transactionIds.length) {
      await db
        .delete(paymentTransactions)
        .where(inArray(paymentTransactions.id, transactionIds));
    }
    await db.delete(companies).where(eq(companies.id, companyId));
    for (const user of [owner, buyer]) {
      if (user) {
        await deleteTestUser(user.user.id);
      }
    }
  }, 60_000);

  it("reports the currencies configured for an unmapped Whop sale without posting it", async () => {
    const [existingOffer] = await db
      .select()
      .from(paymentAccountingOffers)
      .where(eq(paymentAccountingOffers.companyId, companyId));
    const whopMerchant = `whop:biz_${key}`;
    const whopOffer = `plan_currency_${key}`;
    await db.insert(paymentAccountingOffers).values({
      ...existingOffer,
      id: undefined,
      provider: PaymentProvider.WHOP,
      merchantId: whopMerchant,
      offerId: whopOffer,
      currency: "USD",
    });
    const [evidence] = await db
      .insert(paymentAccountingEvidence)
      .values({
        provider: PaymentProvider.WHOP,
        merchantId: whopMerchant,
        sourceKind: "sale",
        externalId: `pay_currency_${key}`,
        offerId: whopOffer,
        currency: "EUR",
        grossMinor: 500,
        sourceDate: new Date(),
      })
      .returning({ id: paymentAccountingEvidence.id });
    const warn = vi.fn();
    expect(
      await SalesAccountingRepository.postConfigured(
        evidence.id,
        { ...logger, warn },
        defaultLocale,
      ),
    ).toEqual({ status: "missingMapping" });
    expect(warn).toHaveBeenCalledWith(
      "Sale posting needs an active exact merchant offer mapping",
      {
        provider: PaymentProvider.WHOP,
        offerId: whopOffer,
        currency: "EUR",
        exactMappingInactive: false,
        activeCurrencies: ["USD"],
      },
    );
    expect(
      await db
        .select({ id: paymentAccountingPostings.id })
        .from(paymentAccountingPostings)
        .where(eq(paymentAccountingPostings.merchantId, whopMerchant)),
    ).toEqual([]);
  });

  it("dates recovered sales on the payment day in the regular range", async () => {
    const firstPaid = new Date(Date.now() - 300 * DAY);
    const secondPaid = new Date(Date.now() - 200 * DAY);
    // Credit packs: no provider invoice, so ours is the customer invoice
    await addTransaction({
      providerSessionId: `cs_late_a${key}`,
      mode: CheckoutMode.PAYMENT,
    });
    await addTransaction({
      providerSessionId: `cs_late_b${key}`,
      mode: CheckoutMode.PAYMENT,
    });
    const first = await addSaleEvidence("a", `pi_late_a${key}`, firstPaid, {
      checkoutId: `cs_late_a${key}`,
    });
    const second = await addSaleEvidence("b", `pi_late_b${key}`, secondPaid, {
      checkoutId: `cs_late_b${key}`,
    });

    const one = await invoiceOf(await post(first));
    const two = await invoiceOf(await post(second));
    expect(one?.invoiceNumber).toBe("INV-1");
    expect(two?.invoiceNumber).toBe("INV-2");
    expect(one?.invoiceSequenceNumber).toBe(1);
    expect(one?.status).toBe(InvoiceStatus.PAID);
    expect(one?.paidAt?.getTime()).toBe(firstPaid.getTime());
    expect(one?.invoiceDate).toBe(berlinDay(firstPaid));
    expect(two?.invoiceDate).toBe(berlinDay(secondPaid));
    const legal = readLegalSnapshot(one?.metadata ?? null);
    expect(legal?.issueDate).toBe(berlinDay(firstPaid));
    expect(legal?.supplyDate).toBe(berlinDay(firstPaid));
    expect(one?.metadata).toMatchObject({
      taxExemptionNotice: "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.",
    });
    expect(one?.createdAt.getTime()).toBeGreaterThan(Date.now() - DAY);

    // Rerun: posted once, no new number
    const again = await post(first);
    expect(again.status).toBe("alreadyPosted");
  }, 60_000);

  it("promotes a paid checkout draft into the regular invoice", async () => {
    const checkoutId = `cs_late_pack${key}`;
    await addTransaction({
      providerSessionId: checkoutId,
      mode: CheckoutMode.PAYMENT,
    });
    const draftId = await addDraft(checkoutId);
    const evidence = await addSaleEvidence(
      "pack",
      `pi_late_pack${key}`,
      new Date(Date.now() - DAY),
      { checkoutId },
    );
    const result = await post(evidence);
    const invoice = await invoiceOf(result);
    expect(invoice?.id).toBe(draftId);
    expect(invoice?.invoiceNumber).toBe("INV-3");
    expect(invoice?.invoiceSequenceNumber).toBe(3);
    expect(invoice?.companyId).toBe(companyId);
    expect(invoice?.status).toBe(InvoiceStatus.PAID);
    expect(invoice?.invoiceUrl).toBeNull();
    expect(invoice?.callbackToken).toBeTruthy();
    expect(invoice?.metadata).toMatchObject({
      type: "credit_pack",
      promotedFromCheckoutDraft: true,
      accountingEvidenceId: evidence,
    });
    const rows = await db
      .select({ id: paymentInvoices.id })
      .from(paymentInvoices)
      .where(eq(paymentInvoices.providerInvoiceId, checkoutId));
    expect(rows).toHaveLength(1);
  }, 60_000);

  it("voids legacy drafts: paid ones point at their invoice, abandoned ones close", async () => {
    // Posted before promotion existed: the draft competes with INV-4
    const paidCheckout = `cs_late_legacy${key}`;
    await addTransaction({
      providerSessionId: paidCheckout,
      mode: CheckoutMode.PAYMENT,
    });
    const posted = await invoiceOf(
      await post(
        await addSaleEvidence(
          "legacy",
          `pi_late_legacy${key}`,
          new Date(Date.now() - DAY),
          { checkoutId: paidCheckout },
        ),
      ),
    );
    expect(posted?.invoiceNumber).toBe("INV-4");
    const supersededDraft = await addDraft(
      paidCheckout,
      new Date(Date.now() - 3 * DAY),
    );
    const expiredCheckout = `cs_late_expired${key}`;
    await addTransaction({
      providerSessionId: expiredCheckout,
      mode: CheckoutMode.PAYMENT,
      status: PaymentStatus.EXPIRED,
    });
    const abandonedDraft = await addDraft(
      expiredCheckout,
      new Date(Date.now() - 3 * DAY),
    );
    const openCheckout = `cs_late_open${key}`;
    await addTransaction({
      providerSessionId: openCheckout,
      mode: CheckoutMode.PAYMENT,
      status: PaymentStatus.PENDING,
    });
    const openDraft = await addDraft(openCheckout);

    const full = await planCheckoutDraftCleanup(db);
    const mine = new Set([supersededDraft, abandonedDraft, openDraft]);
    const plan = {
      superseded: full.superseded.filter((row) => mine.has(row.draftId)),
      abandoned: full.abandoned.filter((row) => mine.has(row.draftId)),
    };
    expect(plan.superseded).toEqual([
      expect.objectContaining({
        draftId: supersededDraft,
        invoiceId: posted?.id,
      }),
    ]);
    expect(plan.abandoned.map((row) => row.draftId)).toEqual([abandonedDraft]);

    expect(await applyCheckoutDraftCleanup(db, plan)).toEqual({
      superseded: 1,
      abandoned: 1,
    });
    expect(await applyCheckoutDraftCleanup(db, plan)).toEqual({
      superseded: 0,
      abandoned: 0,
    });
    const rows = await db
      .select({
        id: paymentInvoices.id,
        status: paymentInvoices.status,
        metadata: paymentInvoices.metadata,
      })
      .from(paymentInvoices)
      .where(inArray(paymentInvoices.id, [...mine]));
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get(supersededDraft)?.status).toBe(InvoiceStatus.VOID);
    expect(byId.get(supersededDraft)?.metadata).toMatchObject({
      voidReason: "supersededByAccountingInvoice",
      supersededBy: posted?.id,
    });
    expect(byId.get(abandonedDraft)?.status).toBe(InvoiceStatus.VOID);
    expect(byId.get(openDraft)?.status).toBe(InvoiceStatus.DRAFT);

    // Closing the checkout voids its draft (Stripe expiry / expire-pending)
    expect(await voidAbandonedCheckoutDrafts(db, [openCheckout])).toEqual([
      openDraft,
    ]);
    const [closed] = await db
      .select({ status: paymentInvoices.status })
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.id, openDraft),
          eq(paymentInvoices.userId, buyer.user.id),
        ),
      );
    expect(closed?.status).toBe(InvoiceStatus.VOID);
  }, 60_000);

  it("books a Stripe subscription payment as a record under Stripe's invoice number", async () => {
    const stripeInvoice = `in_late_stripe${key}`;
    const eventId = `evt_late_stripe${key}`;
    webhookIds.push(eventId);
    await db.insert(paymentWebhooks).values({
      providerEventId: eventId,
      eventType: "invoice.finalized",
      processed: true,
      data: JSON.stringify({
        id: eventId,
        type: "invoice.finalized",
        livemode: true,
        data: { object: { id: stripeInvoice, number: `TESTSTRIPE-${key}` } },
      }),
    });
    await addTransaction({ providerInvoiceId: stripeInvoice });
    const evidence = await addSaleEvidence(
      "stripe",
      stripeInvoice,
      new Date(Date.now() - 100 * DAY),
      { invoiceReference: stripeInvoice },
    );
    // Stripe issued the invoice: nothing of ours
    const record = await invoiceOf(await post(evidence));
    expect(record?.invoiceNumber).toBe(`TESTSTRIPE-${key}`);
    expect(record?.invoiceSequenceNumber).toBeNull();
    expect(readProviderIssued(record?.metadata ?? null)).toEqual({
      provider: PaymentProvider.STRIPE,
      providerInvoiceId: stripeInvoice,
      providerInvoiceNumber: `TESTSTRIPE-${key}`,
    });

    // Never mailed as a second invoice
    const sent = await DocumentDeliveryService.sendDocumentEmail({
      documentType: "invoice",
      documentId: record?.id ?? "",
      recipientEmail: `late-buyer-${key}@example.com`,
      userId: owner.user.id,
      locale: defaultLocale,
      logger,
    });
    expect(sent.success).toBe(false);
    expect(!sent.success && sent.errorType).toBe(ErrorResponseTypes.FORBIDDEN);
  }, 60_000);

  it("backfills supply dates and the Stripe marker on records booked before", async () => {
    const stripeInvoice = `in_late_old${key}`;
    const eventId = `evt_late_old${key}`;
    webhookIds.push(eventId);
    await db.insert(paymentWebhooks).values({
      providerEventId: eventId,
      eventType: "invoice.paid",
      processed: true,
      data: JSON.stringify({
        id: eventId,
        type: "invoice.paid",
        livemode: true,
        data: { object: { id: stripeInvoice, number: `OLDSTRIPE-${key}` } },
      }),
    });
    const paidAt = new Date(Date.now() - 150 * DAY);
    const createdAt = new Date(Date.now() - 5 * DAY);
    const evidence = await addSaleEvidence("old", stripeInvoice, paidAt, {
      invoiceReference: stripeInvoice,
    });
    const [old] = await db
      .insert(paymentInvoices)
      .values({
        companyId,
        userId: owner.user.id,
        providerInvoiceId: `accounting:${evidence}`,
        invoiceNumber: "INV-900",
        invoiceSequenceNumber: 900,
        amount: "8.00",
        currency: "EUR",
        status: InvoiceStatus.PAID,
        paidAt,
        createdAt,
        metadata: { customerId: buyer.user.id, accountingEvidenceId: evidence },
      })
      .returning({ id: paymentInvoices.id });

    const window = [new Date(paidAt.getTime() - DAY), new Date(paidAt.getTime() + DAY)] as const;
    const plan = await planInvoiceAnnotations(db, companyId, ...window);
    expect(plan).toEqual([
      expect.objectContaining({
        invoiceId: old.id,
        addSnapshot: true,
        supplyDay: day(paidAt),
        issueDay: day(paidAt),
        providerIssued: expect.objectContaining({
          providerInvoiceNumber: `OLDSTRIPE-${key}`,
        }),
      }),
    ]);
    expect(await applyInvoiceAnnotations(db, companyId, plan, defaultLocale)).toBe(1);
    expect(await applyInvoiceAnnotations(db, companyId, plan, defaultLocale)).toBe(0);
    const [row] = await db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.id, old.id));
    const legal = readLegalSnapshot(row?.metadata ?? null);
    expect(legal?.supplyDate).toBe(day(paidAt));
    expect(legal?.issueDate).toBe(day(paidAt));
    expect(row?.invoiceNumber).toBe("INV-900");
    expect(readProviderIssued(row?.metadata ?? null)?.providerInvoiceNumber).toBe(
      `OLDSTRIPE-${key}`,
    );
    expect(await planInvoiceAnnotations(db, companyId, ...window)).toEqual([]);
  }, 60_000);

  it("redates once: Whop documents, Stripe numbers, our range in date order", async () => {
    const [entry] = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(eq(journalEntries.companyId, companyId))
      .limit(1);
    const [product] = await db
      .select({ id: catalogProducts.id })
      .from(catalogProducts)
      .where(eq(catalogProducts.companyId, companyId));
    const [offer] = await db
      .select()
      .from(paymentAccountingOffers)
      .where(
        and(
          eq(paymentAccountingOffers.companyId, companyId),
          eq(paymentAccountingOffers.provider, PaymentProvider.STRIPE),
        ),
      );
    if (!entry || !product || !offer) {
      expect.fail("fixture ledger missing");
      return;
    }
    const whopMerchant = `whop:biz_${key}`;
    const [whopOffer] = await db
      .insert(paymentAccountingOffers)
      .values({
        ...offer,
        id: undefined,
        provider: PaymentProvider.WHOP,
        merchantId: whopMerchant,
        allowUnstatedZeroTax: true,
      })
      .returning({ id: paymentAccountingOffers.id });
    const transactionId = await addTransaction({
      provider: PaymentProvider.WHOP,
      mode: CheckoutMode.PAYMENT,
      providerSessionId: `whop_${key}`,
    });
    // Late evening UTC: already the next day in Berlin
    const salePaid = new Date(
      Date.UTC(new Date().getUTCFullYear() - 1, 5, 30, 22, 30),
    );
    const refunded = new Date(salePaid.getTime() + 3 * DAY);
    const whopEvidence = async (
      sourceKind: "sale" | "refund",
      externalId: string,
      at: Date,
    ): Promise<void> => {
      await db.insert(paymentAccountingEvidence).values({
        provider: PaymentProvider.WHOP,
        merchantId: whopMerchant,
        sourceKind,
        externalId,
        offerId,
        currency: "EUR",
        grossMinor: 800,
        taxMinor: 0,
        sourceDate: at,
      });
      await db.insert(paymentAccountingPostings).values({
        companyId,
        mappingId: whopOffer.id,
        transactionId,
        journalEntryId: entry.id,
        provider: PaymentProvider.WHOP,
        merchantId: whopMerchant,
        sourceKind,
        externalId,
        currency: "EUR",
        grossMinor: 800,
        netMinor: 800,
        taxMinor: 0,
        sourceDate: at,
        evidenceDigest: externalId,
      });
    };
    await whopEvidence("sale", `pay_whop_${key}`, salePaid);
    await whopEvidence("refund", `ref_whop_${key}`, refunded);
    const [refundRow] = await db
      .insert(paymentRefunds)
      .values({
        userId: buyer.user.id,
        transactionId,
        providerRefundId: `ref_whop_${key}`,
        amount: "8.00",
        currency: "EUR",
        status: RefundStatus.SUCCEEDED,
      })
      .returning({ id: paymentRefunds.id });

    const from = new Date(Date.now() - 800 * DAY);
    const until = new Date(Date.now() + DAY);
    const plan = await planInvoiceRedate(db, companyId, from, until);
    if (!plan) {
      expect.fail("no plan");
      return;
    }
    expect(plan.blocked).toEqual([]);
    expect(plan.newDocuments.map((doc) => doc.sourceKind)).toEqual([
      "sale",
      "refund",
    ]);
    expect(
      await db.transaction((tx) =>
        applyInvoiceRedate(tx, plan, defaultLocale),
      ),
    ).toMatchObject({ issued: 2 });

    const rows = await db
      .select()
      .from(paymentInvoices)
      .where(eq(paymentInvoices.companyId, companyId));
    const numbered = rows.filter((row) => row.invoiceNumber);
    const own = numbered
      .filter((row) => row.invoiceSequenceNumber !== null)
      .toSorted(
        (a, b) => (a.invoiceSequenceNumber ?? 0) - (b.invoiceSequenceNumber ?? 0),
      );
    // Gapless, chronological, prefix by kind, dated on the payment day
    own.forEach((row, index) => {
      expect(row.invoiceSequenceNumber).toBe(index + 1);
      expect(row.invoiceNumber).toBe(
        `${Number(row.amount) < 0 ? "CN" : "INV"}-${index + 1}`,
      );
      expect(row.invoiceDate).toBe(berlinDay(row.paidAt ?? new Date(0)));
      expect(readLegalSnapshot(row.metadata)?.issueDate).toBe(row.invoiceDate);
      if (index > 0) {
        expect(row.invoiceDate >= (own[index - 1]?.invoiceDate ?? "")).toBe(
          true,
        );
      }
    });
    const sale = own.find(
      (row) => row.paidAt?.getTime() === salePaid.getTime(),
    );
    const credit = own.find((row) => Number(row.amount) < 0);
    expect(sale?.invoiceDate).toBe(day(new Date(salePaid.getTime() + DAY)));
    expect(sale?.journalEntryId).toBe(entry.id);
    expect(credit?.invoiceDate).toBe(berlinDay(refunded));
    expect(credit?.metadata).toMatchObject({
      originalInvoiceId: sale?.id,
      paymentRefundId: refundRow?.id,
      issuedBy: "backfill",
    });
    // Backfilled: never mailed as a receipt / refund notice.
    expect(sale?.metadata).toMatchObject({ issuedBy: "backfill" });
    // Stripe records carry Stripe's numbers, outside our range
    const stripe = numbered.filter((row) => readProviderIssued(row.metadata));
    expect(stripe.map((row) => row.invoiceNumber).toSorted()).toEqual(
      [`OLDSTRIPE-${key}`, `TESTSTRIPE-${key}`].toSorted(),
    );
    expect(stripe.every((row) => row.invoiceSequenceNumber === null)).toBe(
      true,
    );

    // Rerun: nothing left to issue, renumber or redate
    const again = await planInvoiceRedate(db, companyId, from, until);
    if (!again) {
      expect.fail("no plan");
      return;
    }
    expect(again.newDocuments).toEqual([]);
    expect(
      await db.transaction((tx) =>
        applyInvoiceRedate(tx, again, defaultLocale),
      ),
    ).toEqual({ issued: 0, renumbered: 0, redated: 0 });
  }, 60_000);

  it("books missed Whop sales and refunds once as backfilled documents", async () => {
    const whopMerchant = `whop:biz_${key}`;
    const whopOffer = `plan_recover_${key}`;
    const [existingOffer] = await db
      .select()
      .from(paymentAccountingOffers)
      .where(eq(paymentAccountingOffers.merchantId, merchantId));
    await db.insert(paymentAccountingOffers).values({
      ...existingOffer,
      id: undefined,
      provider: PaymentProvider.WHOP,
      merchantId: whopMerchant,
      offerId: whopOffer,
      allowUnstatedZeroTax: true,
    });
    const paymentId = `pay_recover_${key}`;
    const refundId = `rf_recover_${key}`;
    const paymentDate = new Date(Date.now() - 3 * DAY);
    const refundDate = new Date(Date.now() - 2 * DAY);
    const transactionId = await addTransaction({
      provider: PaymentProvider.WHOP,
      providerPaymentIntentId: paymentId,
      mode: CheckoutMode.PAYMENT,
      status: PaymentStatus.REFUNDED,
    });
    const [refund] = await db
      .insert(paymentRefunds)
      .values({
        userId: buyer.user.id,
        transactionId,
        providerRefundId: refundId,
        amount: "8.00",
        currency: "EUR",
        status: RefundStatus.SUCCEEDED,
      })
      .returning({ id: paymentRefunds.id });
    const shared = {
      provider: PaymentProvider.WHOP,
      merchantId: whopMerchant,
      paymentIntentId: paymentId,
      currency: "EUR",
      grossMinor: 800,
      taxMinor: 0,
    };
    const [saleEvidence, refundEvidence] = await db
      .insert(paymentAccountingEvidence)
      .values([
        {
          ...shared,
          sourceKind: "sale",
          externalId: paymentId,
          offerId: whopOffer,
          sourceDate: paymentDate,
        },
        {
          ...shared,
          sourceKind: "refund",
          externalId: refundId,
          sourceDate: refundDate,
        },
      ])
      .returning({ id: paymentAccountingEvidence.id });
    const recover = (evidenceId: string): ReturnType<typeof post> =>
      SalesAccountingRepository.reconcile(
        owner.user.id,
        companyId,
        evidenceId,
        false,
        logger,
        defaultLocale,
        { issuedBy: ProviderDocumentIssuer.BACKFILL },
      );
    expect(await recover(saleEvidence.id)).toMatchObject({ status: "posted" });
    expect(await recover(refundEvidence.id)).toMatchObject({ status: "posted" });
    expect(await post(saleEvidence.id)).toMatchObject({ status: "alreadyPosted" });
    expect(await post(refundEvidence.id)).toMatchObject({ status: "alreadyPosted" });

    const saleKey = accountingDocumentId(saleEvidence.id);
    const refundKey = accountingDocumentId(refundEvidence.id);
    const rows = await db
      .select()
      .from(paymentInvoices)
      .where(inArray(paymentInvoices.providerInvoiceId, [saleKey, refundKey]));
    expect(rows).toHaveLength(2);
    const saleDocument = rows.find((row) => row.providerInvoiceId === saleKey);
    const creditNote = rows.find((row) => row.providerInvoiceId === refundKey);
    expect(saleDocument).toMatchObject({
      amount: "8.00",
      invoiceDate: berlinDay(paymentDate),
      metadata: { issuedBy: ProviderDocumentIssuer.BACKFILL },
    });
    expect(creditNote).toMatchObject({
      amount: "-8.00",
      invoiceDate: berlinDay(refundDate),
      metadata: {
        issuedBy: ProviderDocumentIssuer.BACKFILL,
        originalInvoiceId: saleDocument?.id,
        paymentRefundId: refund.id,
      },
    });
  }, 60_000);
});
