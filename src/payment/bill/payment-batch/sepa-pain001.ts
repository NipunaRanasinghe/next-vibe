/**
 * ISO 20022 SEPA Credit Transfer (pain.001.001.03) XML generator & ISO 13616 IBAN validator.
 * Pure module: validates IBAN/BIC, sanitizes SEPA Latin text, builds strict XML, and computes SHA-256.
 */

import { createHash } from "node:crypto";

import { escapeXml } from "@/finance/e-invoice/ubl";

/** ISO 13616 expected IBAN lengths by ISO 3166-1 alpha-2 country code. */
const IBAN_COUNTRY_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24,
  AE: 23,
  AL: 28,
  AT: 20,
  AZ: 28,
  BA: 20,
  BE: 16,
  BG: 22,
  BH: 22,
  BR: 29,
  BY: 28,
  CH: 21,
  CR: 22,
  CY: 28,
  CZ: 24,
  DE: 22,
  DK: 18,
  DO: 28,
  EE: 20,
  EG: 29,
  ES: 24,
  FI: 18,
  FO: 18,
  FR: 27,
  GB: 22,
  GE: 22,
  GI: 23,
  GL: 18,
  GR: 27,
  GT: 28,
  HR: 21,
  HU: 28,
  IE: 22,
  IL: 23,
  IQ: 23,
  IS: 26,
  IT: 27,
  JO: 30,
  KW: 30,
  KZ: 20,
  LB: 28,
  LC: 32,
  LI: 21,
  LT: 20,
  LU: 20,
  LV: 21,
  LY: 25,
  MC: 27,
  MD: 24,
  ME: 22,
  MK: 19,
  MR: 27,
  MT: 31,
  MU: 30,
  NL: 18,
  NO: 15,
  PK: 24,
  PL: 28,
  PS: 29,
  PT: 25,
  QA: 29,
  RO: 24,
  RS: 22,
  SA: 24,
  SC: 31,
  SD: 18,
  SE: 24,
  SI: 19,
  SK: 24,
  SM: 27,
  ST: 25,
  SV: 28,
  TL: 23,
  TN: 24,
  TR: 26,
  UA: 29,
  VA: 22,
  VG: 24,
  XK: 20,
};

const SEPA_TRANSLITERATIONS: Readonly<Record<string, string>> = {
  ß: "ss",
  ẞ: "SS",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  ø: "o",
  Ø: "O",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
};

/** Normalize an IBAN by stripping spaces and uppercasing. */
export function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

/** Validate IBAN structure, country length, and ISO 13616 / ISO 7064 Mod-97-10 checksum. */
export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (iban.length < 15 || iban.length > 34) {
    return false;
  }
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
    return false;
  }
  const country = iban.slice(0, 2);
  if (
    Object.hasOwn(IBAN_COUNTRY_LENGTHS, country) &&
    IBAN_COUNTRY_LENGTHS[country] !== iban.length
  ) {
    return false;
  }

  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i += 1) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      const value = code - 55;
      remainder = (remainder * 10 + Math.floor(value / 10)) % 97;
      remainder = (remainder * 10 + (value % 10)) % 97;
    } else {
      return false;
    }
  }
  return remainder === 1;
}

/** Normalize an optional BIC/SWIFT code. */
export function normalizeBic(raw: string | null | undefined): string | null {
  const trimmed = raw?.replace(/\s+/g, "").toUpperCase() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

/** Validate ISO 9362 BIC (8 or 11 characters). */
export function isValidBic(raw: string): boolean {
  const bic = raw.replace(/\s+/g, "").toUpperCase();
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic);
}

/**
 * Sanitize text for the EPC SEPA pain.001.001.03 Latin character set:
 * a-z A-Z 0-9 / - ? : ( ) . , ' + Space
 * Transliterates diacritics, strips control/disallowed characters, and enforces maxLength.
 */
