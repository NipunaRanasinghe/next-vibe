import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "next-vibe/database";
import type Stripe from "stripe";
import { z } from "zod";

import { paymentWebhooks } from "../db";
import { cardholderComparisonKey } from "../providers/whop/attempt-evidence";
import { billingNameIssueSchema, classifyBillingName } from "./billing-name";
import { cardholderTokenKeys } from "./card-identity/name-tokens";
import {
  whopCardFingerprint,
  whopFingerprintCardSchema,
} from "./card-identity/whop";
import { stripeChargeIntent, webhookPayload } from "./provider-payload";

export const WHOP_PAYMENT_PREFIX = "whop_payment_";
export const whopPaymentData = sql`${webhookPayload(paymentWebhooks.data)}->'data'`;
export const whopCard = sql`(${whopPaymentData}->'payment_instrument'->'card')`;
export const whopIin = sql`(${whopCard}->>'issuer_identification_number')`;
export const whopLastFour = sql`(${whopCard}->>'last4')`;
export const whopBillingAddress = sql`(${whopPaymentData}->'billing_address')`;
const whopChecks = sql`(${whopPaymentData}->'verification_checks')`;
const stripeChargeData = sql`${webhookPayload(paymentWebhooks.data)}->'data'->'object'`;
const stripeChargeEvent = sql`${paymentWebhooks.eventType} in ('charge.succeeded', 'charge.updated')`;
const riskScoreSchema = z.number().min(0).max(100).nullish().catch(null);
const textField = z.string().nullish().catch(null);
const riskLevelSchema = z
  .enum(["normal", "elevated", "highest", "not_assessed", "unknown"])
  .nullish()
  .catch(null);

const cardEvidenceSchema = z.object({
  riskScore: riskScoreSchema,
  threeDsVerified: z.boolean().nullish().catch(null),
  country: textField,
  cardCountry: textField,
  city: textField,
  state: textField,
  postal_code: textField,
  paidAt: textField,
  method: textField,
  cardIdentity: textField,
  cardholderTokens: z.array(z.string()).optional(),
  whopCard: whopFingerprintCardSchema.nullish().catch(null),
  cardholderKey: textField,
  providerAccount: textField,
  riskLevel: riskLevelSchema,
  // Used in memory to look up checkout country.
  checkoutIp: textField,
  avsAddressFailed: z.boolean().optional(),
  avsZipFailed: z.boolean().optional(),
  billingNameIssue: billingNameIssueSchema.optional(),
});
export type CardPaymentEvidence = z.infer<typeof cardEvidenceSchema>;

const whopEvidenceRowSchema = cardEvidenceSchema.extend({
  cardholderName: textField,
  avsAddressCheck: textField,
  avsZipCheck: textField,
});

export function whopAvsFailed(value: string | null | undefined): boolean {
  return value?.toLowerCase() === "fail";
}

export async function loadWhopEvidence(
  paymentIds: readonly string[],
): Promise<Map<string, CardPaymentEvidence>> {
  const evidence = new Map<string, CardPaymentEvidence>();
  if (paymentIds.length === 0) {
    return evidence;
  }
  const rows = await db
    .select({
      id: paymentWebhooks.providerEventId,
      riskScore: sql`${whopPaymentData}->'risk_score'`,
      threeDsVerified: sql`${whopPaymentData}->'three_ds_verified'`,
      country: sql`${whopBillingAddress}->>'country'`,
      cardCountry: sql`${whopPaymentData}->'payment_instrument'->'card'->>'issuing_country'`,
      city: sql`${whopBillingAddress}->'city'`,
      state: sql`${whopBillingAddress}->>'state'`,
      postal_code: sql`${whopBillingAddress}->>'postal_code'`,
      paidAt: sql`${whopPaymentData}->>'paid_at'`,
      method: sql`${whopPaymentData}->>'payment_method_type'`,
      // Only used to count distinct instruments and profiles for this account.
      whopCard: sql`${whopCard}`,
      providerAccount: sql`${whopPaymentData}->'user'->>'id'`,
      cardholderName: sql`${whopBillingAddress}->'name'`,
      checkoutIp: sql`${whopPaymentData}->'ip_address'`,
      avsAddressCheck: sql`${whopChecks}->'address_line1'`,
      avsZipCheck: sql`${whopChecks}->'zip_code'`,
    })
    .from(paymentWebhooks)
    .where(
      and(
        inArray(
          paymentWebhooks.providerEventId,
          paymentIds.map((id) => `${WHOP_PAYMENT_PREFIX}${id}`),
        ),
        inArray(paymentWebhooks.eventType, [
          "checkout.session.completed",
          "invoice.paid",
        ]),
      ),
    );
  // The signed body is recorded before fulfillment, which includes sending the mail.
  for (const row of rows) {
    const parsed = whopEvidenceRowSchema.safeParse(row);
    if (parsed.success) {
      const { cardholderName, avsAddressCheck, avsZipCheck, ...cardEvidence } =
        parsed.data;
      const fingerprint = whopCardFingerprint(cardEvidence.whopCard);
      evidence.set(row.id.slice(WHOP_PAYMENT_PREFIX.length), {
        ...cardEvidence,
        cardIdentity: fingerprint,
        cardholderTokens: cardholderTokenKeys(cardholderName),
        cardholderKey: cardholderComparisonKey(cardholderName),
        avsAddressFailed: whopAvsFailed(avsAddressCheck),
        avsZipFailed: whopAvsFailed(avsZipCheck),
        billingNameIssue: classifyBillingName(
          cardholderName,
          cardEvidence.city,
        ),
      });
    }
  }
  return evidence;
}

