/**
 * Finance revenue adapters (READ-ONLY).
 *
 *  - Stripe: balance transactions (reporting_category charge / refund /
 *    dispute / payout / fee) plus ended subscriptions (status canceled,
 *    ended_at) as cancellations, via the existing Stripe client. Paginated,
 *    capped, idempotent by object id. Balance transactions carry fees (and
 *    renewals recorded before 2026-11); our payment_transactions do not, so
 *    the API is the source of truth.
 *  - Whop: settled sales from payment_transactions and refunds from the
 *    payment ledger and verified webhooks.
 *  - NOWPayments: the local IPN sales/refund ledger, supplemented with
 *    finished payments from the list API when read-only access is configured.
 * Ports are interfaces so tests inject fixtures and never touch a live API.
 */

/* eslint-disable i18next/no-literal-string */

import "server-only";

import { and, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import { db } from "next-vibe/database";
import { z } from "zod";

import {
  paymentRefunds,
  paymentTransactions,
  paymentWebhooks,
} from "@/payment/db";
import {
  PaymentProvider,
  type PaymentProviderValue,
  PaymentStatus,
  RefundStatus,
} from "@/payment/enum";
import { paymentEnv } from "@/payment/env";
import { StripeProvider } from "@/payment/providers/stripe/repository";
import {
  whopMoneyToMinor,
  whopPaymentSchema,
  whopRefundSchema,
} from "@/payment/providers/whop/api";
import { whopEnvelopeSchema } from "@/payment/providers/whop/events";

import { FINANCE_CONFIG } from "../config";
import {
  FinanceSource,
  type FinanceSourceValue,
  RevenueEventKind,
  type RevenueEventKindValue,
} from "../enum";
import { financeEnv } from "../env";
import { minorToUsd } from "../logic";
import type { FinanceHttp } from "./http";
import type { RevenueEventInput } from "./types";

// ─── Stripe ──────────────────────────────────────────────────────────────────

export interface StripeTxn {
  id: string;
  reportingCategory: string;
  /** Minor units, signed (refunds / disputes / payouts are negative) */
  amount: number;
  fee: number;
  currency: string;
  createdUnix: number;
}

export interface StripeCancellation {
  id: string;
  createdUnix: number;
}

export interface StripeLedgerPort {
  listBalanceTransactions(since: Date): Promise<StripeTxn[]>;
  listCancellations(since: Date): Promise<StripeCancellation[]>;
}

const MAX_ITEMS = FINANCE_CONFIG.maxPages * 100;

function sinceUnix(since: Date): number {
  return Math.floor(since.getTime() / 1000);
}

/** null when STRIPE_SECRET_KEY is not configured. */
export function createStripePort(): StripeLedgerPort | null {
  const stripe = StripeProvider.getStripe();
  if (!stripe) {
    return null;
  }
  return {
    async listBalanceTransactions(since) {
      const out: StripeTxn[] = [];
      for await (const bt of stripe.balanceTransactions.list({
        created: { gte: sinceUnix(since) },
        limit: 100,
      })) {
        out.push({
          id: bt.id,
          reportingCategory: bt.reporting_category,
          amount: bt.amount,
          fee: bt.fee,
          currency: bt.currency,
          createdUnix: bt.created,
        });
        if (out.length >= MAX_ITEMS) {
          break;
        }
      }
      return out;
    },
    async listCancellations(since) {
      // From the subscription objects, not customer.subscription.deleted
      // events: Stripe keeps events for 30 days only, so a backfill (or a
      // missed window) would silently lose every older cancellation. A
      // cancellation is a subscription that ENDED (ended_at) inside the window.
      const out: StripeCancellation[] = [];
      const from = sinceUnix(since);
      let scanned = 0;
      for await (const sub of stripe.subscriptions.list({
        status: "canceled",
        limit: 100,
      })) {
        scanned += 1;
        const endedUnix = sub.ended_at ?? sub.canceled_at;
        if (endedUnix !== null && endedUnix >= from) {
          out.push({ id: sub.id, createdUnix: endedUnix });
        }
        if (scanned >= MAX_ITEMS) {
          break;
        }
      }
      return out;
    },
  };
}

export interface RevenuePull {
  events: RevenueEventInput[];
  /** Rows dropped because their currency has no FX rate */
  unconvertible: number;
  note: string | null;
  /**
   * True when the figures come from our own payment records instead of the
   * processor's API (missing credentials, rejected login, or an API that
   * reported nothing while our ledger shows sales). Surfaced as a FALLBACK flag
   * in every report so a degraded source never reads as a verified one.
   */
  fallback: boolean;
}

const STRIPE_KIND: Readonly<Record<string, typeof RevenueEventKindValue>> = {
  charge: RevenueEventKind.CHARGE,
  refund: RevenueEventKind.REFUND,
  dispute: RevenueEventKind.DISPUTE,
  payout: RevenueEventKind.PAYOUT,
  // Account-level Stripe fees (Billing, Radar, ...): a real cost of revenue.
  fee: RevenueEventKind.FEE,
};

export async function pullStripe(
  port: StripeLedgerPort,
  since: Date,
): Promise<RevenuePull> {
  const events: RevenueEventInput[] = [];
  let unconvertible = 0;
  for (const txn of await port.listBalanceTransactions(since)) {
    const kind = STRIPE_KIND[txn.reportingCategory];
    if (kind === undefined) {
      continue;
    }
    const amountUsd = minorToUsd(Math.abs(txn.amount), txn.currency);
    const feeUsd = minorToUsd(Math.abs(txn.fee), txn.currency);
    if (amountUsd === null || feeUsd === null) {
      unconvertible += 1;
      continue;
    }
    events.push({
      source: FinanceSource.STRIPE,
      kind,
      externalId: txn.id,
      amountUsd,
      feeUsd,
      currency: txn.currency.toLowerCase(),
      occurredAt: new Date(txn.createdUnix * 1000),
    });
  }
  for (const c of await port.listCancellations(since)) {
    events.push({
      source: FinanceSource.STRIPE,
      kind: RevenueEventKind.CANCELLATION,
      externalId: c.id,
      amountUsd: 0,
      feeUsd: 0,
      currency: "usd",
      occurredAt: new Date(c.createdUnix * 1000),
    });
  }
  return { events, unconvertible, note: null, fallback: false };
}

// ─── NOWPayments ─────────────────────────────────────────────────────────────

export interface NowPaymentsPayment {
  id: string;
  /** Major units in price currency */
  priceAmount: number;
  priceCurrency: string;
  status: string;
  createdAt: Date;
}

export interface NowPaymentsRefund {
  id: string;
  amount: number;
  currency: string;
  createdAt: Date;
}

/** Env keys that switch NOWPayments revenue from the local fallback to the API. */
export const NOWPAYMENTS_API_ENV_KEYS = [
  "NOWPAYMENTS_API_KEY",
  "NOWPAYMENTS_EMAIL",
  "NOWPAYMENTS_PASSWORD",
] as const;

export interface NowPaymentsLedger {
  /** "api" = live list via JWT, "local" = IPN ledger fallback */
  origin: "api" | "local";
  /** Why the local ledger was used (null on the API path). */
  fallbackReason: string | null;
  payments: NowPaymentsPayment[];
  refunds: NowPaymentsRefund[];
}

export interface NowPaymentsPort {
  load(since: Date): Promise<NowPaymentsLedger>;
}

const npAuthSchema = z.object({ token: z.string().min(1) });
const npListSchema = z.object({
  data: z.array(
    z.object({
      payment_id: z.union([z.string(), z.number()]).transform(String),
      payment_status: z.string(),
      price_amount: z.union([z.number(), z.string()]).transform(Number),
      price_currency: z.string(),
      created_at: z.string(),
    }),
  ),
});

type LedgerProvider =
  | typeof PaymentProvider.WHOP
  | typeof PaymentProvider.NOWPAYMENTS;

const nowPaymentsRefundSchema = z.object({
  payment_id: z.union([z.string(), z.number()]).transform(String),
  invoice_id: z.union([z.string(), z.number()]).transform(String).nullish(),
  payment_status: z.literal("refunded"),
});
const paidStatuses = [PaymentStatus.SUCCEEDED, PaymentStatus.REFUNDED];

/** Refunds from processed, signature-verified webhooks, joined to our sale rows. */
async function loadWebhookRefunds(
  since: Date,
  provider: LedgerProvider,
): Promise<NowPaymentsRefund[]> {
  const isWhop = provider === PaymentProvider.WHOP;
  const rows = await db
    .select({
      body: sql<string>`${paymentWebhooks.data} #>> '{}'`,
      receivedAt: paymentWebhooks.createdAt,
    })
    .from(paymentWebhooks)
    .where(
      and(
        eq(paymentWebhooks.eventType, "charge.refunded"),
        eq(paymentWebhooks.processed, true),
        like(
          paymentWebhooks.providerEventId,
          isWhop ? "whop_refund_%" : "%\\_refunded",
        ),
        gte(paymentWebhooks.createdAt, since),
      ),
    );
  const refunds = new Map<
    string,
    {
      paymentId: string;
      sessionId: string | null;
      receivedAt: Date;
      amountMinor: number | null;
      grossMinor: number | null;
    }
  >();
  for (const row of rows) {
    try {
      if (isWhop) {
        const event = whopEnvelopeSchema.safeParse(JSON.parse(row.body));
        if (!event.success) {
          continue;
        }
        const parsed = whopRefundSchema.safeParse(event.data.data);
        if (!parsed.success) {
          continue;
        }
        const refund = parsed.data;
        const paymentId = refund.payment_id ?? refund.payment?.id;
        const amountMinor = whopMoneyToMinor(refund.amount);
        if (
          !paymentId ||
          amountMinor === null ||
          amountMinor <= 0 ||
          (refund.status && refund.status !== "succeeded")
        ) {
          continue;
        }
        const payment = whopPaymentSchema.safeParse(event.data.data.payment);
        refunds.set(refund.id, {
          paymentId,
          sessionId: null,
          receivedAt: row.receivedAt,
          amountMinor,
          grossMinor: payment.success
            ? whopMoneyToMinor(payment.data.total)
            : null,
        });
      } else {
        const parsed = nowPaymentsRefundSchema.safeParse(JSON.parse(row.body));
        if (parsed.success) {
          refunds.set(parsed.data.payment_id, {
            paymentId: parsed.data.payment_id,
            sessionId: parsed.data.invoice_id ?? null,
            receivedAt: row.receivedAt,
            amountMinor: null,
            grossMinor: null,
          });
        }
      }
    } catch {
      // Old audit rows may lack the raw provider payload.
    }
  }
  if (refunds.size === 0) {
    return [];
  }
  const ids = [...refunds.values()];
  const sales = await db
    .select({
      paymentId: paymentTransactions.providerPaymentIntentId,
      sessionId: paymentTransactions.providerSessionId,
      amount: paymentTransactions.amount,
      currency: paymentTransactions.currency,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.provider, provider),
        inArray(paymentTransactions.status, paidStatuses),
        or(
          inArray(
            paymentTransactions.providerPaymentIntentId,
            ids.map((refund) => refund.paymentId),
          ),
          inArray(
            paymentTransactions.providerSessionId,
            ids.flatMap((refund) => refund.sessionId ?? []),
          ),
        ),
      ),
    );
  const salesByPayment = new Map(sales.map((sale) => [sale.paymentId, sale]));
  const salesBySession = new Map(sales.map((sale) => [sale.sessionId, sale]));
  return [...refunds].flatMap(([id, refund]) => {
    const sale =
      salesByPayment.get(refund.paymentId) ??
      (refund.sessionId ? salesBySession.get(refund.sessionId) : undefined);
    if (!sale) {
      return [];
    }
    const saleMinor = Math.round(Number(sale.amount) * 100);
    // Whop charges are recorded before tax. Apply the same fraction to the
    // pre-tax sale so a full refund never exceeds the reported gross revenue.
    const reversedMinor =
      refund.amountMinor === null
        ? saleMinor
        : refund.grossMinor && refund.grossMinor > 0
          ? Math.round((saleMinor * refund.amountMinor) / refund.grossMinor)
          : refund.amountMinor;
    return [
      {
        id,
        amount: Math.min(saleMinor, reversedMinor) / 100,
        currency: sale.currency,
        createdAt: refund.receivedAt,
      },
    ];
  });
}