export function sanitizeSepaText(
  value: string,
  maxLength: number,
  fallback = "NOTPROVIDED",
): string {
  let mapped = "";
  for (const ch of value) {
    mapped += Object.hasOwn(SEPA_TRANSLITERATIONS, ch)
      ? SEPA_TRANSLITERATIONS[ch]
      : ch;
  }
  const transliterated = mapped
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");

  const cleaned = transliterated
    .replace(/&/g, "+")
    .replace(/[^A-Za-z0-9/\-?:().,'+ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const candidate = cleaned.length > 0 ? cleaned : fallback;
  return candidate.slice(0, maxLength).trim() || fallback.slice(0, maxLength);
}

/** Sanitize a SEPA identifier (MsgId, PmtInfId, EndToEndId — max 35 chars, no spaces). */
export function sanitizeSepaId(
  value: string,
  maxLength = 35,
  fallback = "NOTPROVIDED",
): string {
  const sanitized = sanitizeSepaText(value, maxLength, fallback)
    .replace(/\s+/g, "-")
    .replace(/^[-/]+|[-/]+$/g, "");
  const result = sanitized.slice(0, maxLength);
  return result.length > 0 ? result : fallback.slice(0, maxLength);
}

/** Parse a decimal monetary amount string or number into exact integer minor units (cents). */
export function amountToCents(amount: string | number): number {
  if (typeof amount === "number") {
    return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
  }
  const trimmed = amount.trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
  }
  const negative = match[1] === "-";
  const whole = Number(match[2]);
  const fracRaw = match[3] ?? "";
  const fracPadded = `${fracRaw}00`;
  const centsTwo = Number(fracPadded.slice(0, 2));
  const roundUp = fracPadded.length > 2 && Number(fracPadded[2]) >= 5 ? 1 : 0;
  const total = whole * 100 + centsTwo + roundUp;
  return negative ? -total : total;
}

/** Format exact integer minor units (cents) as a fixed 2-decimal string (e.g., "123.45"). */
export function formatCentsDecimal(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${fraction}`;
}

export interface SepaPain001Item {
  endToEndId: string;
  amountCents: number;
  creditorName: string;
  creditorIban: string;
  creditorBic?: string | null;
  remittanceInfo: string;
}

export interface SepaPain001Input {
  messageId: string;
  paymentInfoId: string;
  creationDateTime: Date;
  requestedExecutionDate: string;
  debtorName: string;
  debtorIban: string;
  debtorBic?: string | null;
  currency: string;
  items: readonly SepaPain001Item[];
}

export interface SepaPain001Result {
  xml: string;
  sha256: string;
  nbOfTxs: number;
  ctrlSum: string;
}

export const SEPA_PAIN_001_NAMESPACE =
  "urn:iso:std:iso:20022:tech:xsd:pain.001.001.03";

function xmlNode(tag: string, value: string): string {
  return `<${tag}>${escapeXml(value)}</${tag}>`;
}

function formatIsoUtcSeconds(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Compute deterministic SHA-256 hex digest of UTF-8 text content. */
export function sha256Hex(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/**
 * Build a strict, well-formed ISO 20022 SEPA Credit Transfer pain.001.001.03 XML document.
 * Caller must validate currency === "EUR", non-empty items, positive amounts, and valid IBANs.
 */
export function buildSepaPain001Xml(
  input: SepaPain001Input,
): SepaPain001Result {
  const nbOfTxs = input.items.length;
  const totalCents = input.items.reduce(
    (sum, item) => sum + item.amountCents,
    0,
  );
  const ctrlSum = formatCentsDecimal(totalCents);
  const msgId = sanitizeSepaId(input.messageId, 35, "MSG");
  const pmtInfId = sanitizeSepaId(input.paymentInfoId, 35, "PMT");
  const creDtTm = formatIsoUtcSeconds(input.creationDateTime);
  const debtorName = sanitizeSepaText(input.debtorName, 70, "Debtor");
  const debtorIban = normalizeIban(input.debtorIban);
  const debtorBic = normalizeBic(input.debtorBic);
  const currency = input.currency.trim().toUpperCase();

  const debtorAgentLines = debtorBic
    ? [
        "      <DbtrAgt>",
        "        <FinInstnId>",
        `          ${xmlNode("BIC", debtorBic)}`,
        "        </FinInstnId>",
        "      </DbtrAgt>",
      ]
    : [
        "      <DbtrAgt>",
        "        <FinInstnId>",
        "          <Othr>",
        "            <Id>NOTPROVIDED</Id>",
        "          </Othr>",
        "        </FinInstnId>",
        "      </DbtrAgt>",
      ];

  const txLines: string[] = [];
  for (const item of input.items) {
    const endToEndId = sanitizeSepaId(item.endToEndId, 35, "NOTPROVIDED");
    const amountStr = formatCentsDecimal(item.amountCents);
    const creditorName = sanitizeSepaText(item.creditorName, 70, "Creditor");
    const creditorIban = normalizeIban(item.creditorIban);
    const creditorBic = normalizeBic(item.creditorBic);
    const remittance = sanitizeSepaText(
      item.remittanceInfo,
      140,
      "Supplier payment",
    );

    txLines.push("      <CdtTrfTxInf>");
    txLines.push("        <PmtId>");
    txLines.push(`          ${xmlNode("EndToEndId", endToEndId)}`);
    txLines.push("        </PmtId>");
    txLines.push("        <Amt>");
    txLines.push(
      `          <InstdAmt Ccy="${escapeXml(currency)}">${escapeXml(amountStr)}</InstdAmt>`,
    );
    txLines.push("        </Amt>");
    if (creditorBic) {
      txLines.push("        <CdtrAgt>");
      txLines.push("          <FinInstnId>");
      txLines.push(`            ${xmlNode("BIC", creditorBic)}`);
      txLines.push("          </FinInstnId>");
      txLines.push("        </CdtrAgt>");
    }
    txLines.push("        <Cdtr>");
    txLines.push(`          ${xmlNode("Nm", creditorName)}`);
    txLines.push("        </Cdtr>");
    txLines.push("        <CdtrAcct>");
    txLines.push("          <Id>");
    txLines.push(`            ${xmlNode("IBAN", creditorIban)}`);
    txLines.push("          </Id>");
    txLines.push("        </CdtrAcct>");
    txLines.push("        <RmtInf>");
    txLines.push(`          ${xmlNode("Ustrd", remittance)}`);
    txLines.push("        </RmtInf>");
    txLines.push("      </CdtTrfTxInf>");
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<Document xmlns="${SEPA_PAIN_001_NAMESPACE}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`,
    "  <CstmrCdtTrfInitn>",
    "    <GrpHdr>",
    `      ${xmlNode("MsgId", msgId)}`,
    `      ${xmlNode("CreDtTm", creDtTm)}`,
    `      ${xmlNode("NbOfTxs", String(nbOfTxs))}`,
    `      ${xmlNode("CtrlSum", ctrlSum)}`,
    "      <InitgPty>",
    `        ${xmlNode("Nm", debtorName)}`,
    "      </InitgPty>",
    "    </GrpHdr>",
    "    <PmtInf>",
    `      ${xmlNode("PmtInfId", pmtInfId)}`,
    "      <PmtMtd>TRF</PmtMtd>",
    "      <BtchBookg>true</BtchBookg>",
    `      ${xmlNode("NbOfTxs", String(nbOfTxs))}`,
    `      ${xmlNode("CtrlSum", ctrlSum)}`,
    "      <PmtTpInf>",
    "        <SvcLvl>",
    "          <Cd>SEPA</Cd>",
    "        </SvcLvl>",
    "      </PmtTpInf>",
    `      ${xmlNode("ReqdExctnDt", input.requestedExecutionDate)}`,
    "      <Dbtr>",
    `        ${xmlNode("Nm", debtorName)}`,
    "      </Dbtr>",
    "      <DbtrAcct>",
    "        <Id>",
    `          ${xmlNode("IBAN", debtorIban)}`,
    "        </Id>",
    "      </DbtrAcct>",
    ...debtorAgentLines,
    "      <ChrgBr>SLEV</ChrgBr>",
    ...txLines,
    "    </PmtInf>",
    "  </CstmrCdtTrfInitn>",
    "</Document>",
    "",
  ].join("\n");

  return {
    xml,
    sha256: sha256Hex(xml),
    nbOfTxs,
    ctrlSum,
  };
}
