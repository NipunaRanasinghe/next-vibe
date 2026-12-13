/**
 * Pure CSV / JSON / manual payroll parser, accounting balance verifier and GL
 * journal preview builder.
 *
 * Client-safe: no server-only, database or Node-only imports, so server
 * repositories and browser widgets share one exact integer-cents engine.
 *
 * Accounting identity enforced on every line AND on the batch totals:
 *   gross === netPayable + incomeTax + employeeSocial + employeeHealth
 *             + otherDeductions
 *   Debits  (gross + employerSocial + employerHealth)
 *   Credits (netPayable + incomeTax + (employeeSocial + employerSocial)
 *             + (employeeHealth + employerHealth) + otherDeductions)
 */

import { z } from "zod";

import {
  ISO_DATE_REGEX,
  PAYROLL_DISCLAIMER_TEXT,
  type PayrollGlLineSide,
  type PayrollImportFormat,
  type PayrollLegKey,
} from "./enum";

export const EXPECTED_CSV_HEADERS = [
  "employeeRef",
  "costCentreCode",
  "gross",
  "employerSocial",
  "employerHealth",
  "employeeSocial",
  "employeeHealth",
  "incomeTax",
  "otherDeductions",
  "netPayable",
] as const;

export const MAX_PAYROLL_LINES = 5000;
/** Per line and per field cap, keeps every batch total inside int4. */
export const MAX_CENTS_SAFE = 2_000_000_000;
/** Upper bound for the manual summary JSON text (about 5,000 lines). */
export const MAX_MANUAL_LINES_TEXT = 2_000_000;
/** Postgres integer upper bound used by the batch total columns. */
export const MAX_TOTAL_CENTS = 2_147_483_647;
export const MAX_EMPLOYEE_REF_LENGTH = 120;

export interface ParsedPayrollLine {
  employeeRef: string;
  costCentreCode: string | null;
  grossCents: number;
  employerSocialCents: number;
  employerHealthCents: number;
  employeeSocialCents: number;
  employeeHealthCents: number;
  incomeTaxCents: number;
  otherDeductionsCents: number;
  netPayableCents: number;
  lineDiscrepancyCents: number;
}

export interface PayrollBatchTotals {
  employeeCount: number;
  totalGrossCents: number;
  totalEmployerSocialCents: number;
  totalEmployerHealthCents: number;
  totalEmployeeSocialCents: number;
  totalEmployeeHealthCents: number;
  totalIncomeTaxCents: number;
  totalOtherDeductionsCents: number;
  totalNetPayableCents: number;
  totalEmployerCostCents: number;
  totalDebitsCents: number;
  totalCreditsCents: number;
  isBalanced: boolean;
  /**
   * Signed batch debit minus credit when the batch itself is off, otherwise
   * the sum of absolute per-line discrepancies (0 only when everything ties).
   */
  discrepancyCents: number;
  unbalancedLineCount: number;
}

export interface ParsedPayrollResult {
  lines: ParsedPayrollLine[];
  totals: PayrollBatchTotals;
}

export type ParsePayrollFailureCode =
  | "EMPTY_PAYLOAD"
  | "INVALID_HEADER"
  | "INVALID_JSON"
  | "INVALID_ROW_COLUMN_COUNT"
  | "INVALID_EMPLOYEE_REF"
  | "INVALID_AMOUNT"
  | "NO_LINES"
  | "TOO_MANY_LINES"
  | "TOTAL_TOO_LARGE";

export type ParsePayrollOutcome =
  | { ok: true; data: ParsedPayrollResult }
  | {
      ok: false;
      code: ParsePayrollFailureCode;
      lineNumber?: number;
    };

export interface ManualPayrollLineInput {
  employeeRef: string;
  costCentreCode?: string | null | undefined;
  grossCents: number;
  employerSocialCents: number;
  employerHealthCents: number;
  employeeSocialCents: number;
  employeeHealthCents: number;
  incomeTaxCents: number;
  otherDeductionsCents: number;
  netPayableCents: number;
}

export interface PayrollMappingAccounts {
  grossWageExpenseAccountId: string;
  employerSocialExpenseAccountId: string;
  employerHealthExpenseAccountId: string;
  netWagesPayableAccountId: string;
  incomeTaxPayableAccountId: string;
  socialFundPayableAccountId: string;
  healthFundPayableAccountId: string;
  otherDeductionsPayableAccountId: string | null;
}