/**
 * Remove company-owner self-purchases (internal test charges/refunds) from
 * customer revenue events while preserving any real third-party processor fees.
 */
export function excludeOwnerSelfPurchaseEvents(
  events: readonly RevenueEventInput[],
  ownerExternalIds: ReadonlySet<string>,
): RevenueEventInput[] {
  if (ownerExternalIds.size === 0) {
    return [...events];
  }
  const filtered: RevenueEventInput[] = [];
  for (const event of events) {
    const isCustomerFlow =
      event.kind === RevenueEventKind.CHARGE ||
      event.kind === RevenueEventKind.REFUND;
    if (!isCustomerFlow || !ownerExternalIds.has(event.externalId)) {
      filtered.push(event);
      continue;
    }
    if (event.feeUsd > 0) {
      filtered.push({
        ...event,
        kind: RevenueEventKind.FEE,
        amountUsd: event.feeUsd,
        feeUsd: 0,
      });
    }
  }
  return filtered;
}

/** Local checkout ledger and its refunds. A refunded sale still had a charge. */
export async function loadLocalLedger(
  since: Date,
  fallbackReason: string,
  provider: LedgerProvider = PaymentProvider.NOWPAYMENTS,
): Promise<NowPaymentsLedger> {
  const tx = await db
    .select()
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.provider, provider),
        inArray(paymentTransactions.status, paidStatuses),
        gte(paymentTransactions.createdAt, since),
      ),
    );
  const refunds = await db
    .select({ r: paymentRefunds })
    .from(paymentRefunds)
    .innerJoin(
      paymentTransactions,
      eq(paymentRefunds.transactionId, paymentTransactions.id),
    )
    .where(
      and(
        eq(paymentTransactions.provider, provider),
        eq(paymentRefunds.status, RefundStatus.SUCCEEDED),
        gte(paymentRefunds.createdAt, since),
      ),
    );
  const refundEvents = new Map(
    (await loadWebhookRefunds(since, provider)).map((refund) => [
      refund.id,
      refund,
    ]),
  );
  for (const { r } of refunds) {
    refundEvents.set(r.providerRefundId, {
      id: r.providerRefundId,
      amount: Number(r.amount),
      currency: r.currency,
      createdAt: r.createdAt,
    });
  }
  return {
    origin: "local",
    fallbackReason,
    payments: tx.map((row) => ({
      id: row.providerPaymentIntentId ?? row.providerSessionId ?? row.id,
      priceAmount: Number(row.amount),
      priceCurrency: row.currency,
      status: "finished",
      createdAt: row.createdAt,
    })),
    refunds: [...refundEvents.values()],
  };
}

