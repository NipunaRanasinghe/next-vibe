import "server-only";

import { createHmac } from "node:crypto";

import { identityEnv } from "next-vibe/identity/env";
import { z } from "zod";

const text = z.string().nullish().catch(null);
const whopPaymentIdentitySchema = z.object({
  payment_method_id: text,
  payment_method_type: text,
  payment_instrument: z
    .object({
      id: text,
      card: z
        .object({
          issuer_identification_number: text,
          last4: text,
        })
        .nullish(),
    })
    .nullish(),
  billing_address: z.object({ name: text }).nullish(),
  user: z.object({ id: text, username: text }).nullish(),
});
const stripeChargeIdentitySchema = z.object({
  payment_method: z.union([z.string(), z.object({ id: z.string() })]).nullish(),
  payment_method_details: z.object({
    type: z.string(),
    card: z.object({ fingerprint: text }).nullish(),
  }),
});

function comparisonKey(
  kind: string,
  value: string | null | undefined,
): string[] {
  if (!value) {
    return [];
  }
  return [
    createHmac("sha256", identityEnv.JWT_SECRET_KEY)
      .update(JSON.stringify(["payment-card-link:v1", kind, value]))
      .digest("hex"),
  ];
}

export type ProviderIdentityPayload = z.infer<ReturnType<typeof z.json>>;

export function whopCardLinkKeys(payload: ProviderIdentityPayload): string[] {
  const parsed = whopPaymentIdentitySchema.safeParse(payload);
  if (!parsed.success) {
    return [];
  }
  const details = parsed.data;
  const card = details.payment_instrument?.card;
  const method = details.payment_method_type;
  if (
    !card &&
    method !== "card" &&
    method !== "apple_pay" &&
    method !== "google_pay"
  ) {
    return [];
  }
  const name = details.billing_address?.name
    ?.normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, " ");
  const iin = card?.issuer_identification_number;
  const last4 = card?.last4;
  const composite =
    name &&
    iin &&
    /^[0-9]{6,8}$/u.test(iin) &&
    last4 &&
    /^[0-9]{4}$/u.test(last4)
      ? JSON.stringify([iin, last4, name])
      : null;
  const profile = details.user?.id;
  const username = details.user?.username?.trim().toLowerCase();
  return [
    ...comparisonKey(
      "whop-method",
      details.payment_method_id ?? details.payment_instrument?.id,
    ),
    ...comparisonKey("whop-card", composite),
    ...comparisonKey("whop-profile", profile),
    // A username is mutable. Corroborate it with the same masked card and name.
    ...comparisonKey(
      "whop-username-card",
      username && composite ? JSON.stringify([username, composite]) : null,
    ),
  ];
}

export function stripeCardLinkKeys(payload: ProviderIdentityPayload): string[] {
  const parsed = stripeChargeIdentitySchema.safeParse(payload);
  if (!parsed.success || parsed.data.payment_method_details.type !== "card") {
    return [];
  }
  const details = parsed.data;
  const method =
    typeof details.payment_method === "string"
      ? details.payment_method
      : details.payment_method?.id;
  return [
    ...comparisonKey("stripe-method", method),
    ...comparisonKey(
      "stripe-card",
      details.payment_method_details.card?.fingerprint,
    ),
  ];
}
