import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, mock } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";
import { makeHeadlessContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { runEndpoint } from "next-vibe/execute-tool/repository/run-endpoint";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";

import {
  ApiVerificationKind,
  ApiVerificationStatus,
} from "@/api-keys/unlock/enum";
import { DisputeStatus, PaymentProvider, PaymentStatus } from "@/payment/enum";

import { RefundAppealStatus } from "../appeal/enum";
import {
  PaymentRiskAction,
  PaymentRiskLevel,
  PaymentRiskSignalCode,
} from "../enum";
import { describePaymentAttemptActivity, strongSignalCount } from "../signals";
import { OversightView } from "./enum";
import { describeOversightSignal } from "./evidence";
import { scopedTranslation } from "./i18n";

const pg = new PGlite();
const db = drizzle(pg);
void mock.module("next-vibe/database", () => ({
  db,
  runOnLongRunningPool: <T>(run: () => Promise<T>): Promise<T> => run(),
}));

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);
const stripeId = crypto.randomUUID();
const whopId = crypto.randomUUID();
const oldWhopId = crypto.randomUUID();
const unrelatedId = crypto.randomUUID();
const idAppealId = crypto.randomUUID();
const refundAppealId = crypto.randomUUID();
const userId = crypto.randomUUID();
const stripe = PaymentProvider.STRIPE;
const whop = PaymentProvider.WHOP;
const succeeded = PaymentStatus.SUCCEEDED;
const attemptActivity = {
  processorBlockedAttempts: 0,
  hardFraudDeclines: 0,
  softDeclines: 1,
  cardProblemDeclines: 0,
  otherDeclines: 0,
  recentCardCount: 1,
  recentWhopAccountCount: 1,
  differentCardholderNames: false,
};