export function createNowPaymentsPort(
  http: FinanceHttp,
): NowPaymentsPort | null {
  const apiKey = paymentEnv.NOWPAYMENTS_API_KEY;
  if (!apiKey) {
    return null;
  }
  const base = paymentEnv.NOWPAYMENTS_API_URL;
  const email = financeEnv.NOWPAYMENTS_EMAIL;
  const password = financeEnv.NOWPAYMENTS_PASSWORD;
  return {
    async load(since) {
      if (!email || !password) {
        const missing = [
          email ? null : "NOWPAYMENTS_EMAIL",
          password ? null : "NOWPAYMENTS_PASSWORD",
        ].filter((k): k is string => k !== null);
        return loadLocalLedger(since, `${missing.join(" + ")} not set`);
      }
      const auth = await http({
        url: `${base}/auth`,
        method: "POST",
        headers: { "x-api-key": apiKey },
        body: { email, password },
      });
      const token = npAuthSchema.safeParse(auth.json);
      if (auth.status !== 200 || !token.success) {
        return loadLocalLedger(
          since,
          `NOWPayments POST /auth rejected the login (HTTP ${auth.status}): check NOWPAYMENTS_EMAIL / NOWPAYMENTS_PASSWORD, and that the account has no 2FA on API login`,
        );
      }
      const payments: NowPaymentsPayment[] = [];
      for (let page = 0; page < FINANCE_CONFIG.maxPages; page += 1) {
        const query = new URLSearchParams({
          limit: "100",
          page: String(page),
          sortBy: "created_at",
          orderBy: "desc",
          dateFrom: since.toISOString(),
        });
        const res = await http({
          url: `${base}/payment/?${query.toString()}`,
          method: "GET",
          headers: {
            "x-api-key": apiKey,
            Authorization: `Bearer ${token.data.token}`,
          },
        });
        const list = npListSchema.safeParse(res.json);
        if (res.status !== 200 || !list.success) {
          break;
        }
        for (const p of list.data.data) {
          payments.push({
            id: p.payment_id,
            priceAmount: p.price_amount,
            priceCurrency: p.price_currency,
            status: p.payment_status,
            createdAt: new Date(p.created_at),
          });
        }
        if (list.data.data.length < 100) {
          break;
        }
      }
      // The API can omit a refunded charge or still show a partial payment.
      // Keep every settled local sale, keyed by the same processor payment id.
      const local = await loadLocalLedger(since, "local ledger");
      const apiSales = payments.filter(
        (payment) => payment.status === "finished",
      );
      const byId = new Map(apiSales.map((payment) => [payment.id, payment]));
      for (const payment of local.payments) {
        byId.set(payment.id, payment);
      }
      return {
        origin: "api",
        fallbackReason: null,
        payments: [...byId.values()],
        refunds: local.refunds,
      };
    },
  };
}

