import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, mock } from "bun:test";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";

import { paymentInvoices } from "../../db";
import { PaymentProvider, RefundStatus } from "../../enum";

const pg = new PGlite();
const db = drizzle(pg);
void mock.module("next-vibe/database", () => ({ db }));
const id = (): string => crypto.randomUUID();
const owner = id();
const company = id();
const whop = PaymentProvider.WHOP;

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE payment_transactions (id uuid PRIMARY KEY, user_id uuid, provider text);
    CREATE TABLE payment_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), transaction_id uuid, status text);
    CREATE TABLE payment_invoices (id uuid PRIMARY KEY, user_id uuid, company_id uuid);
    CREATE TABLE payment_accounting_evidence (id uuid PRIMARY KEY, provider text, merchant_id text, source_kind text, external_id text);
    CREATE TABLE payment_accounting_postings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), transaction_id uuid,
      invoice_id uuid, company_id uuid, provider text, merchant_id text, source_kind text, external_id text);
    CREATE TABLE payment_protective_refund_payments (payment_transaction_id uuid PRIMARY KEY, status text);
    CREATE TABLE payment_protective_refund_memberships (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, provider text,
      provider_subscription_id text, local_subscription_id uuid, current_period_start timestamptz, status text);
  `);
});
afterAll(async () => pg.close());

async function document(
  paymentId: string,
  kind: "sale" | "refund",
  posted = true,
): Promise<() => Promise<boolean>> {
  const evidenceId = id();
  const invoiceId = id();
  await pg.query("INSERT INTO payment_invoices VALUES ($1,$2,$3)", [
    invoiceId,
    owner,
    company,
  ]);
  await pg.query(
    "INSERT INTO payment_accounting_evidence VALUES ($1,$2,'fixture',$3,$4)",
    [evidenceId, whop, kind, evidenceId],
  );
  if (posted) {
    await pg.query(
      `INSERT INTO payment_accounting_postings (transaction_id, company_id, provider, merchant_id, source_kind, external_id) VALUES ($1,$2,$3,'fixture',$4,$5)`,
      [paymentId, company, whop, kind, evidenceId],
    );
  }
  const { canClaimProviderDocumentNotice } = await import("./notice-guard");
  return async (): Promise<boolean> =>
    (
      await db
        .select({ id: paymentInvoices.id })
        .from(paymentInvoices)
        .where(
          and(
            eq(paymentInvoices.id, invoiceId),
            canClaimProviderDocumentNotice(evidenceId, whop),
          ),
        )
    ).length === 1;
}

it("stops a late receipt after a successful partial refund, while allowing its ordinary credit note", async () => {
  const paymentId = id();
  await pg.query("INSERT INTO payment_transactions VALUES ($1,$2,$3)", [
    paymentId,
    owner,
    whop,
  ]);
  const receipt = await document(paymentId, "sale");
  expect(await receipt()).toBe(true);
  await pg.query(
    "INSERT INTO payment_refunds (transaction_id,status) VALUES ($1,$2)",
    [paymentId, RefundStatus.PENDING],
  );
  expect(await receipt()).toBe(true);
  await pg.query(
    "UPDATE payment_refunds SET status=$2 WHERE transaction_id=$1",
    [paymentId, RefundStatus.SUCCEEDED],
  );
  expect(await receipt()).toBe(false);
  const creditNote = await document(paymentId, "refund");
  expect(await creditNote()).toBe(true);
});

it("suppresses a prospective protective case while leaving an unrelated payment for the same buyer alone", async () => {
  const selected = id();
  const other = id();
  await pg.query(
    "INSERT INTO payment_transactions VALUES ($1,$3,$4), ($2,$3,$4)",
    [selected, other, owner, whop],
  );
  const receipt = await document(selected, "sale");
  await pg.query(
    "INSERT INTO payment_protective_refund_payments VALUES ($1,'pending')",
    [selected],
  );
  const creditNote = await document(selected, "refund");
  const otherReceipt = await document(other, "sale");
  const withoutPosting = await document(other, "sale", false);
  expect(await receipt()).toBe(false);
  expect(await creditNote()).toBe(false);
  expect(await otherReceipt()).toBe(true);
  expect(await withoutPosting()).toBe(false);
});

it("matches the same membership and the guarded local fallback without muting a replacement", async () => {
  const localSubscription = id();
  const start = new Date("2026-01-03T00:00:00Z");
  const { suppressProtectiveMembershipNotice } = await import("./notice-guard");
  await pg.query(
    `INSERT INTO payment_protective_refund_memberships
    (user_id, provider, provider_subscription_id, local_subscription_id, current_period_start, status)
    VALUES ($1,$2,'mem_previous',$3,NULL,'dispatching'), ($1,$2,NULL,$3,$4,'pending')`,
    [owner, whop, localSubscription, start],
  );
  const current = {
    userId: owner,
    provider: whop,
    id: localSubscription,
    currentPeriodStart: start,
  };
  expect(
    await suppressProtectiveMembershipNotice({
      ...current,
      providerSubscriptionId: "mem_previous",
    }),
  ).toBe(true);
  expect(
    await suppressProtectiveMembershipNotice({
      ...current,
      providerSubscriptionId: "mem_replacement",
    }),
  ).toBe(false);
  expect(
    await suppressProtectiveMembershipNotice({
      ...current,
      providerSubscriptionId: null,
    }),
  ).toBe(true);
  expect(
    await suppressProtectiveMembershipNotice({
      ...current,
      providerSubscriptionId: null,
      currentPeriodStart: new Date("2026-02-03T00:00:00Z"),
    }),
  ).toBe(false);
});