const stripeChargeSchema = z.object({
  created: z.number().int().nonnegative(),
  paid: z.literal(true),
  payment_method_details: z.object({
    type: z.string(),
    card: z
      .object({
        country: textField,
        fingerprint: textField,
        three_d_secure: z.object({ result: textField }).nullish(),
      })
      .nullish(),
  }),
  billing_details: z
    .object({
      name: textField,
      address: z
        .object({
          country: textField,
          city: textField,
          state: textField,
          postal_code: textField,
        })
        .nullish(),
    })
    .nullish(),
  outcome: z
    .object({ risk_score: riskScoreSchema, risk_level: riskLevelSchema })
    .nullish(),
});

export function stripeCardEvidence(
  charge: z.infer<ReturnType<typeof z.json>> | StripeChargeInput,
): CardPaymentEvidence | undefined {
  const parsed = stripeChargeSchema.safeParse(charge);
  if (!parsed.success) {
    return undefined;
  }
  const { created, billing_details, outcome, payment_method_details } =
    parsed.data;
  const card = payment_method_details.card;
  const threeDs = card?.three_d_secure?.result;
  return {
    paidAt: new Date(created * 1000).toISOString(),
    method: payment_method_details.type,
    riskScore: outcome?.risk_score,
    riskLevel: outcome?.risk_level,
    threeDsVerified: card ? threeDs === "authenticated" : null,
    cardCountry: card?.country,
    cardIdentity: card?.fingerprint,
    cardholderKey: cardholderComparisonKey(billing_details?.name),
    country: billing_details?.address?.country,
    city: billing_details?.address?.city,
    state: billing_details?.address?.state,
    postal_code: billing_details?.address?.postal_code,
  };
}

type StripeChargeInput = Pick<
  Stripe.Charge,
  "created" | "paid" | "billing_details" | "outcome" | "payment_method_details"
>;

export async function loadStripeEvidence(
  intentId: string,
): Promise<CardPaymentEvidence | undefined> {
  const [row] = await db
    .select({
      charge: sql<z.infer<ReturnType<typeof z.json>>>`${stripeChargeData}`,
    })
    .from(paymentWebhooks)
    .where(
      and(
        stripeChargeEvent,
        eq(stripeChargeIntent(paymentWebhooks.data), intentId),
        sql`${stripeChargeData}->'paid' = 'true'::jsonb`,
      ),
    )
    .orderBy(desc(paymentWebhooks.createdAt))
    .limit(1);
  return row ? stripeCardEvidence(row.charge) : undefined;
}

export function paymentEvidenceDate(
  value: string | null | undefined,
): Date | null {
  const paidAt = value ? new Date(value) : null;
  return paidAt && Number.isFinite(paidAt.getTime()) ? paidAt : null;
}

export function isCardPaymentMethod(
  method: string | null | undefined,
): boolean {
  return method === "card" || method === "apple_pay" || method === "google_pay";
}
