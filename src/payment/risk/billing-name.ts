import { z } from "zod";

export const billingNameIssueSchema = z.enum([
  "placeholder",
  "city",
  "business_word",
]);

const PLACEHOLDERS = new Set(["shop", "test"]);
const BUSINESS_WORDS = new Set([
  "business",
  "company",
  "corporation",
  "enterprise",
  "enterprises",
  "holdings",
  "inc",
  "incorporated",
  "limited",
  "llc",
  "llp",
  "ltd",
  "store",
]);

function normalizeBillingText(value: string | null | undefined): string {
  return (
    value
      ?.normalize("NFKD")
      .toLowerCase()
      .replace(/\p{Diacritic}|\p{Cf}|['’]/gu, "")
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
      .trim() ?? ""
  );
}

/** Derive a reason from a signed billing name and city without retaining either input. */
export function classifyBillingName(
  name: string | null | undefined,
  city: string | null | undefined,
): z.infer<typeof billingNameIssueSchema> | undefined {
  const normalized = normalizeBillingText(name);
  if (!normalized) {
    return undefined;
  }
  if (PLACEHOLDERS.has(normalized)) {
    return "placeholder";
  }
  if (normalized === normalizeBillingText(city)) {
    return "city";
  }
  return BUSINESS_WORDS.has(normalized) ? "business_word" : undefined;
}
