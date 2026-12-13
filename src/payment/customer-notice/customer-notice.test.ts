/**
 * Billing notices we send instead of Whop: integration tests against the
 * real DB. The mailer is replaced, nothing is sent.
 *
 * - receipt / refund once per issued document, with the document link
 * - nothing for payments older than a week (backfills) or for Stripe
 * - first failed renewal: one mail with the grace end
 * - cancellation: one mail per claim (scheduled vs ended), none for disputes
 */

import "server-only";

import { render } from "@react-email/render";
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { eq } from "drizzle-orm";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  createTestUser,
  deleteTestUser,
  type TestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";
import type { ReactElement } from "react";

import {
  accountingPeriods,
  accountNodes,
  journalEntries,
} from "@/chart-of-accounts/db";
import {
  AccountSubtype,
  AccountType,
  JournalEntryStatus,
} from "@/chart-of-accounts/enum";
import { companies } from "@/companies/db";
import { CompanyType } from "@/companies/enum";
import { catalogProducts } from "@/products/db";
import { ProductType } from "@/products/enum";
import type { sendCancellationAlertOnce as SendCancellationAlertOnce } from "@/subscription/cancellation";
import { subscriptions } from "@/subscription/db";
import {
  BillingInterval,
  CancellationTrigger,
  SubscriptionPlan,
  SubscriptionStatus,
} from "@/subscription/enum";

import {
  paymentAccountingEvidence,
  paymentAccountingOffers,
  paymentAccountingPostings,
} from "../accounting/db";
import {
  accountingDocumentId,
  ProviderDocumentIssuer,
} from "../accounting/sale-document";
import {
  paymentInvoiceLines,
  paymentInvoices,
  paymentRefunds,
  paymentTransactions,
} from "../db";
import {
  InvoiceStatus,
  PaymentProvider,
  PaymentStatus,
  RefundStatus,
} from "../enum";
import type { CustomerNoticeRepository as CustomerNotice } from "./repository";

interface SentMail {
  toEmail: string;
  subject: string;
  locale: string;
  jsx: ReactElement;
}
const sent: SentMail[] = [];
void mock.module(
  "../../messenger/providers/email/smtp-client/email-sending/repository",
  () => ({
    EmailSendingRepository: {
      sendEmail: async (
        params: SentMail,
      ): Promise<{
        success: boolean;
        data: { result: { messageId: string } };
      }> => {
        sent.push(params);
        return {
          success: true,
          data: { result: { messageId: `test-${sent.length}` } },
        };
      },
    },
  }),
);

let CustomerNoticeRepository: typeof CustomerNotice;
let sendCancellationAlertOnce: typeof SendCancellationAlertOnce;

const logger = createEndpointLogger(false, defaultLocale);
const stamp = Date.now();
const DAY_MS = 86_400_000;

let customer: TestUser;
const companyId = crypto.randomUUID();
const periodId = crypto.randomUUID();
const entryId = crypto.randomUUID();
const accountId = crypto.randomUUID();
const productId = crypto.randomUUID();
const mappingId = crypto.randomUUID();
const merchantId = `whop:notice-fixture-${mappingId}`;

async function insertDocument(
  amount: string,
  paidAt: Date,
  description: string,
  issuedBy: ProviderDocumentIssuer = ProviderDocumentIssuer.LIVE,
): Promise<{ evidenceId: string; invoiceId: string; transactionId: string }> {
  const evidenceId = crypto.randomUUID();
  const transactionId = crypto.randomUUID();
  const sourceKind = Number(amount) < 0 ? "refund" : "sale";
  const grossMinor = Math.round(Math.abs(Number(amount)) * 100);
  await db.insert(paymentTransactions).values({
    id: transactionId,
    userId: customer.user.id,
    provider: PaymentProvider.WHOP,
    amount: String(Math.abs(Number(amount))),
    currency: "EUR",
    status: PaymentStatus.SUCCEEDED,
  });
  const evidence = {
    provider: PaymentProvider.WHOP,
    merchantId,
    sourceKind,
    externalId: evidenceId,
    currency: "EUR",
    grossMinor,
    taxMinor: 0,
    sourceDate: paidAt,
  } as const;
  await db
    .insert(paymentAccountingEvidence)
    .values({ id: evidenceId, ...evidence });
  await db.insert(paymentAccountingPostings).values({
    companyId,
    mappingId,
    journalEntryId: entryId,
    transactionId,
    netMinor: grossMinor,
    evidenceDigest: evidenceId,
    ...evidence,
  });
  const [invoice] = await db
    .insert(paymentInvoices)
    .values({
      userId: customer.user.id,
      companyId,
      providerInvoiceId: accountingDocumentId(evidenceId),
      amount,
      currency: "EUR",
      status: InvoiceStatus.PAID,
      paidAt,
      metadata: { accountingEvidenceId: evidenceId, issuedBy },
    })
    .returning({ id: paymentInvoices.id });
  const invoiceId = invoice?.id ?? "";
  expect(invoiceId).not.toBe("");
  await db.insert(paymentInvoiceLines).values({
    invoiceId,
    description,
    lineTotal: Number(amount),
  });
  return { evidenceId, invoiceId, transactionId };
}