beforeAll(async () => {
  await pg.exec(`
    create table payment_transactions (
      id uuid primary key, provider text not null, provider_payment_intent_id text,
      currency text not null, status text not null, amount numeric not null
    );
    create table payment_disputes (
      id uuid primary key default gen_random_uuid(), provider_dispute_id text not null,
      transaction_id uuid not null, status text not null, amount numeric not null, currency text not null,
      updated_at timestamp not null, evidence_due_by timestamp
    );
    create table payment_webhooks (
      id uuid primary key default gen_random_uuid(), provider_event_id text not null,
      event_type text not null, processed boolean not null, data jsonb not null, created_at timestamp not null
    );
    create table payment_accounting_evidence (
      id uuid primary key default gen_random_uuid(), provider text not null, merchant_id text not null,
      source_kind text not null, external_id text not null, payment_intent_id text,
      currency text not null, gross_minor bigint not null, source_date timestamp not null
    );
    create table payment_accounting_postings (
      id uuid primary key default gen_random_uuid(), provider text not null, merchant_id text not null,
      source_kind text not null, external_id text not null, transaction_id uuid,
      currency text not null, gross_minor bigint not null, source_date timestamp not null
    );
    create table payment_risk_assessments (
      payment_transaction_id uuid primary key, score integer not null, level text not null,
      signals jsonb not null, attempt_activity jsonb, action text not null,
      assessed_at timestamp not null
    );
    create table api_unlock_verifications (
      id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null,
      kind text not null, created_at timestamp not null, decided_at timestamp
    );
    create table payment_risk_appeals (
      id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null,
      payment_transaction_id uuid not null, created_at timestamp not null, decided_at timestamp,
      deleted_user_ref text
    );
    insert into payment_transactions values
      ('${stripeId}', '${stripe}', 'pi_synthetic', 'EUR', '${succeeded}', 20),
      ('${whopId}', '${whop}', 'pay_synthetic', 'USD', '${succeeded}', 18),
      ('${oldWhopId}', '${whop}', 'pay_old_synthetic', 'USD', '${succeeded}', 18),
      ('${unrelatedId}', '${stripe}', 'pay_synthetic', 'USD', '${succeeded}', 18),
      (gen_random_uuid(), '${whop}', 'ambiguous_synthetic', 'EUR', '${succeeded}', 2),
      (gen_random_uuid(), '${whop}', 'ambiguous_synthetic', 'USD', '${succeeded}', 2);
    insert into payment_disputes (provider_dispute_id, transaction_id, status, amount, currency, updated_at, evidence_due_by)
      values ('shared_synthetic', '${stripeId}', '${DisputeStatus.UNDER_REVIEW}', 12.34, 'EUR', '2026-01-01', '2026-01-12');
    insert into payment_accounting_evidence (provider, merchant_id, source_kind, external_id, payment_intent_id, currency, gross_minor, source_date) values
      ('${stripe}', 'fixture_store', 'chargeback', 'shared_synthetic', 'pi_synthetic', 'EUR', 1234, '2026-01-04'),
      ('${whop}', 'fixture_store', 'chargeback', 'shared_synthetic', 'pay_synthetic', 'USD', 800, '2026-01-03'),
      ('${whop}', 'fixture_store', 'chargeback', 'ambiguous_dispute_synthetic', 'ambiguous_synthetic', 'EUR', 100, '2026-01-02');
    insert into payment_accounting_postings (provider, merchant_id, source_kind, external_id, transaction_id, currency, gross_minor, source_date) values
      ('${stripe}', 'fixture_store', 'chargeback', 'shared_synthetic', '${stripeId}', 'EUR', 1234, '2026-01-04');
    insert into payment_webhooks (provider_event_id, event_type, processed, data, created_at) values
      ('whop_open_synthetic', 'charge.dispute.created', true,
        to_jsonb('{"data":{"id":"open_synthetic","status":"needs_response","amount":{"amount":"6.50","currency":"usd"},"payment":{"id":"pay_synthetic"}}}'::text), '2026-01-05'),
      ('whop_closed_synthetic', 'charge.dispute.closed', true,
        '{"data":{"id":"open_synthetic","status":"won","amount":{"amount":"6.50","currency":"usd"},"payment":{"id":"pay_synthetic"}}}', '2026-01-06'),
      ('whop_delayed_synthetic', 'charge.dispute.created', true,
        '{"data":{"id":"open_synthetic","status":"needs_response","payment":{"id":"pay_synthetic"}}}', '2026-01-07'),
      ('evt_unprocessed_synthetic', 'charge.dispute.created', false,
        '{"data":{"object":{"id":"unprocessed_synthetic","status":"needs_response","payment_intent":"pi_synthetic"}}}', '2026-01-08'),
      ('evt_invalid_synthetic', 'charge.dispute.created', true, to_jsonb('invalid payload'::text), '2026-01-08');
    insert into payment_risk_assessments values
      ('${whopId}', 8, '${PaymentRiskLevel.LOW}', '[{"code":"${PaymentRiskSignalCode.THREE_DS}","points":8,"evidence":{"verified":false}}]',
        '${JSON.stringify({ ...attemptActivity, cardholderKey: "cardholder_fixture_only" })}', '${PaymentRiskAction.NONE}', '2026-01-02'),
      ('${stripeId}', 0, '${PaymentRiskLevel.LOW}', '[]', '${JSON.stringify(attemptActivity)}', '${PaymentRiskAction.NONE}', '2026-01-01'),
      ('${oldWhopId}', 0, '${PaymentRiskLevel.LOW}', '[]', null, '${PaymentRiskAction.NONE}', '2025-12-01');
    insert into api_unlock_verifications values
      ('${idAppealId}', '${userId}', '${ApiVerificationStatus.REJECTED}', '${ApiVerificationKind.APPEAL}', '2026-01-01', '2026-01-02'),
      (gen_random_uuid(), '${userId}', '${ApiVerificationStatus.PENDING}', '${ApiVerificationKind.ID_CHECK}', '2026-01-03', null);
    insert into payment_risk_appeals (id, user_id, status, payment_transaction_id, created_at, decided_at) values
      ('${refundAppealId}', '${userId}', '${RefundAppealStatus.PENDING}', '${stripeId}', '2026-01-03', null);
  `);
});

