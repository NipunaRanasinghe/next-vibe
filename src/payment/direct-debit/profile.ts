/**
 * Direct debit country profile.
 *
 * SEPA direct debit (EPC SDD Core and B2B rulebooks) runs in the countries of
 * the SEPA scheme, in euro only. The rules that matter for a collection file
 * are the same everywhere: the creditor needs a SEPA creditor identifier,
 * the debtor is told the amount and date in advance (14 calendar days unless
 * a shorter period was agreed), the file reaches the bank at least one
 * business day before the collection date, and a mandate lapses 36 months
 * after its last collection. A company outside SEPA gets a clear "not
 * available" instead of a file its bank would reject.
 *
 * Draft profile: check the pre-notification period agreed in your terms.
 */

export interface DirectDebitProfile {
  country: string;
  available: boolean;
  scheme: "SEPA" | null;
  currency: "EUR";
  /** Days the debtor must know the amount and date before collection. */
  preNotificationDays: number;
  /** Business days the file must reach the bank before the collection date. */
  leadBusinessDays: number;
  /** Months without a collection after which a mandate lapses. */
  mandateExpiryMonths: number;
  legalBasis: string;
}

/** Countries and territories of the SEPA scheme (EPC list). */
export const SEPA_COUNTRIES: ReadonlySet<string> = new Set([
  "AD",
  "AT",
  "BE",
  "BG",
  "CH",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GB",
  "GI",
  "GR",
  "HR",
  "HU",
  "IE",
  "IS",
  "IT",
  "LI",
  "LT",
  "LU",
  "LV",
  "MC",
  "MT",
  "NL",
  "NO",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
  "SM",
  "VA",
  "AL",
  "MD",
  "ME",
  "MK",
  "RS",
]);

const SEPA_RULES =
  "EPC SEPA Direct Debit Core and B2B rulebooks; Regulation (EU) No 260/2012";

export function directDebitProfile(
  country: string | null | undefined,
): DirectDebitProfile {
  const code = (country ?? "").trim().toUpperCase();
  const available = SEPA_COUNTRIES.has(code);
  return {
    country: code,
    available,
    scheme: available ? "SEPA" : null,
    currency: "EUR",
    preNotificationDays: 14,
    leadBusinessDays: 1,
    mandateExpiryMonths: 36,
    legalBasis: available ? SEPA_RULES : "",
  };
}

function lettersToDigits(value: string): string {
  let result = "";
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    result += code >= 65 && code <= 90 ? String(code - 55) : ch;
  }
  return result;
}

function mod97(digits: string): number {
  let remainder = 0;
  for (const ch of digits) {
    remainder = (remainder * 10 + Number(ch)) % 97;
  }
  return remainder;
}

export function normalizeCreditorId(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

/**
 * SEPA creditor identifier: country code, two check digits, a three
 * character business code (ignored by the check) and the national id. The
 * check digits are ISO 7064 mod 97-10 over national id + country + "00".
 */
export function isValidCreditorId(raw: string): boolean {
  const id = normalizeCreditorId(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/.test(id) || id.length > 35) {
    return false;
  }
  const country = id.slice(0, 2);
  const check = Number(id.slice(2, 4));
  const national = id.slice(7);
  const expected = 98 - mod97(lettersToDigits(`${national}${country}00`));
  return check === expected;
}

/** Add business days (Mon-Fri) to an ISO date. Holidays are not known here. */
export function addBusinessDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  let left = days;
  while (left > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      left -= 1;
    }
  }
  return date.toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addMonths(isoDate: string, months: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

/** A mandate lapses when its last use (or signature) is too long ago. */
export function mandateLapsed(
  mandate: { signedOn: string; lastCollectionOn: string | null },
  onDate: string,
  expiryMonths: number,
): boolean {
  return (
    addMonths(mandate.lastCollectionOn ?? mandate.signedOn, expiryMonths) <
    onDate
  );
}
