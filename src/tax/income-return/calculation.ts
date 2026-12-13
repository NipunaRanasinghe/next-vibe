import { AccountType, type AccountTypeValue } from "@/chart-of-accounts/enum";
import {
  RecordClass,
  type RecordClassValue,
  RecordMethod,
  type RecordMethodValue,
} from "@/tax-records/enum";
import { toRecordUnits } from "@/tax-records/period";

import type { Blocker, Evidence, LineKey, WorksheetLine } from "./model";
import {
  centsFromBookUnits,
  decimalBookUnits,
  decimalCents,
  inputCents,
  roundRatio,
} from "./money";
import {
  corporate2025Faq,
  incomeReturnForms,
  incomeTaxAct,
  ordinaryLegalFormCodes,
  personal2025LossExample,
  type SlovakIncomeProfile,
} from "./profile";

export interface LedgerAccount {
  code: string;
  type: typeof AccountTypeValue;
  templateCode: string | null;
  templateCountry: string | null;
  debitUnits: string;
}

export interface LedgerSource {
  currency: string;
  accounts: LedgerAccount[];
  blockers: Blocker[];
}

export interface CashTotal {
  currency: string;
  classification: typeof RecordClassValue;
  amount: string | null;
}

export interface CashSource {
  method: typeof RecordMethodValue;
  profileCountry: string;
  totals: CashTotal[];
  vatHistory: "none" | "partYear" | "fullYear" | "payerObserved" | null;
}

interface WorksheetRows {
  lines: WorksheetLine[];
  blockers: Blocker[];
}

