import "server-only";

import { z } from "zod";

import { BANK_STATEMENT_ROW_LIMIT } from "./csv";
import { statementBalanceCheck } from "./statement-balances";
import { hasPdfHeader } from "./statement-file";
import {
  BANK_STATEMENT_PDF_BASE64_LIMIT,
  BANK_STATEMENT_PDF_LIMIT,
  BANK_STATEMENT_PDF_MAX_PAGES,
  type PdfStatementMetadata,
  statementAmount,
  type StatementBalances,
  statementCurrency,
  type StatementRows,
  type StatementSourceRow,
} from "./statement-format";

export interface PdfStatementPage {
  num: number;
  text: string;
}

/**
 * Supported deterministic PDF bank statement text layouts:
 * - Generic ISO-style multi-page text-layer statements ("iso-table") across
 *   European and international banks (EN, DE, SK/CS, FR, ES, IT, PL, PT, ID):
 *   - Statement header metadata: IBAN or account number, currency, statement period
 *   - Opening and closing balances (labeled in any supported language)
 *   - Optional page indicators (`Page X of Y`, `Seite X von Y`, `Strana X / Y`, etc.)
 *   - Transaction rows with booking date, optional value date, description/counterparty,
 *     optional IBAN/reference, and signed amount (or Debit/Credit columns + optional balance)
 */
export const SUPPORTED_PDF_STATEMENT_LAYOUTS = ["iso-table"] as const;

const isoDateSchema = z.iso.date();

const PAGE_MARKER_PATTERN =
  /(?:^|\s)(?:page|seite|strana|strona|str\.?|página|pagina|pág\.?|pag\.?|halaman|hal\.?)\s+(\d{1,3})\s*(?:of|von|z|sur|de|di|dari|\/)\s*(\d{1,3})(?:\s|$)/iu;