afterAll(async () => {
  await pg.close();
});

it("merges verified dispute sources, prefers a final decision, and refuses ambiguous linkage", async () => {
  const { PaymentRiskOversightRepository } = await import("./repository");
  const first = await PaymentRiskOversightRepository.list(
    { view: OversightView.DISPUTES, page: 1, limit: 3 },
    defaultLocale,
    logger,
    t,
  );
  expect(first).toMatchObject({ success: true, data: { hasMore: true } });
  if (!first.success) {
    return;
  }
  expect(first.data.disputes).toHaveLength(3);
  expect(first.data.disputes).toMatchObject([
    {
      provider: whop,
      paymentTransactionId: whopId,
      status: DisputeStatus.WON,
      amount: 6.5,
      chargebackVerified: false,
    },
    {
      provider: stripe,
      paymentTransactionId: stripeId,
      status: DisputeStatus.LOST,
      amount: 12.34,
      chargebackVerified: true,
      evidenceDueBy: new Date("2026-01-12T00:00:00Z"),
    },
    {
      provider: whop,
      paymentTransactionId: whopId,
      status: DisputeStatus.LOST,
      amount: 8,
      chargebackVerified: true,
    },
  ]);
  const next = await PaymentRiskOversightRepository.list(
    { view: OversightView.DISPUTES, page: 2, limit: 3 },
    defaultLocale,
    logger,
    t,
  );
  expect(next).toMatchObject({
    success: true,
    data: {
      hasMore: false,
      disputes: [{ provider: whop, paymentTransactionId: null, amount: 1 }],
    },
  });
  expect(JSON.stringify([first, next])).not.toContain("synthetic");
});

it("lists scored payments and both appeal types without returning ID checks", async () => {
  const { PaymentRiskOversightRepository } = await import("./repository");
  const [scores, idAppeals, refundAppeals] = await Promise.all([
    PaymentRiskOversightRepository.list(
      { view: OversightView.PAYMENTS, page: 1, limit: 20 },
      defaultLocale,
      logger,
      t,
    ),
    PaymentRiskOversightRepository.list(
      { view: OversightView.ID_APPEALS, page: 1, limit: 20 },
      defaultLocale,
      logger,
      t,
    ),
    PaymentRiskOversightRepository.list(
      { view: OversightView.REFUND_APPEALS, page: 1, limit: 20 },
      defaultLocale,
      logger,
      t,
    ),
  ]);
  expect(scores).toMatchObject({
    success: true,
    data: {
      payments: [
        {
          paymentTransactionId: whopId,
          score: 8,
          level: PaymentRiskLevel.LOW,
          action: PaymentRiskAction.NONE,
          attemptActivity,
          signals: [{ code: PaymentRiskSignalCode.THREE_DS }],
        },
        {
          paymentTransactionId: stripeId,
          attemptActivity: null,
        },
        {
          paymentTransactionId: oldWhopId,
          attemptActivity: null,
        },
      ],
    },
  });
  expect(JSON.stringify(scores)).not.toContain("cardholder_fixture_only");
  expect(idAppeals).toMatchObject({
    success: true,
    data: {
      idAppeals: [{ id: idAppealId, status: ApiVerificationStatus.REJECTED }],
    },
  });
  if (idAppeals.success) {
    expect(idAppeals.data.idAppeals).toHaveLength(1);
  }
  expect(refundAppeals).toMatchObject({
    success: true,
    data: {
      refundAppeals: [
        {
          id: refundAppealId,
          status: RefundAppealStatus.PENDING,
          paymentTransactionId: stripeId,
        },
      ],
    },
  });
});

