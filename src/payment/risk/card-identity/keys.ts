import "server-only";

import { z } from "zod";

import {
  cardIdentityKey,
  whopCardFingerprint,
  whopFingerprintCardSchema,
} from "./whop";

const text = z.string().nullish().catch(null);
const whopPaymentIdentitySchema = z.object({
  payment_method_type: text,
  payment_instrument: z
    .object({ card: whopFingerprintCardSchema.nullish() })
    .nullish(),
  user: z.object({ id: text }).nullish(),
});
const stripeChargeIdentitySchema = z.object({
  payment_method_details: z.object({
    type: z.string(),
    card: z.object({ fingerprint: text }).nullish(),
  }),
});

export type ProviderIdentityPayload = z.infer<ReturnType<typeof z.json>>;

export function whopCardLinkKeys(payload: ProviderIdentityPayload): string[] {
  const parsed = whopPaymentIdentitySchema.safeParse(payload);
  if (!parsed.success) {
    return [];
  }
  const { payment_instrument, payment_method_type, user } = parsed.data;
  const card = payment_instrument?.card;
  if (
    !card &&
    !["card", "apple_pay", "google_pay"].includes(payment_method_type ?? "")
  ) {
    return [];
  }
  const fingerprint = whopCardFingerprint(card);
  return [
    ...(fingerprint ? [fingerprint] : []),
    ...(user?.id ? [cardIdentityKey("whop-profile", user.id)] : []),
  ];
}

export function stripeCardLinkKeys(payload: ProviderIdentityPayload): string[] {
  const parsed = stripeChargeIdentitySchema.safeParse(payload);
  if (!parsed.success || parsed.data.payment_method_details.type !== "card") {
    return [];
  }
  const fingerprint = parsed.data.payment_method_details.card?.fingerprint;
  return fingerprint ? [cardIdentityKey("stripe-card", fingerprint)] : [];
}
