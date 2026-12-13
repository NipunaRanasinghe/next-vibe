import "server-only";

import { and, asc, eq, gte, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import { db } from "next-vibe/database";
import { leads, userLeadLinks } from "next-vibe/identity/lead/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { creditTransactions, creditWallets } from "@/credits/db";
import { CreditTransactionType } from "@/credits/enum";
import { notSignupCarryover } from "@/credits/usage-filter";
import { minorToUsd } from "@/finance/logic";
import { geoCountryForIp } from "@/leads/geo/lookup";
import { growthJourneys } from "@/leads/growth/db";
import {
  getTierCredits,
  getTierProductForPlan,
} from "@/products/repository-client";

import { paymentTransactions, paymentWebhooks } from "../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../enum";
import { decimalToMinor } from "../money";
import {
  type CardPaymentEvidence,
  loadWhopEvidence,
  paymentEvidenceDate,
  WHOP_PAYMENT_PREFIX,
  whopPaymentData,
} from "./provider-evidence";
import { knownCountry, LOW_USAGE_CREDITS } from "./rules";
import type { CardRisk, PurchaseRisk } from "./signals";
import { usAddressMismatch } from "./us-address";

const LADDER_WINDOW_MS = 15 * 60_000;

export async function loadBillingCountries(
  userId: string,
  logger: EndpointLogger,
): Promise<Array<string | null>> {
  const [[journey], [lead]] = await Promise.all([
    db
      .select({ country: growthJourneys.firstGeoCountry })
      .from(growthJourneys)
      .where(eq(growthJourneys.userId, userId))
      .limit(1),
    db
      .select({ country: leads.geoCountry, ip: leads.ipAddress })
      .from(userLeadLinks)
      .innerJoin(leads, eq(leads.id, userLeadLinks.leadId))
      .where(eq(userLeadLinks.userId, userId))
      .orderBy(asc(userLeadLinks.linkedAt))
      .limit(1),
  ]);
  const firstCountry = knownCountry(journey?.country);
  const leadCountry = knownCountry(lead?.country);
  return [
    firstCountry,
    leadCountry ??
      (firstCountry ? null : await geoCountryForIp(lead?.ip, logger)),
  ];
}

export function cardRisk(
  evidence: CardPaymentEvidence | undefined,
  countries: ReadonlyArray<string | null>,
): CardRisk | undefined {
  if (!evidence) {
    return undefined;
  }
  const billingCountry = knownCountry(evidence.country);
  const knownCountries = countries.map(knownCountry).filter(Boolean);
  return {
    whopScore: evidence.riskScore ?? null,
    threeDsUnverified: evidence.threeDsVerified === false,
    countryMismatch:
      billingCountry !== null &&
      knownCountries.length > 0 &&
      !knownCountries.includes(billingCountry),
    addressMismatch: billingCountry === "US" && usAddressMismatch(evidence),
  };
}

export async function loadConversionWhopEvidence(params: {
  userId: string;
  providerSessionId: string;
  whopPaymentId?: string;
}): Promise<CardPaymentEvidence | undefined> {
  const [payment] = await db
    .select({ id: paymentTransactions.providerPaymentIntentId })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, params.userId),
        eq(paymentTransactions.provider, PaymentProvider.WHOP),
        eq(paymentTransactions.providerSessionId, params.providerSessionId),
        params.whopPaymentId
          ? eq(
              paymentTransactions.providerPaymentIntentId,
              params.whopPaymentId,
            )
          : undefined,
      ),
    )
    .limit(1);
  return payment?.id
    ? (await loadWhopEvidence([payment.id])).get(payment.id)
    : undefined;
}

interface PurchaseAttempt {
  at: Date;
  amountMinor: number;
  currency: string;
}

/** Longest strictly rising sequence of distinct checkouts. */
function risingAttempts(attempts: readonly PurchaseAttempt[]): number {
  const sorted = attempts
    .filter((attempt) => attempt.amountMinor > 0)
    .map((attempt) => {
      const usd = minorToUsd(attempt.amountMinor, attempt.currency);
      return {
        at: attempt.at.getTime(),
        group: usd === null ? attempt.currency : "USD",
        amount: usd ?? attempt.amountMinor,
      };
    })
    // Descending amounts for identical timestamps keep them from counting as a rise.
    .toSorted(
      (left, right) => left.at - right.at || right.amount - left.amount,
    );
  const tailsByCurrency = new Map<string, number[]>();
  let longest = 0;
  for (const { group, amount } of sorted) {
    const tails = tailsByCurrency.get(group) ?? [];
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (tails[middle] < amount) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    tails[low] = amount;
    tailsByCurrency.set(group, tails);
    longest = Math.max(longest, tails.length);
  }
  return longest;
}