export async function pullWhop(since: Date): Promise<RevenuePull> {
  const ledger = await loadLocalLedger(
    since,
    "Whop payment ledger",
    PaymentProvider.WHOP,
  );
  return {
    ...paymentLedgerEvents(ledger, FinanceSource.WHOP),
    note: "Whop checkout ledger and verified refunds. Processor fees and payouts are unavailable.",
    fallback: false,
  };
}

function paymentLedgerEvents(
  ledger: NowPaymentsLedger,
  source: typeof FinanceSource.NOWPAYMENTS | typeof FinanceSource.WHOP,
): Pick<RevenuePull, "events" | "unconvertible"> {
  const events: RevenueEventInput[] = [];
  let unconvertible = 0;
  for (const p of ledger.payments) {
    if (p.status !== "finished") {
      continue;
    }
    const amountUsd = minorToUsd(
      Math.round(p.priceAmount * 100),
      p.priceCurrency,
    );
    if (amountUsd === null) {
      unconvertible += 1;
      continue;
    }
    events.push({
      source,
      kind: RevenueEventKind.CHARGE,
      externalId: p.id,
      amountUsd,
      feeUsd: 0,
      currency: p.priceCurrency.toLowerCase(),
      occurredAt: p.createdAt,
    });
  }
  for (const r of ledger.refunds) {
    const amountUsd = minorToUsd(Math.round(r.amount * 100), r.currency);
    if (amountUsd === null) {
      unconvertible += 1;
      continue;
    }
    events.push({
      source,
      kind: RevenueEventKind.REFUND,
      externalId: r.id,
      amountUsd,
      feeUsd: 0,
      currency: r.currency.toLowerCase(),
      occurredAt: r.createdAt,
    });
  }
  return { events, unconvertible };
}