export interface PayrollGlLeg {
  legKey: PayrollLegKey;
  side: PayrollGlLineSide;
  accountId: string;
  amountCents: number;
}

export interface PayrollGlPreview {
  isBalanced: boolean;
  discrepancyCents: number;
  totalDebitsCents: number;
  totalCreditsCents: number;
  /** Other deductions exist in the batch but no payable account is mapped. */
  missingOtherDeductionsAccount: boolean;
  legs: PayrollGlLeg[];
  disclaimer: string;
}

export function centsToMajor(cents: number): number {
  return Math.round(cents) / 100;
}

/** Plain decimal string of integer cents (no locale, no float drift). */
export function formatCentsDecimal(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${whole}.${frac}`;
}

/**
 * Parse a strict YYYY-MM-DD calendar date into UTC midnight, rejecting
 * impossible dates such as 2026-02-30.
 */
export function parseIsoCalendarDate(iso: string): Date | null {
  if (!ISO_DATE_REGEX.test(iso)) {
    return null;
  }
  const [yearStr, monthStr, dayStr] = iso.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 2000 ||
    year > 2100
  ) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Convert a non-negative decimal major-unit amount into exact integer cents.
 * Rejects negatives, NaN, Infinity and more than 2 fractional digits (numbers
 * that are not exactly representable in cents are rejected, never rounded).
 */
export function parseMajorToCents(raw: string | number): number | null {
  let str: string;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) {
      return null;
    }
    const scaled = raw * 100;
    if (Math.abs(scaled - Math.round(scaled)) > 1e-6) {
      return null;
    }
    str = raw.toFixed(2);
  } else {
    str = raw.trim();
  }
  if (str.length === 0) {
    return null;
  }
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(str);
  if (!match) {
    return null;
  }
  const whole = Number(match[1]);
  const frac = Number((match[2] ?? "").padEnd(2, "0"));
  const cents = whole * 100 + frac;
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_CENTS_SAFE) {
    return null;
  }
  return cents;
}

/**
 * Per-line identity discrepancy:
 *   gross - (net + incomeTax + employeeSocial + employeeHealth + other)
 * Equivalent to debits minus credits of the line's journal contribution,
 * because the employer contributions appear on both sides.
 */
export function computeLineDiscrepancyCents(line: {
  grossCents: number;
  employeeSocialCents: number;
  employeeHealthCents: number;
  incomeTaxCents: number;
  otherDeductionsCents: number;
  netPayableCents: number;
}): number {
  return (
    line.grossCents -
    (line.netPayableCents +
      line.incomeTaxCents +
      line.employeeSocialCents +
      line.employeeHealthCents +
      line.otherDeductionsCents)
  );
}

/** Aggregate lines into exact integer totals and verify balancing. */
export function summarizePayrollLines(
  lines: readonly ParsedPayrollLine[],
): PayrollBatchTotals {
  let totalGrossCents = 0;
  let totalEmployerSocialCents = 0;
  let totalEmployerHealthCents = 0;
  let totalEmployeeSocialCents = 0;
  let totalEmployeeHealthCents = 0;
  let totalIncomeTaxCents = 0;
  let totalOtherDeductionsCents = 0;
  let totalNetPayableCents = 0;
  let unbalancedLineCount = 0;
  let absLineDiscrepancySum = 0;

  for (const line of lines) {
    totalGrossCents += line.grossCents;
    totalEmployerSocialCents += line.employerSocialCents;
    totalEmployerHealthCents += line.employerHealthCents;
    totalEmployeeSocialCents += line.employeeSocialCents;
    totalEmployeeHealthCents += line.employeeHealthCents;
    totalIncomeTaxCents += line.incomeTaxCents;
    totalOtherDeductionsCents += line.otherDeductionsCents;
    totalNetPayableCents += line.netPayableCents;
    if (line.lineDiscrepancyCents !== 0) {
      unbalancedLineCount += 1;
      absLineDiscrepancySum += Math.abs(line.lineDiscrepancyCents);
    }
  }

  const totalEmployerCostCents =
    totalGrossCents + totalEmployerSocialCents + totalEmployerHealthCents;
  const totalDebitsCents = totalEmployerCostCents;
  const totalCreditsCents =
    totalNetPayableCents +
    totalIncomeTaxCents +
    (totalEmployeeSocialCents + totalEmployerSocialCents) +
    (totalEmployeeHealthCents + totalEmployerHealthCents) +
    totalOtherDeductionsCents;

  const netBatchDiscrepancy = totalDebitsCents - totalCreditsCents;
  const discrepancyCents =
    netBatchDiscrepancy !== 0 ? netBatchDiscrepancy : absLineDiscrepancySum;

  return {
    employeeCount: lines.length,
    totalGrossCents,
    totalEmployerSocialCents,
    totalEmployerHealthCents,
    totalEmployeeSocialCents,
    totalEmployeeHealthCents,
    totalIncomeTaxCents,
    totalOtherDeductionsCents,
    totalNetPayableCents,
    totalEmployerCostCents,
    totalDebitsCents,
    totalCreditsCents,
    isBalanced:
      lines.length >= 1 &&
      totalDebitsCents > 0 &&
      netBatchDiscrepancy === 0 &&
      unbalancedLineCount === 0,
    discrepancyCents,
    unbalancedLineCount,
  };
}

function finalizeLines(lines: ParsedPayrollLine[]): ParsePayrollOutcome {
  const totals = summarizePayrollLines(lines);
  const columnTotals = [
    totals.totalGrossCents,
    totals.totalEmployerSocialCents,
    totals.totalEmployerHealthCents,
    totals.totalEmployeeSocialCents,
    totals.totalEmployeeHealthCents,
    totals.totalIncomeTaxCents,
    totals.totalOtherDeductionsCents,
    totals.totalNetPayableCents,
  ];
  if (columnTotals.some((total) => total > MAX_TOTAL_CENTS)) {
    return { ok: false, code: "TOTAL_TOO_LARGE" };
  }
  return { ok: true, data: { lines, totals } };
}

function splitCsvRow(line: string): string[] | null {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      if (current.length > 0) {
        return null;
      }
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }

  if (inQuotes) {
    return null;
  }
  fields.push(current.trim());
  return fields;
}

function buildLine(input: {
  employeeRef: string;
  costCentreCode: string | null;
  grossCents: number;
  employerSocialCents: number;
  employerHealthCents: number;
  employeeSocialCents: number;
  employeeHealthCents: number;
  incomeTaxCents: number;
  otherDeductionsCents: number;
  netPayableCents: number;
}): ParsedPayrollLine {
  return {
    ...input,
    lineDiscrepancyCents: computeLineDiscrepancyCents(input),
  };
}

/**
 * Parse the versioned standard CSV payroll file (CSV_STANDARD):
 * employeeRef,costCentreCode,gross,employerSocial,employerHealth,
 * employeeSocial,employeeHealth,incomeTax,otherDeductions,netPayable
 * Amounts are major-unit decimals with at most two fraction digits.
 */
export function parsePayrollCsv(rawCsv: string): ParsePayrollOutcome {
  const cleaned = rawCsv.replace(/^\uFEFF/, "").trim();
  if (cleaned.length === 0) {
    return { ok: false, code: "EMPTY_PAYLOAD" };
  }

  const rawRows = cleaned
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter((row) => row.length > 0);

  if (rawRows.length < 2) {
    return { ok: false, code: "NO_LINES" };
  }

  const headerCells = splitCsvRow(rawRows[0] ?? "");
  if (
    !headerCells ||
    headerCells.length !== EXPECTED_CSV_HEADERS.length ||
    EXPECTED_CSV_HEADERS.some((expected, idx) => headerCells[idx] !== expected)
  ) {
    return { ok: false, code: "INVALID_HEADER", lineNumber: 1 };
  }

  const dataRows = rawRows.slice(1);
  if (dataRows.length > MAX_PAYROLL_LINES) {
    return { ok: false, code: "TOO_MANY_LINES" };
  }

  const parsedLines: ParsedPayrollLine[] = [];

  for (let idx = 0; idx < dataRows.length; idx += 1) {
    const lineNumber = idx + 2;
    const cells = splitCsvRow(dataRows[idx] ?? "");
    if (!cells || cells.length !== EXPECTED_CSV_HEADERS.length) {
      return { ok: false, code: "INVALID_ROW_COLUMN_COUNT", lineNumber };
    }

    const employeeRef = (cells[0] ?? "").trim();
    if (
      employeeRef.length === 0 ||
      employeeRef.length > MAX_EMPLOYEE_REF_LENGTH
    ) {
      return { ok: false, code: "INVALID_EMPLOYEE_REF", lineNumber };
    }
    const costCentreCode = (cells[1] ?? "").trim() || null;

    const grossCents = parseMajorToCents(cells[2] ?? "");
    const employerSocialCents = parseMajorToCents(cells[3] ?? "");
    const employerHealthCents = parseMajorToCents(cells[4] ?? "");
    const employeeSocialCents = parseMajorToCents(cells[5] ?? "");
    const employeeHealthCents = parseMajorToCents(cells[6] ?? "");
    const incomeTaxCents = parseMajorToCents(cells[7] ?? "");
    const otherDeductionsCents = parseMajorToCents(cells[8] ?? "");
    const netPayableCents = parseMajorToCents(cells[9] ?? "");

    if (
      grossCents === null ||
      employerSocialCents === null ||
      employerHealthCents === null ||
      employeeSocialCents === null ||
      employeeHealthCents === null ||
      incomeTaxCents === null ||
      otherDeductionsCents === null ||
      netPayableCents === null
    ) {
      return { ok: false, code: "INVALID_AMOUNT", lineNumber };
    }

    parsedLines.push(
      buildLine({
        employeeRef,
        costCentreCode,
        grossCents,
        employerSocialCents,
        employerHealthCents,
        employeeSocialCents,
        employeeHealthCents,
        incomeTaxCents,
        otherDeductionsCents,
        netPayableCents,
      }),
    );
  }

  return finalizeLines(parsedLines);
}

const jsonAmountSchema = z.union([z.number(), z.string()]);
const jsonCentsSchema = z.number().int().nonnegative().max(MAX_CENTS_SAFE);

const jsonPayrollLineSchema = z.object({
  employeeRef: z.string().trim().min(1).max(MAX_EMPLOYEE_REF_LENGTH),
  costCentreCode: z.string().trim().max(80).nullable().optional(),
  gross: jsonAmountSchema.optional(),
  employerSocial: jsonAmountSchema.optional(),
  employerHealth: jsonAmountSchema.optional(),
  employeeSocial: jsonAmountSchema.optional(),
  employeeHealth: jsonAmountSchema.optional(),
  incomeTax: jsonAmountSchema.optional(),
  otherDeductions: jsonAmountSchema.optional(),
  netPayable: jsonAmountSchema.optional(),
  grossCents: jsonCentsSchema.optional(),
  employerSocialCents: jsonCentsSchema.optional(),
  employerHealthCents: jsonCentsSchema.optional(),
  employeeSocialCents: jsonCentsSchema.optional(),
  employeeHealthCents: jsonCentsSchema.optional(),
  incomeTaxCents: jsonCentsSchema.optional(),
  otherDeductionsCents: jsonCentsSchema.optional(),
  netPayableCents: jsonCentsSchema.optional(),
});

const jsonPayrollPayloadSchema = z.union([
  z.array(jsonPayrollLineSchema),
  z.object({
    version: z
      .union([z.literal("1"), z.literal(1), z.literal("v1")])
      .optional(),
    lines: z.array(jsonPayrollLineSchema),
  }),
]);

function resolveJsonCents(
  centsField: number | undefined,
  majorField: string | number | undefined,
): number | null {
  if (centsField !== undefined) {
    return centsField;
  }
  if (majorField !== undefined) {
    return parseMajorToCents(majorField);
  }
  return null;
}

/**
 * Parse a JSON_V1 payload: `{ "version": "1", "lines": [...] }` or a bare
 * array. Each line takes either major-unit fields (`gross`, `netPayable`, ...)
 * or integer `*Cents` fields. Every amount field must be present.
 */
export function parsePayrollJson(rawJson: string): ParsePayrollOutcome {
  const trimmed = rawJson.trim();
  if (trimmed.length === 0) {
    return { ok: false, code: "EMPTY_PAYLOAD" };
  }

  let validated: ReturnType<typeof jsonPayrollPayloadSchema.safeParse>;
  try {
    validated = jsonPayrollPayloadSchema.safeParse(JSON.parse(trimmed));
  } catch {
    return { ok: false, code: "INVALID_JSON" };
  }

  if (!validated.success) {
    return { ok: false, code: "INVALID_JSON" };
  }

  const rawLines = Array.isArray(validated.data)
    ? validated.data
    : validated.data.lines;

  if (rawLines.length === 0) {
    return { ok: false, code: "NO_LINES" };
  }
  if (rawLines.length > MAX_PAYROLL_LINES) {
    return { ok: false, code: "TOO_MANY_LINES" };
  }

  const parsedLines: ParsedPayrollLine[] = [];

  for (let idx = 0; idx < rawLines.length; idx += 1) {
    const row = rawLines[idx];
    if (!row) {
      return { ok: false, code: "INVALID_JSON" };
    }
    const lineNumber = idx + 1;

    const grossCents = resolveJsonCents(row.grossCents, row.gross);
    const employerSocialCents = resolveJsonCents(
      row.employerSocialCents,
      row.employerSocial,
    );
    const employerHealthCents = resolveJsonCents(
      row.employerHealthCents,
      row.employerHealth,
    );
    const employeeSocialCents = resolveJsonCents(
      row.employeeSocialCents,
      row.employeeSocial,
    );
    const employeeHealthCents = resolveJsonCents(
      row.employeeHealthCents,
      row.employeeHealth,
    );
    const incomeTaxCents = resolveJsonCents(row.incomeTaxCents, row.incomeTax);
    const otherDeductionsCents = resolveJsonCents(
      row.otherDeductionsCents,
      row.otherDeductions,
    );
    const netPayableCents = resolveJsonCents(
      row.netPayableCents,
      row.netPayable,
    );

    if (
      grossCents === null ||
      employerSocialCents === null ||
      employerHealthCents === null ||
      employeeSocialCents === null ||
      employeeHealthCents === null ||
      incomeTaxCents === null ||
      otherDeductionsCents === null ||
      netPayableCents === null
    ) {
      return { ok: false, code: "INVALID_AMOUNT", lineNumber };
    }

    parsedLines.push(
      buildLine({
        employeeRef: row.employeeRef,
        costCentreCode: row.costCentreCode?.trim() || null,
        grossCents,
        employerSocialCents,
        employerHealthCents,
        employeeSocialCents,
        employeeHealthCents,
        incomeTaxCents,
        otherDeductionsCents,
        netPayableCents,
      }),
    );
  }

  return finalizeLines(parsedLines);
}

/** Validate and summarize structured manual summary lines (integer cents). */
export function parseManualPayrollLines(
  manualLines: readonly ManualPayrollLineInput[],
): ParsePayrollOutcome {
  if (manualLines.length === 0) {
    return { ok: false, code: "NO_LINES" };
  }
  if (manualLines.length > MAX_PAYROLL_LINES) {
    return { ok: false, code: "TOO_MANY_LINES" };
  }

  const parsedLines: ParsedPayrollLine[] = [];

  for (let idx = 0; idx < manualLines.length; idx += 1) {
    const row = manualLines[idx];
    if (!row) {
      return { ok: false, code: "NO_LINES" };
    }
    const lineNumber = idx + 1;
    const employeeRef = row.employeeRef.trim();
    if (
      employeeRef.length === 0 ||
      employeeRef.length > MAX_EMPLOYEE_REF_LENGTH
    ) {
      return { ok: false, code: "INVALID_EMPLOYEE_REF", lineNumber };
    }

    const amounts = [
      row.grossCents,
      row.employerSocialCents,
      row.employerHealthCents,
      row.employeeSocialCents,
      row.employeeHealthCents,
      row.incomeTaxCents,
      row.otherDeductionsCents,
      row.netPayableCents,
    ];
    if (
      amounts.some(
        (value) =>
          !Number.isSafeInteger(value) || value < 0 || value > MAX_CENTS_SAFE,
      )
    ) {
      return { ok: false, code: "INVALID_AMOUNT", lineNumber };
    }

    parsedLines.push(
      buildLine({
        employeeRef,
        costCentreCode: row.costCentreCode?.trim() || null,
        grossCents: row.grossCents,
        employerSocialCents: row.employerSocialCents,
        employerHealthCents: row.employerHealthCents,
        employeeSocialCents: row.employeeSocialCents,
        employeeHealthCents: row.employeeHealthCents,
        incomeTaxCents: row.incomeTaxCents,
        otherDeductionsCents: row.otherDeductionsCents,
        netPayableCents: row.netPayableCents,
      }),
    );
  }

  return finalizeLines(parsedLines);
}

const manualLineTextSchema = z.array(
  z.object({
    employeeRef: z.string(),
    costCentreCode: z.string().nullable().optional(),
    grossCents: z.number(),
    employerSocialCents: z.number(),
    employerHealthCents: z.number(),
    employeeSocialCents: z.number(),
    employeeHealthCents: z.number(),
    incomeTaxCents: z.number(),
    otherDeductionsCents: z.number(),
    netPayableCents: z.number(),
  }),
);

/** Manual summary lines arrive as a JSON array text (integer cents). */
export function parseManualPayrollText(text: string): ParsePayrollOutcome {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { ok: false, code: "NO_LINES" };
  }
  let lines: ReturnType<typeof manualLineTextSchema.safeParse>;
  try {
    lines = manualLineTextSchema.safeParse(JSON.parse(trimmed));
  } catch {
    return { ok: false, code: "INVALID_JSON" };
  }
  if (!lines.success) {
    return { ok: false, code: "INVALID_JSON" };
  }
  return parseManualPayrollLines(lines.data);
}

/** Entry point for CSV_STANDARD, JSON_V1 and MANUAL_SUMMARY inputs. */
export function parsePayrollImportPayload(input: {
  sourceFormat: PayrollImportFormat;
  rawPayload?: string | null | undefined;
  manualLines?: string | null | undefined;
}): ParsePayrollOutcome {
  switch (input.sourceFormat) {
    case "CSV_STANDARD":
      return parsePayrollCsv(input.rawPayload ?? "");
    case "JSON_V1":
      return parsePayrollJson(input.rawPayload ?? "");
    default:
      return parseManualPayrollText(input.manualLines ?? "");
  }
}

/**
 * Canonical text of parsed lines used as the SHA-256 source for
 * MANUAL_SUMMARY payloads (CSV and JSON hash their raw bytes).
 */
export function canonicalizePayrollLines(
  lines: readonly ParsedPayrollLine[],
): string {
  return JSON.stringify(
    lines.map((line) => [
      line.employeeRef,
      line.costCentreCode,
      line.grossCents,
      line.employerSocialCents,
      line.employerHealthCents,
      line.employeeSocialCents,
      line.employeeHealthCents,
      line.incomeTaxCents,
      line.otherDeductionsCents,
      line.netPayableCents,
    ]),
  );
}

/**
 * Build the balanced multi-leg GL journal legs for a payroll batch from the
 * company's configured account mapping. Statutory fund payables carry both
 * the employee withholding and the employer contribution, so every leg is a
 * pure sum of the batch totals and the entry balances to the cent.
 */
export function buildPayrollGlPreview(input: {
  totals: PayrollBatchTotals;
  mapping: PayrollMappingAccounts;
}): PayrollGlPreview {
  const { totals, mapping } = input;

  const socialPayable =
    totals.totalEmployeeSocialCents + totals.totalEmployerSocialCents;
  const healthPayable =
    totals.totalEmployeeHealthCents + totals.totalEmployerHealthCents;

  const missingOtherDeductionsAccount =
    totals.totalOtherDeductionsCents > 0 &&
    mapping.otherDeductionsPayableAccountId === null;

  const candidates: Array<{
    legKey: PayrollLegKey;
    side: PayrollGlLineSide;
    accountId: string | null;
    amountCents: number;
  }> = [
    {
      legKey: "GROSS_WAGE_EXPENSE",
      side: "DEBIT",
      accountId: mapping.grossWageExpenseAccountId,
      amountCents: totals.totalGrossCents,
    },
    {
      legKey: "EMPLOYER_SOCIAL_EXPENSE",
      side: "DEBIT",
      accountId: mapping.employerSocialExpenseAccountId,
      amountCents: totals.totalEmployerSocialCents,
    },
    {
      legKey: "EMPLOYER_HEALTH_EXPENSE",
      side: "DEBIT",
      accountId: mapping.employerHealthExpenseAccountId,
      amountCents: totals.totalEmployerHealthCents,
    },
    {
      legKey: "NET_WAGES_PAYABLE",
      side: "CREDIT",
      accountId: mapping.netWagesPayableAccountId,
      amountCents: totals.totalNetPayableCents,
    },
    {
      legKey: "INCOME_TAX_PAYABLE",
      side: "CREDIT",
      accountId: mapping.incomeTaxPayableAccountId,
      amountCents: totals.totalIncomeTaxCents,
    },
    {
      legKey: "SOCIAL_FUND_PAYABLE",
      side: "CREDIT",
      accountId: mapping.socialFundPayableAccountId,
      amountCents: socialPayable,
    },
    {
      legKey: "HEALTH_FUND_PAYABLE",
      side: "CREDIT",
      accountId: mapping.healthFundPayableAccountId,
      amountCents: healthPayable,
    },
    {
      legKey: "OTHER_DEDUCTIONS_PAYABLE",
      side: "CREDIT",
      accountId: mapping.otherDeductionsPayableAccountId,
      amountCents: totals.totalOtherDeductionsCents,
    },
  ];

  const legs: PayrollGlLeg[] = [];
  for (const candidate of candidates) {
    if (candidate.amountCents > 0 && candidate.accountId !== null) {
      legs.push({
        legKey: candidate.legKey,
        side: candidate.side,
        accountId: candidate.accountId,
        amountCents: candidate.amountCents,
      });
    }
  }

  let totalDebitsCents = 0;
  let totalCreditsCents = 0;
  for (const leg of legs) {
    if (leg.side === "DEBIT") {
      totalDebitsCents += leg.amountCents;
    } else {
      totalCreditsCents += leg.amountCents;
    }
  }

  return {
    isBalanced:
      totals.isBalanced &&
      legs.length >= 2 &&
      totalDebitsCents === totalCreditsCents &&
      !missingOtherDeductionsAccount,
    discrepancyCents: totals.discrepancyCents,
    totalDebitsCents,
    totalCreditsCents,
    missingOtherDeductionsAccount,
    legs,
    disclaimer: PAYROLL_DISCLAIMER_TEXT,
  };
}

/**
 * Translate transaction-currency legs to the company functional currency.
 * Each leg is rounded to the cent; the residual rounding difference is booked
 * on the largest credit leg so the functional entry balances exactly.
 * Returns null when no credit leg exists or the rate is not a positive number.
 */
export function translateLegsToFunctionalCents(
  legs: readonly PayrollGlLeg[],
  exchangeRate: number,
): number[] | null {
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    return null;
  }
  const functional = legs.map((leg) =>
    Math.round(leg.amountCents * exchangeRate),
  );
  let debits = 0;
  let credits = 0;
  let largestCreditIndex = -1;
  for (const [index, leg] of legs.entries()) {
    const value = functional[index] ?? 0;
    if (leg.side === "DEBIT") {
      debits += value;
    } else {
      credits += value;
      if (
        largestCreditIndex === -1 ||
        value > (functional[largestCreditIndex] ?? 0)
      ) {
        largestCreditIndex = index;
      }
    }
  }
  if (largestCreditIndex === -1) {
    return null;
  }
  functional[largestCreditIndex] =
    (functional[largestCreditIndex] ?? 0) + (debits - credits);
  return functional.every((value) => value > 0) ? functional : null;
}

/** Synthetic sample (no real employee data) for quick onboarding. */
export const SAMPLE_SYNTHETIC_PAYROLL_CSV = [
  EXPECTED_CSV_HEADERS.join(","),
  "EMP-001,CC-ENG,3000.00,756.00,300.00,282.00,120.00,418.00,0.00,2180.00",
  "EMP-002,CC-OPS,2500.00,630.00,250.00,235.00,100.00,315.00,50.00,1800.00",
].join("\n");