function moneyLine(
  key: LineKey,
  line: string | null,
  cents: bigint,
  source: WorksheetLine["source"],
  references: string[],
): WorksheetLine {
  return {
    key,
    line,
    amount: decimalCents(cents),
    unit: "EUR",
    source,
    references,
  };
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

function positive(amount: bigint): bigint {
  return amount > BigInt(0) ? amount : BigInt(0);
}

export function corporateRate(
  profile: SlovakIncomeProfile,
  taxableRevenue: bigint,
): bigint {
  const rates = profile.corporateRates;
  if (taxableRevenue <= rates.smallThrough) {
    return rates.small;
  }
  return taxableRevenue <= rates.standardThrough ? rates.standard : rates.large;
}

export function corporateMinimum(
  profile: SlovakIncomeProfile,
  revenue: bigint,
  treatment: NonNullable<
    NonNullable<Evidence["corporate"]>["minimumTax"]
  >["treatment"],
): bigint {
  const standard =
    profile.minimumTax.find((band) => revenue <= band.through)?.cents ??
    profile.minimumTaxTop;
  switch (treatment) {
    case "standard":
      return standard;
    case "half":
      return standard / BigInt(2);
    case "exempt":
    default:
      return BigInt(0);
  }
}

export function businessRate(
  profile: SlovakIncomeProfile,
  taxableRevenue: bigint,
): string {
  const rates = profile.personalRates;
  return taxableRevenue <= rates.reducedThrough
    ? String(rates.reduced)
    : `${rates.standard} / ${rates.higher}`;
}

const personalLossLines = new Map([
  [2020, "51"],
  [2021, "52"],
  [2022, "53"],
  [2023, "54"],
  [2024, "54a"],
]);

function priorLosses(
  result: WorksheetRows,
  profile: SlovakIncomeProfile,
  evidence: Evidence["priorLosses"],
  base: bigint,
  personal: boolean,
): bigint | null {
  if (!evidence) {
    result.blockers.push("lossReview");
    return null;
  }
  if (
    (evidence.currentTaxpayerStatus !== undefined &&
      evidence.currentTaxpayerStatus !== "ordinaryFullYear") ||
    (evidence.entries.length > 0 &&
      evidence.currentTaxpayerStatus !== "ordinaryFullYear") ||
    evidence.entries.some(
      (loss) =>
        loss.eligibility !== "ordinaryFullYear" ||
        profile.year - loss.year > profile.lossAge,
    )
  ) {
    result.blockers.push("lossEligibility");
    return null;
  }
  // The maximum applies separately per eligible loss year, and the total
  // never exceeds the remaining base. DPFOBv25 r.51–54a and DPPOv25 Table D.
  // The Financial Administration's 2025 FAQ and Example 3 explicitly apply
  // the 50% ceiling to each vintage separately.
  const lossSource = personal ? personal2025LossExample : corporate2025Faq;
  const limitPerYear = (base * profile.ordinaryLossPercent) / BigInt(100);
  const eligible = evidence.entries.toSorted((a, b) => a.year - b.year);
  let remaining = base;
  for (const loss of eligible) {
    const deduction = min(
      remaining,
      min(limitPerYear, inputCents(loss.amount)),
    );
    remaining -= deduction;
    result.lines.push(
      moneyLine(
        "priorLoss",
        personal ? (personalLossLines.get(loss.year) ?? null) : null,
        deduction,
        "calculation",
        [String(loss.year), loss.reference, evidence.reference, lossSource],
      ),
    );
  }
  const form = personal
    ? incomeReturnForms.DPFOBv25
    : incomeReturnForms.DPPOv25;
  if (!personal) {
    result.lines.push(
      moneyLine("priorLoss", "410", base - remaining, "calculation", [
        evidence.reference,
        form.instructions,
      ]),
    );
  }
  if (base > BigInt(0)) {
    result.lines.push(
      moneyLine(
        "afterLoss",
        personal ? "55" : "500",
        remaining,
        "calculation",
        [evidence.reference, form.instructions],
      ),
    );
  }
  return remaining;
}

function taxAdvances(
  result: WorksheetRows,
  evidence: Evidence["taxAdvances"],
  personal: boolean,
): bigint | null {
  if (!evidence) {
    result.blockers.push("advancesReview");
    return null;
  }
  const total = evidence.payments.reduce(
    (sum, payment) => sum + inputCents(payment.amount),
    BigInt(0),
  );
  result.lines.push(
    moneyLine("taxAdvances", personal ? "133" : "1010", total, "document", [
      evidence.reference,
      ...evidence.payments.map((payment) => payment.reference),
    ]),
  );
  return total;
}

function debit(accounts: LedgerAccount[]): bigint {
  return accounts.reduce(
    (sum, account) => sum + BigInt(account.debitUnits),
    BigInt(0),
  );
}

function taxAccountCode(account: LedgerAccount): string {
  return (
    account.templateCountry === "SK"
      ? (account.templateCode ?? account.code)
      : account.code
  ).slice(0, 3);
}

function ledgerLine(
  key: LineKey,
  amount: bigint,
  scope: LedgerSource,
  rows: LedgerAccount[],
): WorksheetLine {
  return {
    key,
    line: null,
    amount: decimalBookUnits(amount),
    unit: scope.currency,
    source: "ledger",
    references: rows.map((row) => row.code),
  };
}

export function corporateWorksheet(
  profile: SlovakIncomeProfile | null,
  scope: LedgerSource,
  evidence: Evidence | undefined,
): WorksheetRows {
  const result: WorksheetRows = { lines: [], blockers: [] };
  result.blockers.push(...scope.blockers);
  if (scope.accounts.length === 0) {
    if (
      !scope.blockers.includes("mixedCurrency") &&
      !scope.blockers.includes("ledgerBalance")
    ) {
      result.blockers.push("noLedger");
    }
    return result;
  }
  const revenueAccounts = scope.accounts.filter(
    (account) => account.type === AccountType.REVENUE,
  );
  const expenseAccounts = scope.accounts.filter(
    (account) => account.type === AccountType.EXPENSE,
  );
  const revenue = -debit(revenueAccounts);
  const expense = debit(expenseAccounts);
  const bookResult = revenue - expense;
  result.lines.push(
    ledgerLine("postedRevenue", revenue, scope, revenueAccounts),
    ledgerLine("postedExpenses", expense, scope, expenseAccounts),
    ledgerLine("postedResult", bookResult, scope, scope.accounts),
  );
  if (!profile) {
    return result;
  }
  const facts = evidence?.corporate;
  const verifiedEntity =
    facts?.residentCorporation &&
    facts.legalFormCode &&
    ordinaryLegalFormCodes.has(facts.legalFormCode);
  const fullYear =
    facts?.period?.from === `${profile.year}-01-01` &&
    facts.period.through === `${profile.year}-12-31`;
  if (!verifiedEntity) {
    result.blockers.push("corporateScope");
  }
  if (!fullYear) {
    result.blockers.push("corporatePeriod");
  }
  if (!facts?.ledgerReview) {
    result.blockers.push("ledgerReview");
  }
  if (!facts?.reconciliation) {
    result.blockers.push("reconciliation");
  }
  if (!facts?.taxableRevenue) {
    result.blockers.push("revenueReview");
  }
  if (!facts?.minimumTax) {
    result.blockers.push("minimumTaxReview");
  }
  // Accounts 591, 592 and 595 contain income tax under MF SR 23054/2002-92.
  // Account 596 is a partner allocation, which calls for a separate review.
  // https://www.mfsr.sk/files/archiv/54/Uplnezneniepostupovuctovaniaplatneod1.1.2021.pdf#page=72
  const taxCodes = ["591", "592", "595"];
  const taxAccounts = scope.accounts.filter((account) =>
    taxCodes.includes(taxAccountCode(account)),
  );
  const specialTaxMapping =
    scope.accounts.some((account) => {
      const code = taxAccountCode(account);
      const visibleCode = account.code.slice(0, 3);
      return (
        code === "596" ||
        visibleCode === "596" ||
        (taxCodes.includes(visibleCode) && visibleCode !== code)
      );
    }) ||
    taxAccounts.some(
      (account) =>
        account.type !== AccountType.EXPENSE ||
        (account.templateCountry !== null && account.templateCountry !== "SK"),
    );
  if (specialTaxMapping) {
    result.blockers.push("ledgerTaxAccounts");
  }
  if (
    !facts?.ledgerReview ||
    !verifiedEntity ||
    !fullYear ||
    scope.blockers.length > 0 ||
    specialTaxMapping
  ) {
    return result;
  }
  const beforeTax = centsFromBookUnits(bookResult + debit(taxAccounts));
  const instructions = incomeReturnForms.DPPOv25.instructions;
  result.lines.push(
    moneyLine("profitBeforeTax", "100", beforeTax, "ledger", [
      facts.ledgerReview,
      facts.residentCorporation ?? "",
      facts.legalFormCode ?? "",
      ...taxAccounts.map((account) => account.code),
      instructions,
    ]),
  );
  if (!facts.reconciliation) {
    return result;
  }
  const adjustments = new Map<
    string,
    { amount: bigint; references: string[] }
  >();
  let base = beforeTax;
  for (const item of facts.adjustments) {
    const amount = inputCents(item.amount);
    const group = adjustments.get(item.line) ?? {
      amount: BigInt(0),
      references: [],
    };
    group.amount += amount;
    group.references.push(item.reference, item.reason);
    adjustments.set(item.line, group);
    base += item.line.startsWith("1") ? amount : -amount;
  }
  for (const [line, group] of [...adjustments].toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    result.lines.push(
      moneyLine("adjustment", line, group.amount, "document", group.references),
    );
  }
  result.lines.push(
    moneyLine(
      base < BigInt(0) ? "currentLoss" : "taxBase",
      "400",
      base,
      "calculation",
      [facts.reconciliation, "100", ...adjustments.keys()],
    ),
  );
  const taxableBase = priorLosses(
    result,
    profile,
    evidence?.priorLosses,
    positive(base),
    false,
  );
  const advances = taxAdvances(result, evidence?.taxAdvances, false);
  if (!facts.taxableRevenue) {
    return result;
  }
  const taxableRevenue = inputCents(facts.taxableRevenue.amount);
  const rate = corporateRate(profile, taxableRevenue);
  result.lines.push(
    moneyLine("taxableRevenue", "560", taxableRevenue, "document", [
      facts.taxableRevenue.reference,
    ]),
  );
  result.lines.push({
    key: "corporateRate",
    line: "550",
    amount: String(rate),
    unit: "%",
    source: "law",
    references: ["560", incomeTaxAct],
  });
  const minimum = facts.minimumTax
    ? corporateMinimum(profile, taxableRevenue, facts.minimumTax.treatment)
    : null;
  if (minimum !== null && facts.minimumTax) {
    result.lines.push(
      moneyLine("minimumTax", null, minimum, "calculation", [
        "560",
        facts.minimumTax.reference,
        incomeTaxAct,
      ]),
    );
  }
  if (taxableBase === null) {
    return result;
  }
  const computed = roundRatio(taxableBase * rate, BigInt(100));
  if (base > BigInt(0)) {
    result.lines.push(
      moneyLine("afterLoss", "510", taxableBase, "calculation", [
        "500",
        facts.reconciliation,
        instructions,
      ]),
    );
  }
  result.lines.push(
    moneyLine("computedTax", "600", computed, "calculation", [
      "510",
      "550",
      instructions,
    ]),
  );
  if (minimum !== null && advances !== null) {
    const amount = (computed > minimum ? computed : minimum) - advances;
    result.lines.push(
      moneyLine("settlementBeforeOtherCredits", null, amount, "calculation", [
        "600",
        "1010",
        incomeTaxAct,
      ]),
    );
  }
  return result;
}

export function personalWorksheet(
  profile: SlovakIncomeProfile | null,
  cash: CashSource | null,
  evidence: Evidence | undefined,
): WorksheetRows {
  const result: WorksheetRows = { lines: [], blockers: [] };
  if (!cash) {
    result.blockers.push("noCashMethod");
    return result;
  }
  const totals = new Map(
    cash.totals.map((row) => [
      `${row.currency}:${row.classification}`,
      toRecordUnits(row.amount ?? "0"),
    ]),
  );
  const currencies = new Set(cash.totals.map((row) => row.currency));
  const business = evidence?.business;
  const raw =
    !profile ||
    !business ||
    cash.profileCountry !== "SK" ||
    cash.totals.some((row) => row.currency !== profile.currency);
  if (raw) {
    for (const currency of currencies) {
      for (const [key, classification] of [
        ["cashIncome", RecordClass.TAXABLE_INCOME],
        ["cashExpenses", RecordClass.DEDUCTIBLE],
        ["unclassifiedIncome", RecordClass.OTHER_INCOME],
        ["paidInsurance", RecordClass.PAID_CONTRIBUTION],
      ] satisfies [LineKey, typeof RecordClassValue][]) {
        const amount = totals.get(`${currency}:${classification}`);
        if (amount !== undefined) {
          result.lines.push({
            key,
            line: null,
            amount: decimalBookUnits(amount),
            unit: currency,
            source: "register",
            references: [],
          });
        }
      }
    }
    if (profile) {
      if (!business) {
        result.blockers.push("cashReview");
      }
      if (cash.profileCountry !== "SK") {
        result.blockers.push("cashMethodMismatch");
      }
      if (cash.totals.some((row) => row.currency !== profile.currency)) {
        result.blockers.push("mixedCurrency");
      }
    }
    return result;
  }
  const get = (classification: typeof RecordClassValue): bigint =>
    centsFromBookUnits(totals.get(`EUR:${classification}`) ?? BigInt(0));
  const income = get(RecordClass.TAXABLE_INCOME);
  const other = get(RecordClass.OTHER_INCOME);
  const refs = [
    business.taxpayerIdentityReview,
    business.selfAndActiveIncomeReview,
    business.basisAndWithholdingReview,
    incomeReturnForms.DPFOBv25.instructions,
  ];
  result.lines.push(moneyLine("cashIncome", "39", income, "register", refs));
  if (other > BigInt(0)) {
    result.lines.push(
      moneyLine("unclassifiedIncome", null, other, "register", []),
    );
  }
  const expenses = business.expenses;
  const recordedInsurance = get(RecordClass.PAID_CONTRIBUTION);
  let deduction = get(RecordClass.DEDUCTIBLE);
  if (expenses.method === "actual") {
    if (cash.method !== RecordMethod.ACTUAL || recordedInsurance > BigInt(0)) {
      result.blockers.push("cashMethodMismatch");
      return result;
    }
  } else {
    if (
      cash.vatHistory === "fullYear" ||
      (cash.vatHistory === "payerObserved" && expenses.vatStatus === "none") ||
      (cash.vatHistory !== null &&
        cash.vatHistory !== "payerObserved" &&
        cash.vatHistory !== expenses.vatStatus)
    ) {
      result.blockers.push("cashVatConflict");
      return result;
    }
    // § 6(10): actual expenses never enter the flat-rate computation. Accept
    // documented insurance from one source, even if both amounts would agree.
    if (recordedInsurance > BigInt(0) && expenses.paidInsurance.length > 0) {
      result.blockers.push("cashInsuranceOverlap");
      return result;
    }
    const flat = min(
      roundRatio(income * profile.flatExpense.percent, BigInt(100)),
      profile.flatExpense.cap,
    );
    const insurance =
      recordedInsurance ||
      expenses.paidInsurance.reduce(
        (sum, payment) => sum + inputCents(payment.amount),
        BigInt(0),
      );
    const insuranceRefs = [
      expenses.paidInsuranceReview,
      ...expenses.paidInsurance.map((payment) => payment.reference),
    ];
    result.lines.push(
      moneyLine("flatExpense", null, flat, "calculation", [
        "39",
        expenses.eligibilityReference,
        incomeTaxAct,
      ]),
    );
    result.lines.push(
      moneyLine(
        "paidInsurance",
        null,
        insurance,
        recordedInsurance > BigInt(0) ? "register" : "document",
        insuranceRefs,
      ),
    );
    deduction = flat + insurance;
  }
  result.lines.push(
    moneyLine(
      "cashExpenses",
      "40",
      deduction,
      expenses.method === "actual" ? "register" : "calculation",
      expenses.method === "actual"
        ? refs
        : ["39", expenses.eligibilityReference, expenses.paidInsuranceReview],
    ),
  );
  const base = income - deduction;
  // An election under § 6(10) cannot produce a reported tax loss.
  // https://www.financnasprava.sk/sk/podnikatelia/dane/dan-z-prijmov/fyzicke-osoby/slobodne-povolania
  if (base < BigInt(0) && expenses.method === "flat") {
    result.blockers.push("cashReview");
    return result;
  }
  // DPFOBv25 r.42 and r.46 are negative figures. The form prints a minus in
  // its sign column and calculates r.46 from the signed r.42.
  const loss = base < BigInt(0);
  result.lines.push(
    moneyLine(
      loss ? "businessLoss" : "businessBase",
      loss ? "42" : "41",
      base,
      "calculation",
      ["39", "40", ...refs],
    ),
  );
  result.lines.push(
    moneyLine(
      base < BigInt(0) ? "businessLoss" : "businessBase",
      base < BigInt(0) ? "46" : "45",
      base,
      "calculation",
      ["39", "40", ...refs],
    ),
  );
  priorLosses(result, profile, evidence?.priorLosses, positive(base), true);
  taxAdvances(result, evidence?.taxAdvances, true);
  result.lines.push(
    moneyLine("taxableRevenue", "95", income, "register", refs),
  );
  result.lines.push({
    key: "businessRate",
    line: null,
    amount: businessRate(profile, income),
    unit: "%",
    source: "law",
    references: ["95", incomeTaxAct],
  });
  if (income > profile.personalRates.reducedThrough) {
    result.lines.push(
      moneyLine(
        "businessBracketCeiling",
        null,
        profile.personalRates.bracketThrough,
        "law",
        [incomeTaxAct],
      ),
    );
  }
  return result;
}