export async function loadEarlyRisingAttempts(
  userId: string,
  signedUpAt: Date,
  asOf: Date,
  conversion?: { sessionId: string; amountMinor: number; currency: string },
): Promise<number> {
  const end = new Date(
    Math.min(signedUpAt.getTime() + LADDER_WINDOW_MS, asOf.getTime()),
  );
  const rows = await db
    .select({
      sessionId: paymentTransactions.providerSessionId,
      at: paymentTransactions.createdAt,
      amount: paymentTransactions.amount,
      currency: paymentTransactions.currency,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        gte(paymentTransactions.createdAt, signedUpAt),
        lte(paymentTransactions.createdAt, end),
        ne(paymentTransactions.mode, CheckoutMode.SETUP),
        sql`${paymentTransactions.metadata}->>'type' is distinct from 'subscription_renewal'`,
      ),
    );
  const attempts = rows.map((row) => ({
    at: row.at,
    amountMinor: decimalToMinor(row.amount) ?? 0,
    currency: row.currency.toUpperCase(),
  }));
  // Some providers only write a checkout row once the payment webhook arrives.
  if (
    conversion &&
    asOf <= end &&
    asOf >= signedUpAt &&
    !rows.some((row) => row.sessionId === conversion.sessionId)
  ) {
    attempts.push({ ...conversion, at: asOf });
  }
  return risingAttempts(attempts);
}

export async function loadCreditUsageBefore(
  userId: string,
  at: Date,
): Promise<number> {
  const [row] = await db
    .select({
      spent: sql<number>`coalesce(sum(-${creditTransactions.amount}), 0)::float8`,
    })
    .from(creditTransactions)
    .innerJoin(creditWallets, eq(creditTransactions.walletId, creditWallets.id))
    .where(
      and(
        eq(creditTransactions.type, CreditTransactionType.USAGE),
        lt(creditTransactions.amount, 0),
        lte(creditTransactions.createdAt, at),
        notSignupCarryover,
        or(
          eq(creditWallets.userId, userId),
          inArray(
            creditWallets.leadId,
            db
              .select({ id: userLeadLinks.leadId })
              .from(userLeadLinks)
              .where(eq(userLeadLinks.userId, userId)),
          ),
        ),
      ),
    );
  return row?.spent ?? 0;
}

/** Find the most recent settled move to a higher tier for the admin view. */
export async function loadLatestUpgradeAt(
  userId: string,
): Promise<Date | null> {
  const rows = await db
    .select({
      plan: sql<string | null>`${paymentTransactions.metadata}->>'planId'`,
      at: paymentTransactions.updatedAt,
      paidAt: sql<string | null>`${whopPaymentData}->>'paid_at'`,
    })
    .from(paymentTransactions)
    .leftJoin(
      paymentWebhooks,
      and(
        eq(paymentTransactions.provider, PaymentProvider.WHOP),
        eq(
          paymentWebhooks.providerEventId,
          sql`${WHOP_PAYMENT_PREFIX} || ${paymentTransactions.providerPaymentIntentId}`,
        ),
        eq(paymentWebhooks.eventType, "checkout.session.completed"),
      ),
    )
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        eq(paymentTransactions.status, PaymentStatus.SUCCEEDED),
        sql`${paymentTransactions.metadata}->>'type' = 'subscription'`,
        sql`${paymentTransactions.metadata}->>'duplicateMembership' is distinct from 'true'`,
      ),
    );
  const checkouts = rows
    .flatMap((row) => {
      const tier = row.plan ? getTierProductForPlan(row.plan) : null;
      const paidAt = paymentEvidenceDate(row.paidAt);
      return tier
        ? [{ credits: getTierCredits(tier), at: paidAt ?? row.at }]
        : [];
    })
    .toSorted((left, right) => right.at.getTime() - left.at.getTime());
  return (
    checkouts.find(
      (checkout, index) =>
        checkout.credits > (checkouts[index + 1]?.credits ?? Infinity),
    )?.at ?? null
  );
}

export async function loadPurchaseRisk(params: {
  userId: string;
  signedUpAt: Date;
  asOf: Date;
  upgradeAt: Date | null;
  conversion?: { sessionId: string; amountMinor: number; currency: string };
}): Promise<PurchaseRisk> {
  const [risingCount, usage] = await Promise.all([
    loadEarlyRisingAttempts(
      params.userId,
      params.signedUpAt,
      params.asOf,
      params.conversion,
    ),
    params.upgradeAt
      ? loadCreditUsageBefore(params.userId, params.upgradeAt)
      : null,
  ]);
  return {
    rapidLadder: risingCount >= 2,
    lowUsageCredits:
      usage !== null && usage <= LOW_USAGE_CREDITS ? usage : null,
  };
}