const OPENING_BALANCE_LABEL =
  /^(?:opening\s+balance|beginning\s+balance|starting\s+balance|previous\s+balance|balance\s+brought\s+forward|brought\s+forward|anfangssaldo|alter\s+kontostand|anfangsbestand|startsaldo|počiatočný\s+zostatok|pociatocny\s+zostatok|počáteční\s+zůstatek|začiatočný\s+zostatok|solde\s+initial|ancien\s+solde|solde\s+d['’]ouverture|solde\s+de\s+départ|saldo\s+inicial|saldo\s+anterior|saldo\s+de\s+apertura|saldo\s+iniziale|saldo\s+precedente|saldo\s+di\s+apertura|saldo\s+początkowe|saldo\s+otwarcia|poprzednie\s+saldo|saldo\s+de\s+abertura|saldo\s+awal)\b/iu;

const CLOSING_BALANCE_LABEL =
  /^(?:closing\s+balance|ending\s+balance|final\s+balance|new\s+balance|current\s+balance|endsaldo|neuer\s+kontostand|schlusssaldo|endbestand|konečný\s+zostatok|konecny\s+zostatok|konečný\s+zůstatek|závěrečný\s+zůstatek|solde\s+final|nouveau\s+solde|solde\s+de\s+clôture|saldo\s+final|saldo\s+de\s+cierre|nuevo\s+saldo|saldo\s+finale|nuovo\s+saldo|saldo\s+di\s+chiusura|saldo\s+końcowe|saldo\s+zamknięcia|nowe\s+saldo|saldo\s+de\s+fechamento|novo\s+saldo|saldo\s+akhir)\b/iu;

const SUMMARY_SKIP_LABEL =
  /^(?:subtotal|carry\s+forward|carried\s+forward|total\s+(?:debits?|credits?|movements?|transactions?)|sum\s+of\s+(?:debits?|credits?)|zwischensumme|übertrag|summe\s+(?:soll|haben|umsätze)|medzisúčet|spolu\s+(?:debet|kredit|obraty)|celkom|total\s+(?:débits?|crédits?)|totale\s+(?:dare|avere)|suma\s+(?:uznań|obciążeń)|jumlah\s+(?:debit|kredit))\b/iu;

const PERIOD_LABEL =
  /^(?:statement\s+period|period|zeitraum|auszugszeitraum|obdobie|období|période|periodo|período|okres|periode)\b/iu;

const CURRENCY_LABEL =
  /^(?:currency|account\s+currency|währung|kontowährung|mena|mena\s+účtu|devise|moneda|valuta|waluta|moeda|mata\s+uang)\b[:\s-]*(.*)$/iu;

const ACCOUNT_NUMBER_LABEL =
  /^(?:account\s+(?:number|no\.?|id)|kontonummer|konto|číslo\s+účtu|cislo\s+uctu|numéro\s+de\s+compte|número\s+de\s+cuenta|numero\s+di\s+conto|numer\s+(?:konta|rachunku)|número\s+da\s+conta|nomor\s+rekening)\b[:\s-]*(.*)$/iu;

const IBAN_PATTERN =
  /\b([A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?)\b/u;

const DATE_TOKEN_PATTERN =
  /(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\s?\d{1,2}\.\s?\d{4}|\d{1,2}\/\d{1,2}\/\d{4})/gu;

const LEADING_DATE_PATTERN =
  /^(\d{4}-\d{2}-\d{2}|\d{1,2}\.\s?\d{1,2}\.\s?\d{4}|\d{1,2}\/\d{1,2}\/\d{4})(?=$|\s|\t)/u;

const DATE_LIKE_START_PATTERN = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}(?=$|\s|\t)/u;

const TABLE_DATE_HEADER =
  /\b(?:booking\s*date|booked\s*date|date|buchungstag|buchungsdatum|datum|dátum(?:\s+zaúčtovania)?|fecha|data|tanggal)\b/iu;

const TABLE_AMOUNT_HEADER =
  /\b(?:amount|betrag|suma|částka|montant|importe|importo|kwota|valor|jumlah|debit|credit|soll|haben|debet|kredit)\b/iu;

const TABLE_BALANCE_HEADER =
  /\b(?:balance|zostatok|zůstatek|saldo|solde|kontostand)\b/iu;

const TABLE_DEBIT_HEADER = /\b(?:debit|soll|debet|débit|obciążenie|dare)\b/iu;
const TABLE_CREDIT_HEADER =
  /\b(?:credit|haben|kredit|crédit|uznanie|avere)\b/iu;

const REFERENCE_LABEL_PATTERN =
  /\b(?:ref(?:erence|erencia|erenz)?|tx\s*id|transaction\s*id|id|vs)\s*[:#]\s*([A-Z0-9][A-Z0-9._:/-]{1,127})\b/iu;

const CURRENCY_SYMBOLS: Record<string, string> = {
  "€": "EUR",
  "£": "GBP",
  "₹": "INR",
};

interface ParsedMoney {
  amount: string;
  currency?: string;
  hasExplicitSign: boolean;
}

interface ParsedBalanceLine {
  amount: string;
  currency?: string;
  date?: string;
}

interface TableLayout {
  hasRunningBalance: boolean;
  hasDebitCredit: boolean;
}

interface DateContext {
  allowSlashDmy: boolean;
}

const ISO_CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

function validIsoCurrency(code: string | undefined): string | undefined {
  const normalized = statementCurrency(code);
  return normalized && ISO_CURRENCIES.has(normalized) ? normalized : undefined;
}

function normalizeIban(candidate: string): string | undefined {
  const compact = candidate.replaceAll(/\s+/gu, "").toUpperCase();
  return /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/u.test(compact) ? compact : undefined;
}

function extractCurrencyFromFragment(
  fragment: string,
  strictParenthesized = false,
): string | undefined {
  if (strictParenthesized) {
    const parenMatch = /\(([A-Z]{3})\)/u.exec(fragment);
    const parenCode = validIsoCurrency(parenMatch?.[1]);
    if (parenCode) {
      return parenCode;
    }
  } else {
    for (const match of fragment.matchAll(
      /(?:^|[\s(])([A-Z]{3})(?=$|[\s),.:;])/gu,
    )) {
      const code = validIsoCurrency(match[1]);
      if (code) {
        return code;
      }
    }
  }
  for (const [symbol, code] of Object.entries(CURRENCY_SYMBOLS)) {
    if (fragment.includes(symbol)) {
      return code;
    }
  }
  return undefined;
}

function inferDocumentDecimal(lines: readonly string[]): "," | "." | undefined {
  let commaVotes = 0;
  let dotVotes = 0;
  for (const rawLine of lines) {
    const line = rawLine.replaceAll(DATE_TOKEN_PATTERN, " ");
    for (const match of line.matchAll(
      /(?:^|[\s\t(+-])(?:\d{1,3}(?:[., \u00A0\u202F]\d{3})+|\d+)([.,])(\d{1,4})(?=$|[\s\t)A-Za-z€£₹+-])/gu,
    )) {
      const full = match[0];
      const sep = match[1];
      const frac = match[2];
      if (!sep || !frac) {
        continue;
      }
      if (full.includes(".") && full.includes(",")) {
        if (sep === ",") {
          commaVotes += 3;
        } else {
          dotVotes += 3;
        }
      } else if (frac.length !== 3) {
        if (sep === ",") {
          commaVotes++;
        } else {
          dotVotes++;
        }
      }
    }
  }
  if (commaVotes > dotVotes) {
    return ",";
  }
  if (dotVotes > commaVotes) {
    return ".";
  }
  return undefined;
}

function inferDateContext(lines: readonly string[]): DateContext {
  let hasSlash = false;
  let hasUnambiguousDmy = false;
  let hasConflictingMdy = false;
  for (const line of lines) {
    for (const match of line.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/gu)) {
      hasSlash = true;
      const first = Number(match[1]);
      const second = Number(match[2]);
      if (first > 12 && second <= 12) {
        hasUnambiguousDmy = true;
      } else if (second > 12) {
        hasConflictingMdy = true;
      }
    }
  }
  return {
    allowSlashDmy: hasSlash && hasUnambiguousDmy && !hasConflictingMdy,
  };
}

function parseStrictDate(
  token: string,
  context: DateContext,
): string | undefined {
  const trimmed = token.trim();
  if (/^\d{4}-\d{2}-\d{2}$/u.test(trimmed)) {
    return !trimmed.startsWith("0000-") &&
      isoDateSchema.safeParse(trimmed).success
      ? trimmed
      : undefined;
  }
  const dotMatch = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/u.exec(trimmed);
  if (dotMatch) {
    const day = dotMatch[1]?.padStart(2, "0");
    const month = dotMatch[2]?.padStart(2, "0");
    const year = dotMatch[3];
    const iso = `${year}-${month}-${day}`;
    return !iso.startsWith("0000-") && isoDateSchema.safeParse(iso).success
      ? iso
      : undefined;
  }
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/u.exec(trimmed);
  if (slashMatch && context.allowSlashDmy) {
    const day = slashMatch[1]?.padStart(2, "0");
    const month = slashMatch[2]?.padStart(2, "0");
    const year = slashMatch[3];
    const iso = `${year}-${month}-${day}`;
    return !iso.startsWith("0000-") && isoDateSchema.safeParse(iso).success
      ? iso
      : undefined;
  }
  return undefined;
}

function parseStrictMoney(
  rawToken: string,
  defaultDecimal: "," | "." | undefined,
  allowZero: boolean,
): ParsedMoney | undefined {
  let text = rawToken.trim().replaceAll("\u2212", "-");
  if (!text) {
    return undefined;
  }

  let currency: string | undefined;
  // Leading currency code or symbol
  const leadCode = /^([A-Z]{3})\s+(.+)$/u.exec(text);
  if (leadCode?.[1] && leadCode[2]) {
    const parsedCode = validIsoCurrency(leadCode[1]);
    if (parsedCode) {
      currency = parsedCode;
      text = leadCode[2].trim();
    }
  }
  // Trailing currency code
  const trailCode = /^(.+?)\s+([A-Z]{3})$/u.exec(text);
  if (trailCode?.[1] && trailCode[2]) {
    const parsedCode = validIsoCurrency(trailCode[2]);
    if (parsedCode && !currency) {
      currency = parsedCode;
      text = trailCode[1].trim();
    }
  }
  // Currency symbols
  for (const [symbol, code] of Object.entries(CURRENCY_SYMBOLS)) {
    if (text.startsWith(symbol)) {
      currency ??= code;
      text = text.slice(symbol.length).trim();
    } else if (text.endsWith(symbol)) {
      currency ??= code;
      text = text.slice(0, -symbol.length).trim();
    }
  }

  let sign: "+" | "-" | undefined;
  // Leading sign
  if (text.startsWith("+") || text.startsWith("-")) {
    sign = text.startsWith("-") ? "-" : "+";
    text = text.slice(1).trim();
  }
  // Trailing sign or CR/DR/H/S indicator
  const trailIndicator = /^(.+?)\s*(CR|DR|[+-]|[HS])$/iu.exec(text);
  if (trailIndicator?.[1] && trailIndicator[2]) {
    const marker = trailIndicator[2].toUpperCase();
    const trailSign: "+" | "-" =
      marker === "-" || marker === "DR" || marker === "S" ? "-" : "+";
    if (sign && sign !== trailSign) {
      return undefined;
    }
    sign = trailSign;
    text = trailIndicator[1].trim();
  }

  // Strip currency code again if it was placed between number and CR/DR
  const innerCode = /^(.+?)\s+([A-Z]{3})$/u.exec(text);
  if (innerCode?.[1] && innerCode[2] && !currency) {
    const parsedCode = validIsoCurrency(innerCode[2]);
    if (parsedCode) {
      currency = parsedCode;
      text = innerCode[1].trim();
    }
  }

  if (!text || /[+-]/u.test(text)) {
    return undefined;
  }

  const hasDot = text.includes(".");
  const hasComma = text.includes(",");
  let decimal: "," | ".";
  if (hasDot && hasComma) {
    decimal = text.lastIndexOf(",") > text.lastIndexOf(".") ? "," : ".";
  } else if (hasComma) {
    const afterComma = text.slice(text.lastIndexOf(",") + 1);
    const commaCount = text.split(",").length - 1;
    if (commaCount > 1) {
      decimal = ".";
    } else if (afterComma.length === 3) {
      if (!defaultDecimal) {
        return undefined;
      }
      decimal = defaultDecimal;
    } else {
      decimal = ",";
    }
  } else if (hasDot) {
    const afterDot = text.slice(text.lastIndexOf(".") + 1);
    const dotCount = text.split(".").length - 1;
    if (dotCount > 1) {
      decimal = ",";
    } else if (afterDot.length === 3) {
      if (!defaultDecimal) {
        return undefined;
      }
      decimal = defaultDecimal;
    } else {
      decimal = ".";
    }
  } else {
    decimal = defaultDecimal ?? ".";
  }

  const signedInput = `${sign === "-" ? "-" : ""}${text}`;
  const amount = statementAmount(signedInput, decimal, allowZero);
  if (!amount) {
    return undefined;
  }
  return {
    amount,
    currency,
    hasExplicitSign: sign !== undefined,
  };
}

const NUMBER_CORE =
  "(?:\\d{1,3}(?:,\\d{3})+(?!\\d)(?:\\.\\d{1,4})?|\\d{1,3}(?:\\.\\d{3})+(?!\\d)(?:,\\d{1,4})?|\\d{1,3}(?:[ \\u00A0\\u202F]\\d{3})+(?!\\d)(?:[.,]\\d{1,4})?|\\d+(?:[.,]\\d{1,4})?)";

const MONEY_TOKEN_EXTRACT = new RegExp(
  `(?:[A-Z]{3}\\s+)?[€£₹]?\\s*[+-\\u2212]?\\s*${NUMBER_CORE}(?:\\s*(?:[A-Z]{3}|[€£₹]|CR|DR|[+-]))?`,
  "gu",
);

const TRAILING_MONEY_LINE = new RegExp(
  `^(.*?)\\s+((?:[A-Z]{3}\\s+)?[€£₹]?\\s*[+-\\u2212]?${NUMBER_CORE}(?:\\s*(?:[A-Z]{3}|[€£₹]|CR|DR|[+-]))?)$`,
  "u",
);

function extractMoneyFromBalanceLine(
  line: string,
  defaultDecimal: "," | "." | undefined,
  dateContext: DateContext,
): ParsedBalanceLine | undefined {
  let date: string | undefined;
  let scrubbed = line;
  for (const match of line.matchAll(DATE_TOKEN_PATTERN)) {
    const parsedDate = parseStrictDate(match[0], dateContext);
    if (parsedDate) {
      date ??= parsedDate;
      scrubbed = scrubbed.replace(match[0], " ");
    }
  }
  const colonSplit = scrubbed.split(/[:\t]/u);
  const tail = colonSplit.length > 1 ? colonSplit.slice(1).join(" ") : scrubbed;

  const candidates: ParsedMoney[] = [];
  for (const match of tail.matchAll(MONEY_TOKEN_EXTRACT)) {
    const token = match[0].trim();
    if (!/\d/u.test(token)) {
      continue;
    }
    const parsed = parseStrictMoney(token, defaultDecimal, true);
    if (parsed) {
      candidates.push(parsed);
    }
  }
  if (candidates.length === 0) {
    return undefined;
  }
  const chosen = candidates.at(-1);
  if (!chosen) {
    return undefined;
  }
  return {
    amount: chosen.amount,
    currency: chosen.currency ?? extractCurrencyFromFragment(tail),
    date,
  };
}

function splitCells(line: string): string[] {
  if (line.includes("\t")) {
    return line.split("\t").map((cell) => cell.trim());
  }
  return line.split(/\s{2,}/u).map((cell) => cell.trim());
}

function detectTableHeader(line: string): TableLayout | undefined {
  if (!TABLE_DATE_HEADER.test(line) || !TABLE_AMOUNT_HEADER.test(line)) {
    return undefined;
  }
  const cells = splitCells(line);
  let hasDebit = false;
  let hasCredit = false;
  let hasBalance = false;
  for (const cell of cells) {
    if (TABLE_DEBIT_HEADER.test(cell)) {
      hasDebit = true;
    } else if (TABLE_CREDIT_HEADER.test(cell)) {
      hasCredit = true;
    } else if (TABLE_BALANCE_HEADER.test(cell)) {
      hasBalance = true;
    }
  }
  return {
    hasRunningBalance: hasBalance || TABLE_BALANCE_HEADER.test(line),
    hasDebitCredit: hasDebit && hasCredit,
  };
}

function verifyPageMarkers(
  pages: readonly PdfStatementPage[],
): { valid: true; declaredPageCount?: number } | { valid: false } {
  const seen = new Map<number, number>();
  let declaredTotal: number | undefined;

  for (const [index, page] of pages.entries()) {
    const expectedNum = index + 1;
    const lines = page.text.split(/\r?\n/u);
    for (const rawLine of lines) {
      const match = PAGE_MARKER_PATTERN.exec(rawLine.trim());
      if (!match?.[1] || !match[2]) {
        continue;
      }
      const current = Number(match[1]);
      const total = Number(match[2]);
      if (
        !Number.isInteger(current) ||
        !Number.isInteger(total) ||
        current < 1 ||
        total < 1 ||
        current > total
      ) {
        return { valid: false };
      }
      if (declaredTotal !== undefined && declaredTotal !== total) {
        return { valid: false };
      }
      declaredTotal = total;
      if (current !== expectedNum || seen.has(current)) {
        return { valid: false };
      }
      seen.set(current, expectedNum);
      break;
    }
  }

  if (declaredTotal !== undefined) {
    if (declaredTotal !== pages.length) {
      return { valid: false };
    }
    for (const [pageNumber] of seen) {
      if (pageNumber < 1 || pageNumber > declaredTotal) {
        return { valid: false };
      }
    }
  }

  return { valid: true, declaredPageCount: declaredTotal };
}

function extractTrailingAmountCells(
  rest: string,
  defaultDecimal: "," | "." | undefined,
  layout: TableLayout | undefined,
):
  | {
      money: ParsedMoney;
      middleText: string;
    }
  | undefined {
  const cells = splitCells(rest);
  if (cells.length >= 2) {
    // Handle explicit Debit / Credit columns when tab/column-separated
    if (layout?.hasDebitCredit) {
      const lastCell = cells.at(-1) ?? "";
      const maybeBalance = layout.hasRunningBalance
        ? parseStrictMoney(lastCell, defaultDecimal, true)
        : undefined;
      const workingCells = maybeBalance ? cells.slice(0, -1) : cells;
      const debitRaw = workingCells.at(-2) ?? "";
      const creditRaw = workingCells.at(-1) ?? "";
      const debit = debitRaw
        ? parseStrictMoney(debitRaw, defaultDecimal, false)
        : undefined;
      const credit = creditRaw
        ? parseStrictMoney(creditRaw, defaultDecimal, false)
        : undefined;
      if (debit && !credit) {
        const negative = debit.amount.startsWith("-")
          ? debit.amount
          : `-${debit.amount}`;
        return {
          money: {
            amount: negative,
            currency: debit.currency ?? maybeBalance?.currency,
            hasExplicitSign: true,
          },
          middleText: workingCells.slice(0, -2).join("  ").trim(),
        };
      }
      if (credit && !debit) {
        const positive = credit.amount.startsWith("-")
          ? credit.amount.slice(1)
          : credit.amount;
        return {
          money: {
            amount: positive,
            currency: credit.currency ?? maybeBalance?.currency,
            hasExplicitSign: true,
          },
          middleText: workingCells.slice(0, -2).join("  ").trim(),
        };
      }
    }

    // Standard layout: [middle..., amount] or [middle..., amount, runningBalance]
    const lastCell = cells.at(-1) ?? "";
    const prevCell = cells.at(-2) ?? "";
    const lastMoney = parseStrictMoney(lastCell, defaultDecimal, true);
    const prevMoney = parseStrictMoney(prevCell, defaultDecimal, false);

    if (layout?.hasRunningBalance && lastMoney && prevMoney) {
      return {
        money: {
          ...prevMoney,
          currency: prevMoney.currency ?? lastMoney.currency,
        },
        middleText: cells.slice(0, -2).join("  ").trim(),
      };
    }

    if (lastMoney && lastMoney.amount !== "0.0000") {
      if (
        prevMoney &&
        prevMoney.hasExplicitSign &&
        !lastMoney.hasExplicitSign
      ) {
        return {
          money: {
            ...prevMoney,
            currency: prevMoney.currency ?? lastMoney.currency,
          },
          middleText: cells.slice(0, -2).join("  ").trim(),
        };
      }
      return {
        money: lastMoney,
        middleText: cells.slice(0, -1).join("  ").trim(),
      };
    }
  }

  // Fallback for single-space separated lines: match trailing amount (and optional running balance)
  const trailingSingle = TRAILING_MONEY_LINE.exec(rest);
  if (trailingSingle?.[1] && trailingSingle[2]) {
    const lastMoney = parseStrictMoney(trailingSingle[2], defaultDecimal, true);
    if (lastMoney) {
      if (layout?.hasRunningBalance) {
        const beforeBalance = trailingSingle[1].trim();
        const secondTrailing = TRAILING_MONEY_LINE.exec(beforeBalance);
        if (secondTrailing?.[1] && secondTrailing[2]) {
          const txMoney = parseStrictMoney(
            secondTrailing[2],
            defaultDecimal,
            false,
          );
          if (txMoney) {
            return {
              money: {
                ...txMoney,
                currency: txMoney.currency ?? lastMoney.currency,
              },
              middleText: secondTrailing[1].trim(),
            };
          }
        }
      }
      if (lastMoney.amount !== "0.0000") {
        return {
          money: lastMoney,
          middleText: trailingSingle[1].trim(),
        };
      }
    }
  }
  return undefined;
}

function parseMiddleDetails(middleText: string): {
  description?: string;
  counterparty?: string;
  counterpartyIban?: string;
  transactionId?: string;
} {
  let working = middleText.trim();
  let counterpartyIban: string | undefined;
  let transactionId: string | undefined;

  const ibanMatch = IBAN_PATTERN.exec(working);
  if (ibanMatch?.[1]) {
    const normalized = normalizeIban(ibanMatch[1]);
    if (normalized) {
      counterpartyIban = normalized;
      working = working
        .replace(
          new RegExp(
            `(?:IBAN\\s*[:#]?\\s*)?${ibanMatch[1].replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")}`,
            "iu",
          ),
          " ",
        )
        .trim();
    }
  }

  const refMatch = REFERENCE_LABEL_PATTERN.exec(working);
  if (refMatch?.[1]) {
    transactionId = refMatch[1].trim();
    working = working.replace(refMatch[0], " ").trim();
  }

  const parts = splitCells(working).filter(Boolean);
  if (parts.length >= 2) {
    // Check if the last part is a standalone bank reference token (e.g. REF-2026-001)
    const lastPart = parts.at(-1);
    if (
      !transactionId &&
      lastPart &&
      /^(?:REF|TX|TRX|BANK|PAY|INV|SEPA|DOC)[A-Z0-9._:/-]{2,64}$/iu.test(
        lastPart,
      )
    ) {
      transactionId = lastPart;
      parts.pop();
    }
  }

  if (parts.length >= 2) {
    const counterparty = parts[0]?.replaceAll(/\s+/gu, " ").trim();
    const description = parts
      .slice(1)
      .join(" ")
      .replaceAll(/\s+/gu, " ")
      .trim();
    return {
      counterparty: counterparty || undefined,
      description: description || undefined,
      counterpartyIban,
      transactionId,
    };
  }

  const description = working.replaceAll(/\s+/gu, " ").trim();
  return {
    description: description || undefined,
    counterpartyIban,
    transactionId,
  };
}

function looksLikeDatelessTransactionLine(
  line: string,
  defaultDecimal: "," | "." | undefined,
): boolean {
  const cells = splitCells(line);
  if (cells.length < 2) {
    return false;
  }
  const lastCell = cells.at(-1) ?? "";
  const parsed = parseStrictMoney(lastCell, defaultDecimal, false);
  return Boolean(parsed && parsed.hasExplicitSign);
}

export function decodePdfBase64(
  base64: string,
):
  | { success: true; bytes: Uint8Array }
  | { success: false; error: "pdfSize" | "pdfFormat" } {
  const stripped = base64
    .trim()
    .replace(/^data:application\/pdf;base64,/iu, "")
    .replaceAll(/\s+/gu, "");
  if (
    !stripped ||
    stripped.length > BANK_STATEMENT_PDF_BASE64_LIMIT ||
    stripped.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/u.test(stripped)
  ) {
    return { success: false, error: "pdfFormat" };
  }
  const buffer = Buffer.from(stripped, "base64");
  const bytes = new Uint8Array(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  if (bytes.byteLength > BANK_STATEMENT_PDF_LIMIT) {
    return { success: false, error: "pdfSize" };
  }
  if (!hasPdfHeader(bytes)) {
    return { success: false, error: "pdfFormat" };
  }
  return { success: true, bytes };
}

export function parsePdfStatementPages(
  pages: readonly PdfStatementPage[],
  accountCurrency?: string,
): StatementRows {
  if (pages.length === 0) {
    return { success: false, error: "pdfScanned" };
  }
  if (pages.length > BANK_STATEMENT_PDF_MAX_PAGES) {
    return { success: false, error: "pdfSize" };
  }

  const allText = pages.map((page) => page.text).join("\n");
  if (!/[\p{L}\p{N}]/u.test(allText)) {
    return { success: false, error: "pdfScanned" };
  }

  const pageCheck = verifyPageMarkers(pages);
  if (!pageCheck.valid) {
    return { success: false, error: "pdfIncompletePages" };
  }

  const pageLines = pages.map((page) =>
    page.text
      .replace(/^\uFEFF/u, "")
      .split(/\r?\n/u)
      .map((line) => line.trimEnd()),
  );
  const nonEmptyLines = pageLines
    .flat()
    .map((line) => line.trim())
    .filter(Boolean);
  const defaultDecimal = inferDocumentDecimal(nonEmptyLines);
  const dateContext = inferDateContext(nonEmptyLines);

  let accountIban: string | undefined;
  let accountNumber: string | undefined;
  let declaredCurrency: string | undefined;
  let periodStart: string | undefined;
  let periodEnd: string | undefined;
  let opening: ParsedBalanceLine | undefined;
  let closing: ParsedBalanceLine | undefined;
  let tableLayout: TableLayout | undefined;
  let inTable = false;

  const rows: StatementSourceRow[] = [];
  const rowCurrencies: Array<string | undefined> = [];
  let activeRow: StatementSourceRow | undefined;
  let lineNumber = 0;

  for (const currentPageLines of pageLines) {
    activeRow = undefined;
    for (const rawLine of currentPageLines) {
      lineNumber++;
      const line = rawLine.trim();
      if (!line) {
        continue;
      }

      // Skip page footer/header markers
      if (PAGE_MARKER_PATTERN.test(line)) {
        activeRow = undefined;
        continue;
      }

      // Opening balance line
      if (OPENING_BALANCE_LABEL.test(line)) {
        activeRow = undefined;
        const parsed = extractMoneyFromBalanceLine(
          line,
          defaultDecimal,
          dateContext,
        );
        if (!parsed) {
          return { success: false, error: "balanceDetails", row: lineNumber };
        }
        if (
          opening &&
          (opening.amount !== parsed.amount ||
            (opening.currency &&
              parsed.currency &&
              opening.currency !== parsed.currency))
        ) {
          return { success: false, error: "balanceDetails", row: lineNumber };
        }
        opening = parsed;
        continue;
      }

      // Closing balance line
      if (CLOSING_BALANCE_LABEL.test(line)) {
        activeRow = undefined;
        inTable = false;
        const parsed = extractMoneyFromBalanceLine(
          line,
          defaultDecimal,
          dateContext,
        );
        if (!parsed) {
          return { success: false, error: "balanceDetails", row: lineNumber };
        }
        if (
          closing &&
          (closing.amount !== parsed.amount ||
            (closing.currency &&
              parsed.currency &&
              closing.currency !== parsed.currency))
        ) {
          return { success: false, error: "balanceDetails", row: lineNumber };
        }
        closing = parsed;
        continue;
      }

      // Summary / subtotal lines
      if (SUMMARY_SKIP_LABEL.test(line)) {
        activeRow = undefined;
        continue;
      }

      // Table header line (may repeat on every page)
      const header = detectTableHeader(line);
      if (header) {
        tableLayout = header;
        inTable = true;
        activeRow = undefined;
        const headerCurrency = extractCurrencyFromFragment(line, true);
        if (headerCurrency && !declaredCurrency) {
          declaredCurrency = headerCurrency;
        }
        continue;
      }

      // Statement period header
      if (PERIOD_LABEL.test(line)) {
        activeRow = undefined;
        const matches = [...line.matchAll(DATE_TOKEN_PATTERN)];
        if (matches.length >= 2) {
          const start = parseStrictDate(matches[0]?.[0] ?? "", dateContext);
          const end = parseStrictDate(matches[1]?.[0] ?? "", dateContext);
          if (!start || !end || start > end) {
            return { success: false, error: "balanceDetails", row: lineNumber };
          }
          if (
            (periodStart && periodStart !== start) ||
            (periodEnd && periodEnd !== end)
          ) {
            return { success: false, error: "balanceDetails", row: lineNumber };
          }
          periodStart = start;
          periodEnd = end;
          continue;
        }
        return { success: false, error: "balanceDetails", row: lineNumber };
      }

      // Explicit currency metadata line
      const currencyMatch = CURRENCY_LABEL.exec(line);
      if (currencyMatch?.[1]) {
        activeRow = undefined;
        const code = extractCurrencyFromFragment(currencyMatch[1]);
        if (!code) {
          return { success: false, error: "balanceDetails", row: lineNumber };
        }
        if (declaredCurrency && declaredCurrency !== code) {
          return { success: false, error: "balanceDetails", row: lineNumber };
        }
        declaredCurrency = code;
        continue;
      }

      // Transaction row starting with a date token
      const leadingDate = LEADING_DATE_PATTERN.exec(line);
      if (leadingDate?.[1]) {
        const bookedDate = parseStrictDate(leadingDate[1], dateContext);
        if (!bookedDate) {
          return { success: false, error: "row", row: lineNumber };
        }
        inTable = true;
        let rest = line.slice(leadingDate[0].length).trim();

        // Optional value date as second token
        let valueDate: string | undefined;
        const secondDate = LEADING_DATE_PATTERN.exec(rest);
        if (secondDate?.[1]) {
          const parsedValueDate = parseStrictDate(secondDate[1], dateContext);
          if (!parsedValueDate) {
            return { success: false, error: "row", row: lineNumber };
          }
          valueDate = parsedValueDate;
          rest = rest.slice(secondDate[0].length).trim();
        } else if (DATE_LIKE_START_PATTERN.test(rest)) {
          return { success: false, error: "row", row: lineNumber };
        }

        const extracted = extractTrailingAmountCells(
          rest,
          defaultDecimal,
          tableLayout,
        );
        if (!extracted) {
          return { success: false, error: "row", row: lineNumber };
        }

        const details = parseMiddleDetails(extracted.middleText);
        const row: StatementSourceRow = {
          transactionId: details.transactionId,
          bookedDate,
          valueDate,
          amount: extracted.money.amount,
          currency: extracted.money.currency ?? "",
          description: details.description,
          counterparty: details.counterparty,
          counterpartyIban: details.counterpartyIban,
        };
        rows.push(row);
        rowCurrencies.push(extracted.money.currency);
        activeRow = row;
        if (rows.length > BANK_STATEMENT_ROW_LIMIT) {
          return { success: false, error: "size" };
        }
        continue;
      }

      // Malformed date-like start inside or after table
      if (DATE_LIKE_START_PATTERN.test(line)) {
        return { success: false, error: "row", row: lineNumber };
      }

      // Statement-level header metadata (outside active transaction continuation)
      if (!activeRow) {
        if (/\bIBAN\b/iu.test(line)) {
          const ibanMatch = IBAN_PATTERN.exec(line);
          if (ibanMatch?.[1]) {
            const normalized = normalizeIban(ibanMatch[1]);
            if (normalized) {
              if (accountIban && accountIban !== normalized) {
                return { success: false, error: "header", row: lineNumber };
              }
              accountIban = normalized;
            }
          }
          const maybeCurrency = extractCurrencyFromFragment(
            line.replace(IBAN_PATTERN, " "),
          );
          if (maybeCurrency && !declaredCurrency) {
            declaredCurrency = maybeCurrency;
          }
          continue;
        }
        const acctMatch = ACCOUNT_NUMBER_LABEL.exec(line);
        if (acctMatch?.[1]) {
          const value = acctMatch[1].trim();
          const maybeIban = IBAN_PATTERN.exec(value);
          if (maybeIban?.[1]) {
            const normalized = normalizeIban(maybeIban[1]);
            if (normalized) {
              if (accountIban && accountIban !== normalized) {
                return { success: false, error: "header", row: lineNumber };
              }
              accountIban = normalized;
            }
          } else if (value) {
            accountNumber ??= value.slice(0, 64);
          }
          continue;
        }
      }

      if (!inTable) {
        continue;
      }

      // Inside transaction table: detect dateless transaction line with explicit signed amount
      if (looksLikeDatelessTransactionLine(line, defaultDecimal)) {
        return { success: false, error: "row", row: lineNumber };
      }

      // Continuation line attached to previous transaction row
      if (activeRow) {
        let continuation = line;
        const ibanMatch = IBAN_PATTERN.exec(continuation);
        if (ibanMatch?.[1] && !activeRow.counterpartyIban) {
          const normalized = normalizeIban(ibanMatch[1]);
          if (normalized) {
            activeRow.counterpartyIban = normalized;
            continuation = continuation
              .replace(
                new RegExp(
                  `(?:IBAN\\s*[:#]?\\s*)?${ibanMatch[1].replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")}`,
                  "iu",
                ),
                " ",
              )
              .trim();
          }
        }
        const refMatch = REFERENCE_LABEL_PATTERN.exec(continuation);
        if (refMatch?.[1] && !activeRow.transactionId) {
          activeRow.transactionId = refMatch[1].trim();
          continuation = continuation.replace(refMatch[0], " ").trim();
        }
        const clean = continuation.replaceAll(/\s+/gu, " ").trim();
        if (clean) {
          const combined = activeRow.description
            ? `${activeRow.description} ${clean}`
            : clean;
          activeRow.description = combined.slice(0, 2_000);
        }
      }
    }
  }

  // Must have both opening and closing balances
  if (!opening || !closing) {
    return { success: false, error: "pdfUnsupportedLayout" };
  }

  // Resolve and verify a single consistent currency
  const explicitCurrencies = new Set<string>();
  if (declaredCurrency) {
    explicitCurrencies.add(declaredCurrency);
  }
  if (opening.currency) {
    explicitCurrencies.add(opening.currency);
  }
  if (closing.currency) {
    explicitCurrencies.add(closing.currency);
  }
  for (const rowCurrency of rowCurrencies) {
    if (rowCurrency) {
      explicitCurrencies.add(rowCurrency);
    }
  }
  if (explicitCurrencies.size > 1) {
    return { success: false, error: "balanceDetails" };
  }
  const currency =
    [...explicitCurrencies][0] ?? statementCurrency(accountCurrency);
  if (!currency) {
    return { success: false, error: "balanceDetails" };
  }

  for (const row of rows) {
    if (!row.currency) {
      row.currency = currency;
    }
  }

  // Resolve statement period start & end dates
  const rowDates = rows.map((row) => row.bookedDate).toSorted();
  const startDate = periodStart ?? opening.date ?? rowDates[0];
  const endDate = periodEnd ?? closing.date ?? rowDates.at(-1);
  if (!startDate || !endDate || startDate > endDate) {
    return { success: false, error: "balanceDetails" };
  }

  const statement: StatementBalances = {
    startDate,
    endDate,
    openingBalance: opening.amount,
    closingBalance: closing.amount,
    currency,
  };

  // Authoritative 4-decimal BigInt balance & date-range verification
  const balanceError = statementBalanceCheck(statement, rows);
  if (balanceError) {
    return { success: false, error: balanceError };
  }

  const pdfMetadata: PdfStatementMetadata = {
    pageCount: pages.length,
    declaredPageCount: pageCheck.declaredPageCount,
    accountIban,
    accountNumber,
    currency,
    periodStart: startDate,
    periodEnd: endDate,
    openingBalance: statement.openingBalance,
    closingBalance: statement.closingBalance,
    rowCount: rows.length,
    layout: "iso-table",
  };

  return {
    success: true,
    rows,
    statements: [statement],
    pdfMetadata,
  };
}

export async function parsePdfStatement(
  bytes: Uint8Array,
  accountCurrency?: string,
): Promise<StatementRows> {
  if (bytes.byteLength > BANK_STATEMENT_PDF_LIMIT) {
    return { success: false, error: "pdfSize" };
  }
  if (!hasPdfHeader(bytes)) {
    return { success: false, error: "pdfFormat" };
  }

  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: bytes });
  try {
    const result = await parser.getText({
      pageJoiner: "",
      lineEnforce: true,
      cellSeparator: "\t",
    });
    if (result.total > BANK_STATEMENT_PDF_MAX_PAGES) {
      return { success: false, error: "pdfSize" };
    }
    if (result.total === 0 || result.pages.length === 0) {
      return { success: false, error: "pdfScanned" };
    }
    return parsePdfStatementPages(result.pages, accountCurrency);
  } catch {
    return { success: false, error: "pdfFormat" };
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

export async function parsePdfStatementBase64(
  base64: string,
  accountCurrency?: string,
): Promise<StatementRows> {
  const decoded = decodePdfBase64(base64);
  if (!decoded.success) {
    return decoded;
  }
  return parsePdfStatement(decoded.bytes, accountCurrency);
}