it("localizes available activity and omits the activity section for older assessments", () => {
  const sections = describePaymentAttemptActivity(
    { ...attemptActivity, recentCardCount: 1234 },
    "de-DE",
  );
  expect(sections).toEqual([
    {
      title: "Sperren und Ablehnungen in den letzten 15 Min.",
      fields: [
        { label: "Vom Zahlungsdienstleister blockiert", value: "0" },
        { label: "Endgültige Ablehnungen wegen Betrugsverdachts", value: "0" },
        { label: "Vorläufige Ablehnungen", value: "1" },
        { label: "Ablehnungen wegen Kartenproblemen", value: "0" },
        { label: "Sonstige Ablehnungen", value: "0" },
      ],
    },
    {
      title: "Karten und Konten im Zeitraum von 30 Tagen",
      fields: [
        { label: "Verschiedene Karten", value: "1.234" },
        { label: "Zugehörige Whop-Profile", value: "1" },
        {
          label: "Unterschiedliche Karteninhabernamen auf verschiedenen Karten",
          value: "Nein",
        },
      ],
    },
  ]);
  expect(describePaymentAttemptActivity(null, "de-DE")).toEqual([]);
});

it("counts repeated blocks and payment identities independently for the mail subject", () => {
  expect(strongSignalCount(undefined, undefined, attemptActivity)).toBe(0);
  const repeatedBlocks = {
    ...attemptActivity,
    processorBlockedAttempts: 2,
  };
  expect(strongSignalCount(undefined, undefined, repeatedBlocks)).toBe(1);
  for (const identities of [
    { recentCardCount: 2 },
    { recentWhopAccountCount: 2 },
    { recentCardCount: 2, recentWhopAccountCount: 2 },
  ]) {
    const activity = { ...repeatedBlocks, ...identities };
    expect(strongSignalCount(undefined, undefined, activity)).toBe(2);
    expect(
      strongSignalCount(
        undefined,
        { rapidLadder: true, lowUsageCredits: null },
        activity,
      ),
    ).toBe(3);
  }
  expect(
    strongSignalCount(undefined, undefined, {
      ...repeatedBlocks,
      processorBlockedAttempts: 1,
      recentCardCount: 2,
    }),
  ).toBe(1);
});

it("localizes evidence values and excludes fields outside the safe evidence list", () => {
  expect(
    describeOversightSignal(
      {
        code: PaymentRiskSignalCode.PAYMENT_COUNTRY,
        points: 12,
        evidence: {
          billingCountry: "DE",
          ipBased: true,
          providerIdentifier: "provider_fixture_only",
        },
      },
      "de-DE",
    ),
  ).toMatchObject({
    evidence: [
      {
        key: "billingCountry",
        label: "Rechnungsland",
        value: "DE",
        displayValue: "Deutschland",
      },
      {
        key: "ipBased",
        label: "Land anhand der IP-Adresse ermittelt",
        value: true,
        displayValue: "Ja",
      },
    ],
  });
});

it("denies the same oversight endpoint to a signed-in non-admin", async () => {
  const { tools } = await import("./route");
  const { default: endpoints } = await import("./definition");
  const caller: JwtPrivatePayloadType = {
    isPublic: false,
    id: userId,
    leadId: crypto.randomUUID(),
    roles: [UserRole.CUSTOMER],
  };
  const result = await runEndpoint({
    handler: tools.GET,
    definition: endpoints.GET,
    input: { view: OversightView.DISPUTES, page: 1, limit: 20 },
    user: caller,
    platform: Platform.CLI,
    locale: defaultLocale,
    logger,
    toolExecutionContext: makeHeadlessContext(undefined, undefined, "UTC"),
  });
  expect(result).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.FORBIDDEN,
  });
  const adminResult = await runEndpoint({
    handler: tools.GET,
    definition: endpoints.GET,
    input: { view: OversightView.PAYMENTS, page: 1, limit: 20 },
    user: { ...caller, roles: [UserRole.ADMIN] },
    platform: Platform.MCP,
    locale: defaultLocale,
    logger,
    toolExecutionContext: makeHeadlessContext(undefined, undefined, "UTC"),
  });
  expect(adminResult).toMatchObject({
    success: true,
    data: {
      payments: [
        { paymentTransactionId: whopId, attemptActivity },
        { paymentTransactionId: stripeId, attemptActivity: null },
        { paymentTransactionId: oldWhopId, attemptActivity: null },
      ],
    },
  });
});