async function renderMail(index: number): Promise<string> {
  const mail = sent[index];
  return mail ? await render(mail.jsx) : "";
}

describe("Billing notices (Whop)", () => {
  beforeAll(async () => {
    ({ CustomerNoticeRepository } = await import("./repository"));
    ({ sendCancellationAlertOnce } =
      await import("@/subscription/cancellation"));
    const created = await createTestUser(
      `customer-notice-${stamp}@example.com`,
    );
    expect(created.success).toBe(true);
    if (created.success) {
      customer = created.data;
      await db
        .update(users)
        .set({ locale: "de-DE" })
        .where(eq(users.id, customer.user.id));
      await db.insert(companies).values({
        id: companyId,
        ownerUserId: customer.user.id,
        name: "Receipt test company",
        type: CompanyType.B2B,
        currency: "EUR",
        country: "DE",
      });
      await db.insert(accountingPeriods).values({
        id: periodId,
        companyId,
        name: "Fixture period",
        startDate: new Date(stamp - 365 * DAY_MS),
        endDate: new Date(stamp + DAY_MS),
      });
      await db.insert(journalEntries).values({
        id: entryId,
        companyId,
        periodId,
        entryNumber: "fixture",
        date: new Date(stamp),
        description: "Fixture posting",
        status: JournalEntryStatus.POSTED,
      });
      await db.insert(accountNodes).values({
        id: accountId,
        companyId,
        name: "Fixture recipient",
        code: "1000",
        type: AccountType.ASSET,
        subtype: AccountSubtype.CURRENT_ASSET,
      });
      await db.insert(catalogProducts).values({
        id: productId,
        companyId,
        ownerUserId: customer.user.id,
        sku: mappingId,
        name: "Fixture plan",
        type: ProductType.SERVICE,
        currency: "EUR",
      });
      await db.insert(paymentAccountingOffers).values({
        id: mappingId,
        companyId,
        productId,
        provider: PaymentProvider.WHOP,
        merchantId,
        offerId: mappingId,
        currency: "EUR",
        recognition: "immediate",
        receivableAccountId: accountId,
        clearingAccountId: accountId,
        considerationAccountId: accountId,
      });
    }
  });

  afterAll(async () => {
    await db
      .delete(paymentInvoices)
      .where(eq(paymentInvoices.userId, customer.user.id));
    await db
      .delete(paymentAccountingPostings)
      .where(eq(paymentAccountingPostings.companyId, companyId));
    await db
      .delete(paymentAccountingOffers)
      .where(eq(paymentAccountingOffers.companyId, companyId));
    await db
      .delete(paymentAccountingEvidence)
      .where(eq(paymentAccountingEvidence.merchantId, merchantId));
    await db
      .delete(catalogProducts)
      .where(eq(catalogProducts.companyId, companyId));
    await db
      .delete(journalEntries)
      .where(eq(journalEntries.companyId, companyId));
    await db
      .delete(accountingPeriods)
      .where(eq(accountingPeriods.companyId, companyId));
    await db.delete(accountNodes).where(eq(accountNodes.companyId, companyId));
    await db.delete(companies).where(eq(companies.id, companyId));
    await db
      .delete(paymentTransactions)
      .where(eq(paymentTransactions.userId, customer.user.id));
    await deleteTestUser(customer.user.id);
  });

  it("receipt: one German mail with the invoice link, never twice", async () => {
    sent.length = 0;
    const { evidenceId, invoiceId } = await insertDocument(
      "18.40",
      new Date(),
      "Plus",
    );
    expect(
      await CustomerNoticeRepository.sendDocumentNotice(
        evidenceId,
        PaymentProvider.WHOP,
        logger,
      ),
    ).toBe(true);
    expect(
      await CustomerNoticeRepository.sendDocumentNotice(
        evidenceId,
        PaymentProvider.WHOP,
        logger,
      ),
    ).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.toEmail).toBe(`customer-notice-${stamp}@example.com`);
    expect(sent[0]?.subject).toContain("Zahlungsbeleg");
    const html = await renderMail(0);
    expect(html).toContain("18,40");
    expect(html).toContain(`/invoice/${invoiceId}?token=`);
    expect(html).toContain("Rechnung ansehen");
    expect(html).toContain("Whop");
    expect(html).not.toContain("—");
  });

  it("refund: credit note mail; old payments and Stripe get nothing", async () => {
    sent.length = 0;
    const refund = await insertDocument("-18.40", new Date(), "Plus");
    expect(
      await CustomerNoticeRepository.sendDocumentNotice(
        refund.evidenceId,
        PaymentProvider.WHOP,
        logger,
      ),
    ).toBe(true);
    expect(sent[0]?.subject).toContain("Erstattung");
    const html = await renderMail(0);
    expect(html).toContain("Gutschrift ansehen");
    expect(html).toContain("18,40");
    expect(html).not.toContain("-18");

    const old = await insertDocument(
      "7.40",
      new Date(Date.now() - 30 * DAY_MS),
      "Starter",
    );
    expect(
      await CustomerNoticeRepository.sendDocumentNotice(
        old.evidenceId,
        PaymentProvider.WHOP,
        logger,
      ),
    ).toBe(false);
    const stripe = await insertDocument("7.40", new Date(), "Starter");
    expect(
      await CustomerNoticeRepository.sendDocumentNotice(
        stripe.evidenceId,
        PaymentProvider.STRIPE,
        logger,
      ),
    ).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it("never sends a late receipt for a charge that already has a partial refund", async () => {
    sent.length = 0;
    const sale = await insertDocument("18.40", new Date(), "Plus");
    await db.insert(paymentRefunds).values({
      transactionId: sale.transactionId,
      userId: customer.user.id,
      providerRefundId: `rf_${crypto.randomUUID()}`,
      amount: "3.70",
      currency: "EUR",
      status: RefundStatus.SUCCEEDED,
    });
    expect(
      await CustomerNoticeRepository.sendDocumentNotice(
        sale.evidenceId,
        PaymentProvider.WHOP,
        logger,
      ),
    ).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it("backfilled documents (--redate-invoices) never mail, even for a payment today", async () => {
    sent.length = 0;
    const sale = await insertDocument(
      "18.40",
      new Date(),
      "Plus",
      ProviderDocumentIssuer.BACKFILL,
    );
    const refund = await insertDocument(
      "-18.40",
      new Date(),
      "Plus",
      ProviderDocumentIssuer.BACKFILL,
    );
    for (const doc of [sale, refund]) {
      expect(
        await CustomerNoticeRepository.sendDocumentNotice(
          doc.evidenceId,
          PaymentProvider.WHOP,
          logger,
        ),
      ).toBe(false);
    }
    expect(sent).toHaveLength(0);
  });

  it("failed renewal: grace end in the mail, link to the account", async () => {
    sent.length = 0;
    const graceEnd = new Date(Date.UTC(2026, 11, 14, 12));
    expect(
      await CustomerNoticeRepository.sendPaymentFailed(
        {
          userId: customer.user.id,
          provider: PaymentProvider.WHOP,
          planId: SubscriptionPlan.PLUS,
        },
        graceEnd,
        logger,
      ),
    ).toBe(true);
    expect(sent[0]?.subject).toContain("fehlgeschlagen");
    const html = await renderMail(0);
    expect(html).toContain("14. Dezember 2026");
    expect(html).toContain("/de-DE/subscription");
    expect(
      await CustomerNoticeRepository.sendPaymentFailed(
        {
          userId: customer.user.id,
          provider: PaymentProvider.STRIPE,
          planId: SubscriptionPlan.PLUS,
        },
        graceEnd,
        logger,
      ),
    ).toBe(false);
  });

  it("cancellation: one mail per claim, period end date, none for disputes", async () => {
    sent.length = 0;
    const periodEnd = new Date(Date.now() + 20 * DAY_MS);
    const [subscription] = await db
      .insert(subscriptions)
      .values({
        userId: customer.user.id,
        planId: SubscriptionPlan.PLUS,
        billingInterval: BillingInterval.MONTHLY,
        status: SubscriptionStatus.ACTIVE,
        provider: PaymentProvider.WHOP,
        providerSubscriptionId: `mem_test_notice_${stamp}`,
        currentPeriodStart: new Date(),
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: true,
        cancelAt: periodEnd,
        canceledAt: new Date(),
      })
      .returning();
    expect(subscription).toBeDefined();
    if (!subscription) {
      return;
    }
    expect(await sendCancellationAlertOnce(subscription.id, logger)).toBe(true);
    expect(await sendCancellationAlertOnce(subscription.id, logger)).toBe(
      false,
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toContain("verlängert sich nicht mehr");
    const html = await renderMail(0);
    expect(html).toContain("bis zum");
    expect(html).not.toContain("—");

    expect(
      CustomerNoticeRepository.cancellationKind(
        { ...subscription, status: SubscriptionStatus.CANCELED },
        new Date(),
      ).kind,
    ).toBe("planEnded");

    sent.length = 0;
    await db
      .update(subscriptions)
      .set({
        cancellationAlertedAt: null,
        cancellationTrigger: CancellationTrigger.PAYMENT_DISPUTED,
      })
      .where(eq(subscriptions.id, subscription.id));
    expect(await sendCancellationAlertOnce(subscription.id, logger)).toBe(true);
    expect(sent).toHaveLength(0);
  });
});