export function pullNowPayments(ledger: NowPaymentsLedger): RevenuePull {
  return {
    ...paymentLedgerEvents(ledger, FinanceSource.NOWPAYMENTS),
    note:
      ledger.origin === "local"
        ? `FALLBACK: local IPN ledger (payment_transactions), not the NOWPayments API (${ledger.fallbackReason ?? "API unavailable"}). Payments whose IPN never arrived stay "pending" and are NOT counted; payouts unavailable. Enable the API path with ${NOWPAYMENTS_API_ENV_KEYS.join(" + ")}.`
        : "Payouts unavailable (not pulled).",
    fallback: ledger.origin === "local",
  };
}

// ─── Local sales ledger (our own DB) ─────────────────────────────────────────

/**
 * Real sales from our own records, used when a processor's external API key is
 * not configured (so revenue is never silently $0 while real money came in).
 *
 * Source of truth: payment_transactions with status SUCCEEDED (pending /
 * processing / failed are NOT revenue) plus their succeeded refunds, by UTC day
 * and currency, normalized to USD via the static FX table. A currency without a
 * rate is counted as unconvertible, never guessed. Idempotent by the row id, so
 * a re-pull inside the window rebuilds the same snapshots.
 *
 * Deliberately NOT sourced from credit_transactions `purchase` rows: those carry
 * credit counts and an unreliable `totalPaid` (often 0 for crypto / webhook
 * grants), so they are the wrong yardstick for cash received.
 */
