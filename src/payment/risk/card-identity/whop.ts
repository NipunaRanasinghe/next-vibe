import { createHmac } from "node:crypto";

import { identityEnv } from "next-vibe/identity/env";
import { z } from "zod";

const text = z.string().nullish().catch(null);
const integer = z
  .union([z.number(), z.string().regex(/^\d+$/u).transform(Number)])
  .pipe(z.number().int())
  .nullish()
  .catch(null);

export const whopFingerprintCardSchema = z.object({
  brand: text,
  issuer_identification_number: text,
  last4: text,
  exp_month: integer,
  exp_year: integer,
});

export function cardIdentityKey(namespace: string, value: string): string {
  const digest = createHmac("sha256", identityEnv.JWT_SECRET_KEY)
    .update(JSON.stringify(["payment-card-link:v2", namespace, value]))
    .digest("hex");
  return `v2:${digest}`;
}

export function whopCardFingerprint(
  card: z.input<typeof whopFingerprintCardSchema> | null | undefined,
): string | undefined {
  const parsed = whopFingerprintCardSchema.safeParse(card);
  if (!parsed.success) {
    return undefined;
  }
  const {
    issuer_identification_number: bin,
    last4,
    exp_month: month,
    exp_year: year,
  } = parsed.data;
  const brand = parsed.data.brand
    ?.trim()
    .toLowerCase()
    .replace(/[-_\s]/gu, "");
  if (
    !brand ||
    !bin ||
    !/^\d{8}$/u.test(bin) ||
    !last4 ||
    !/^\d{4}$/u.test(last4) ||
    !month ||
    month < 1 ||
    month > 12 ||
    !year ||
    year < 2000 ||
    year > 9999
  ) {
    return undefined;
  }
  return cardIdentityKey(
    "whop-card",
    JSON.stringify([brand, bin, last4, month, year]),
  );
}