export async function pullLocalPaymentLedger(
  provider: typeof PaymentProviderValue,
  source: typeof FinanceSourceValue,
  since: Date,
): Promise<RevenuePull> {
  const charges = await db
    .select()
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.provider, provider),
        eq(paymentTransactions.status, PaymentStatus.SUCCEEDED),
        gte(paymentTransactions.createdAt, since),
      ),
    );
  const refunds = await db
    .select({ r: paymentRefunds })
    .from(paymentRefunds)
    .innerJoin(
      paymentTransactions,
      eq(paymentRefunds.transactionId, paymentTransactions.id),
    )
    .where(
      and(
        eq(paymentTransactions.provider, provider),
        eq(paymentRefunds.status, RefundStatus.SUCCEEDED),
        gte(paymentRefunds.createdAt, since),
      ),
    );

  const events: RevenueEventInput[] = [];
  let unconvertible = 0;
  for (const row of charges) {
    const amountUsd = minorToUsd(
      Math.round(Number(row.amount) * 100),
      row.currency,
    );
    if (amountUsd === null) {
      unconvertible += 1;
      continue;
    }
    events.push({
      source,
      kind: RevenueEventKind.CHARGE,
      externalId: row.id,
      amountUsd,
      feeUsd: 0,
      currency: row.currency.toLowerCase(),
      occurredAt: row.createdAt,
    });
  }
  for (const { r } of refunds) {
    const amountUsd = minorToUsd(
      Math.round(Number(r.amount) * 100),
      r.currency,
    );
    if (amountUsd === null) {
      unconvertible += 1;
      continue;
    }
    events.push({
      source,
      kind: RevenueEventKind.REFUND,
      externalId: r.id,
      amountUsd,
      feeUsd: 0,
      currency: r.currency.toLowerCase(),
      occurredAt: r.createdAt,
    });
  }
  return {
    events,
    unconvertible,
    note: "FALLBACK: local sales ledger (payment_transactions), not the processor API: succeeded checkouts and (since 2026-11) Stripe renewals; fees and payouts are NOT in it.",
    fallback: true,
  };
}

/**
 * Reconcile a live-processor pull against our own sales ledger.
 *
 * The processor API is trusted when it actually reports sales. When it reports
 * none (key points at an empty / test account, or the account simply diverges
 * from our records) we take charges + refunds from our own succeeded
 * payment_transactions so real revenue is never reported as $0, while keeping
 * any dispute / payout / cancellation signal the processor did return.
 *
 * NOTE (flagged): if a live account returns SOME charges but is missing others
 * that exist only locally, we trust the processor and do not add the local
 * ones - this avoids double counting but can under-count a half-synced account.
 */
export async function reconcileWithLocalSales(
  external: RevenuePull,
  provider: typeof PaymentProviderValue,
  source: typeof FinanceSourceValue,
  since: Date,
): Promise<RevenuePull> {
  if (external.events.some((e) => e.kind === RevenueEventKind.CHARGE)) {
    return external;
  }
  const local = await pullLocalPaymentLedger(provider, source, since);
  // A quiet window (no sales anywhere) is not a fallback: nothing was replaced.
  if (!local.events.some((e) => e.kind === RevenueEventKind.CHARGE)) {
    return external;
  }
  const keep = external.events.filter(
    (e) =>
      e.kind !== RevenueEventKind.CHARGE && e.kind !== RevenueEventKind.REFUND,
  );
  const note = [
    external.note,
    "processor API reported no charges while our ledger has sales",
    local.note,
  ].filter((n): n is string => n !== null);
  return {
    events: [...local.events, ...keep],
    unconvertible: local.unconvertible + external.unconvertible,
    note: note.join("; "),
    fallback: true,
  };
}
