import { z } from "zod";

import type { CountryProfile } from "@/tax/compliance/profiles";

import { MAX_LINES, MAX_RECORDS } from "./limits";
import {
  currencySchema,
  documentSchema,
  format,
  type ImportAmounts,
  type ImportDocument,
  type ImportParty,
  type ImportProvenance,
  type RowIssue,
} from "./model";
import { readXmlSource, type XmlNode } from "./xml";

const namespace = "http://www.stormware.cz/schema/version_2/";
const dat = `${namespace}data.xsd`;
const rsp = `${namespace}response.xsd`;
const lst = `${namespace}list.xsd`;
const inv = `${namespace}invoice.xsd`;
const typ = `${namespace}type.xsd`;
const dateSchema = z.iso.date().refine((date) => date >= "0001-01-01");
const bands = [
  { code: "none", suffix: "None" },
  { code: "low", suffix: "Low" },
  { code: "high", suffix: "High" },
  { code: "third", suffix: "3" },
] as const;

type PohodaRow = {
  sourceItemId: string;
  document: ImportDocument | null;
  issue: RowIssue | null;
};

function is(
  node: XmlNode | undefined,
  ns: string,
  name: string,
): node is XmlNode {
  return node?.namespace === ns && node.name === name;
}

function read(
  node: XmlNode | undefined,
  ns: string,
  name: string,
): XmlNode | undefined {
  return node?.children.find((child) => is(child, ns, name));
}

function scalarFields(node: XmlNode, except: readonly string[] = []): boolean {
  return node.children.every(
    (child) =>
      except.includes(child.name) ||
      (!child.children.length && !child.attributes.size),
  );
}
function plain(node: XmlNode | undefined): string | null {
  return node?.children.length === 0 && node.attributes.size === 0
    ? node.content.trim() || null
    : null;
}

function fieldValue(
  node: XmlNode | undefined,
  ns: string,
  name: string,
): string | null {
  return plain(read(node, ns, name));
}

function accepts(
  node: XmlNode | undefined,
  ns: string,
  children: readonly string[],
  attributes: readonly string[] = [],
): node is XmlNode {
  if (
    !node ||
    node.content.trim() ||
    [...node.attributes.keys()].some(
      (attribute) => !attributes.includes(attribute),
    )
  ) {
    return false;
  }
  const names = new Set<string>();
  return node.children.every((child) => {
    if (
      child.namespace !== ns ||
      !children.includes(child.name) ||
      names.has(child.name)
    ) {
      return false;
    }
    names.add(child.name);
    return true;
  });
}

function version(node: XmlNode): boolean {
  return node.attributes.get("version") === "2.0";
}

function bounded(value: string | null | undefined): value is string {
  if (!value || value.length > 64) {
    return false;
  }
  for (const character of value) {
    if (character < " " || character === String.fromCharCode(127)) {
      return false;
    }
  }
  return true;
}

/** Read numbers exactly to the precision available in the draft bill API. */
function decimal(value: string | null): number | null {
  if (!value || !/^\d{1,8}(?:\.\d{1,4})?$/u.test(value)) {
    return null;
  }
  return Number(value);
}

function units(value: number): number {
  return Math.round(value * 10_000);
}

function matchesRounded(
  value: bigint,
  precision: bigint,
  amount: number,
): boolean {
  const expected = BigInt(units(amount));
  const cents = BigInt(100);
  const twoPlaces = precision * cents;
  const half = BigInt(2);
  return (
    (value + precision / half) / precision === expected ||
    ((value + twoPlaces / half) / twoPlaces) * cents === expected
  );
}

export function sumAmounts(amounts: readonly ImportAmounts[]): ImportAmounts {
  const sums = amounts.reduce(
    (total, amount) => ({
      net: total.net + units(amount.net),
      tax: total.tax + units(amount.tax),
      gross: total.gross + units(amount.gross),
    }),
    { net: 0, tax: 0, gross: 0 },
  );
  return {
    net: sums.net / 10_000,
    tax: sums.tax / 10_000,
    gross: sums.gross / 10_000,
  };
}

function party(node: XmlNode | undefined): ImportParty | null {
  const address = read(node, typ, "address");
  if (
    !accepts(node, typ, ["address", "id"]) ||
    !accepts(
      address,
      typ,
      [
        "company",
        "name",
        "ico",
        "dic",
        "icDph",
        "country",
        "city",
        "street",
        "zip",
        "number",
        "division",
        "VATPayerType",
        "phone",
        "mobilPhone",
        "fax",
        "email",
      ],
      ["linkToAddress"],
    ) ||
    !scalarFields(address, ["country"]) ||
    !scalarFields(node, ["address"]) ||
    ![undefined, "false", "0"].includes(address.attributes.get("linkToAddress"))
  ) {
    return null;
  }
  const countryNode = read(address, typ, "country");
  if (
    countryNode &&
    (!accepts(countryNode, typ, ["ids"]) || !scalarFields(countryNode))
  ) {
    return null;
  }
  const name =
    fieldValue(address, typ, "company") ?? fieldValue(address, typ, "name");
  const dic = fieldValue(address, typ, "dic");
  const explicitVat = fieldValue(address, typ, "icDph");
  if (
    !name ||
    (explicitVat && dic && /^[A-Z]{2}/u.test(dic) && dic !== explicitVat)
  ) {
    return null;
  }
  const dicIsVat = Boolean(dic && /^[A-Z]{2}/u.test(dic));
  return {
    name,
    addressBookId: fieldValue(node, typ, "id"),
    registration: fieldValue(address, typ, "ico"),
    vatId: explicitVat ?? (dicIsVat ? dic : null),
    taxId: dicIsVat ? null : dic,
    country: fieldValue(countryNode, typ, "ids"),
    city: fieldValue(address, typ, "city"),
    street: fieldValue(address, typ, "street"),
    postalCode: fieldValue(address, typ, "zip"),
  };
}

function ratesFor(
  profile: CountryProfile,
  band: ImportDocument["lines"][number]["band"],
  percent: number | null,
  day: string,
  net: number,
  tax: number,
): number | null {
  if (band === "none") {
    return !percent && tax === 0 ? 0 : null;
  }
  if (
    percent &&
    percent <= 100 &&
    units(percent / 100) / 10_000 === percent / 100
  ) {
    return percent / 100;
  }
  if (percent !== null) {
    return null;
  }
  const candidates = new Set(
    profile.vatRates
      .filter(
        (rate) =>
          rate.kind === (band === "high" ? "standard" : "reduced") &&
          (!rate.validFrom || rate.validFrom <= day) &&
          (!rate.validTo || rate.validTo >= day) &&
          Math.round(net * rate.rate * 100) === Math.round(tax * 100),
      )
      .map((rate) => rate.rate),
  );
  return candidates.size === 1 ? ([...candidates][0] ?? null) : null;
}

function readAmounts(
  node: XmlNode | undefined,
  names: [string, string, string],
): ImportAmounts | null {
  const [base, vat, sum] = names;
  const net = decimal(fieldValue(node, typ, base));
  const tax = decimal(fieldValue(node, typ, vat));
  const gross = decimal(fieldValue(node, typ, sum));
  return net !== null &&
    tax !== null &&
    gross !== null &&
    units(net) + units(tax) === units(gross)
    ? { net, tax, gross }
    : null;
}

function invoiceLine(
  node: XmlNode,
  profile: CountryProfile,
  day: string,
): { line: ImportDocument["lines"][number] } | { issue: RowIssue } {
  if (
    !is(node, inv, "invoiceItem") ||
    !accepts(node, inv, [
      "id",
      "text",
      "quantity",
      "unit",
      "coefficient",
      "payVAT",
      "rateVAT",
      "percentVAT",
      "discountPercentage",
      "homeCurrency",
    ])
  ) {
    return { issue: "mapping" };
  }
  const nested = node.children.some(
    (field) =>
      field.name !== "homeCurrency" &&
      (field.children.length > 0 || field.attributes.size > 0),
  );
  const price = read(node, inv, "homeCurrency");
  const taxBand = bands.find(
    ({ code }) => code === (fieldValue(node, inv, "rateVAT") ?? "none"),
  );
  const text = fieldValue(node, inv, "text");
  const quantity = decimal(fieldValue(node, inv, "quantity"));
  const unitPrice = decimal(fieldValue(price, typ, "unitPrice"));
  const gross = readAmounts(price, ["price", "priceVAT", "priceSum"]);
  const rawPercent = fieldValue(node, inv, "percentVAT");
  const percent = decimal(rawPercent);
  if (
    nested ||
    !taxBand ||
    ![undefined, "false", "0"].includes(
      fieldValue(node, inv, "payVAT") ?? undefined,
    ) ||
    decimal(fieldValue(node, inv, "discountPercentage") ?? "0") !== 0 ||
    decimal(fieldValue(node, inv, "coefficient") ?? "1") !== 1
  ) {
    return { issue: "mapping" };
  }
  if (
    !accepts(price, typ, ["unitPrice", "price", "priceVAT", "priceSum"]) ||
    !text ||
    !quantity ||
    unitPrice === null ||
    !gross ||
    (taxBand.code === "none" &&
      (gross.tax !== 0 || (percent !== null && percent !== 0))) ||
    (rawPercent && percent === null)
  ) {
    return { issue: "amount" };
  }
  const rawNet = BigInt(units(quantity)) * BigInt(units(unitPrice));
  const taxRate = ratesFor(
    profile,
    taxBand.code,
    percent,
    day,
    gross.net,
    gross.tax,
  );
  if (
    !matchesRounded(rawNet, BigInt(10_000), gross.net) ||
    (taxRate !== null &&
      !matchesRounded(
        rawNet * BigInt(units(taxRate)),
        BigInt(100_000_000),
        gross.tax,
      ))
  ) {
    return { issue: "amount" };
  }
  return {
    line: {
      sourceId: fieldValue(node, inv, "id"),
      description: text,
      quantity,
      unit: fieldValue(node, inv, "unit"),
      unitPrice,
      ...gross,
      band: taxBand.code,
      taxRate,
    },
  };
}

function summary(
  node: XmlNode,
  lines: ImportDocument["lines"],
): ImportDocument["taxBreakdown"] | null {
  if (
    !accepts(node, inv, [
      "roundingDocument",
      "roundingVAT",
      "calculateVAT",
      "typeCalculateVATInclusivePrice",
      "homeCurrency",
    ])
  ) {
    return null;
  }
  const price = read(node, inv, "homeCurrency");
  const fields = [
    "priceNone",
    "round",
    ...bands
      .slice(1)
      .flatMap(({ suffix }) => [
        `price${suffix}`,
        `price${suffix}VAT`,
        `price${suffix}Sum`,
      ]),
  ];
  if (
    !accepts(price, typ, fields) ||
    !scalarFields(price, ["round"]) ||
    !scalarFields(node, ["homeCurrency"])
  ) {
    return null;
  }
  const round = read(price, typ, "round");
  if (
    round &&
    (!accepts(round, typ, ["priceRound"]) ||
      decimal(fieldValue(round, typ, "priceRound")) !== 0)
  ) {
    return null;
  }
  const breakdown: ImportDocument["taxBreakdown"] = [];
  for (const { code, suffix } of bands) {
    const base = `price${suffix}`;
    const actual = sumAmounts(lines.filter((line) => line.band === code));
    const net = decimal(fieldValue(price, typ, base));
    const present = [base, `${base}VAT`, `${base}Sum`].some((field) =>
      read(price, typ, field),
    );
    if (!present) {
      if (actual.gross !== 0) {
        return null;
      }
      continue;
    }
    const source =
      code === "none"
        ? net === null
          ? null
          : { net, tax: 0, gross: net }
        : readAmounts(price, [base, `${base}VAT`, `${base}Sum`]);
    if (
      !source ||
      actual.net !== source.net ||
      actual.tax !== source.tax ||
      actual.gross !== source.gross
    ) {
      return null;
    }
    breakdown.push({ band: code, ...source });
  }
  return breakdown;
}

function normalizeInvoice(
  node: XmlNode,
  currency: string,
  profile: CountryProfile,
):
  | { document: ImportDocument; issue: RowIssue | null }
  | { document: null; issue: RowIssue } {
  const header = read(node, inv, "invoiceHeader");
  if (!is(node, inv, "invoice") || !version(node) || !header) {
    return { document: null, issue: "fields" };
  }
  if (fieldValue(header, inv, "invoiceType") !== "receivedInvoice") {
    return { document: null, issue: "kind" };
  }
  if (
    !accepts(
      node,
      inv,
      ["invoiceHeader", "invoiceDetail", "invoiceSummary"],
      ["version"],
    ) ||
    !scalarFields(header, [
      "extId",
      "number",
      "partnerIdentity",
      "myIdentity",
      "paymentType",
    ]) ||
    !accepts(header, inv, [
      "id",
      "extId",
      "invoiceType",
      "number",
      "originalDocument",
      "symVar",
      "symConst",
      "symSpec",
      "date",
      "dateDue",
      "dateTax",
      "dateAccounting",
      "text",
      "note",
      "intNote",
      "partnerIdentity",
      "myIdentity",
      "paymentType",
    ])
  ) {
    return { document: null, issue: "mapping" };
  }
  const date = fieldValue(header, inv, "date");
  const dueDate = fieldValue(header, inv, "dateDue");
  const taxDate = fieldValue(header, inv, "dateTax");
  const accountingDate = fieldValue(header, inv, "dateAccounting");
  const dateFields = [
    ["dateDue", dueDate],
    ["dateTax", taxDate],
    ["dateAccounting", accountingDate],
  ] as const;
  if (
    !date ||
    !dateSchema.safeParse(date).success ||
    dateFields.some(
      ([key, day]) =>
        read(header, inv, key) && !dateSchema.safeParse(day).success,
    ) ||
    (dueDate && dueDate < date)
  ) {
    return { document: null, issue: "date" };
  }
  const buyerNode = read(header, inv, "myIdentity");
  const buyer = party(buyerNode);
  const supplier = party(read(header, inv, "partnerIdentity"));
  const numberNode = read(header, inv, "number");
  const requestedNode = read(numberNode, typ, "numberRequested");
  const bookNumber =
    requestedNode?.children.length === 0 &&
    [...requestedNode.attributes.keys()].every(
      (key) => key === "checkDuplicity",
    )
      ? requestedNode.content.trim()
      : null;
  const supplierNumber = fieldValue(header, inv, "originalDocument");
  const nativeId = fieldValue(header, inv, "id");
  const externalNode = read(header, inv, "extId");
  const externalId = fieldValue(externalNode, typ, "ids");
  const externalSystem = fieldValue(externalNode, typ, "exSystemName");
  if (
    !accepts(numberNode, typ, ["numberRequested", "id", "ids"]) ||
    !scalarFields(numberNode, ["numberRequested"]) ||
    !bounded(bookNumber) ||
    !bounded(supplierNumber) ||
    (read(header, inv, "id") &&
      (!nativeId || !/^[1-9][0-9]{0,15}$/u.test(nativeId))) ||
    (externalNode &&
      (!accepts(externalNode, typ, ["ids", "exSystemName"]) ||
        !bounded(externalId) ||
        !bounded(externalSystem))) ||
    !supplier ||
    (buyerNode && !buyer)
  ) {
    return { document: null, issue: "fields" };
  }
  const detail = read(node, inv, "invoiceDetail");
  const totalsNode = read(node, inv, "invoiceSummary");
  if (
    !detail ||
    detail.content.trim() ||
    detail.attributes.size ||
    !totalsNode ||
    detail.children.length < 1 ||
    detail.children.length > MAX_LINES
  ) {
    return { document: null, issue: "mapping" };
  }
  const lines: ImportDocument["lines"] = [];
  for (const item of detail.children) {
    const result = invoiceLine(item, profile, taxDate ?? date);
    if ("issue" in result) {
      return { document: null, issue: result.issue };
    }
    lines.push(result.line);
  }
  const lineIds = lines.flatMap(({ sourceId }) => (sourceId ? [sourceId] : []));
  if (new Set(lineIds).size !== lineIds.length) {
    return { document: null, issue: "duplicate" };
  }
  const taxBreakdown = summary(totalsNode, lines);
  const totals = sumAmounts(lines);
  if (!taxBreakdown || totals.gross <= 0) {
    return { document: null, issue: "amount" };
  }
  const parsed = documentSchema.safeParse({
    sourceId: nativeId,
    externalId:
      externalId && externalSystem
        ? { id: externalId, system: externalSystem }
        : null,
    bookNumber,
    supplierNumber,
    type: "receivedInvoice",
    date,
    dueDate,
    taxDate,
    accountingDate,
    buyer,
    supplier,
    currency,
    totals,
    taxBreakdown,
    lines,
    variableSymbol: fieldValue(header, inv, "symVar"),
    description: fieldValue(header, inv, "text"),
    note: fieldValue(header, inv, "note"),
    internalNote: fieldValue(header, inv, "intNote"),
  });
  return parsed.success
    ? {
        document: parsed.data,
        issue: lines.some(({ taxRate }) => taxRate === null) ? "mapping" : null,
      }
    : { document: null, issue: "fields" };
}

function sourceIdentities(invoice: XmlNode): string[] {
  const header = read(invoice, inv, "invoiceHeader");
  if (
    !is(invoice, inv, "invoice") ||
    fieldValue(header, inv, "invoiceType") !== "receivedInvoice"
  ) {
    return [];
  }
  const nativeId = fieldValue(header, inv, "id");
  const requested = read(read(header, inv, "number"), typ, "numberRequested");
  const number =
    requested?.children.length === 0 ? requested.content.trim() : null;
  const external = read(header, inv, "extId");
  const externalId = fieldValue(external, typ, "ids");
  const system = fieldValue(external, typ, "exSystemName");
  return [
    ...(bounded(nativeId) ? [`id:${nativeId}`] : []),
    ...(bounded(number) ? [`book:${number.toUpperCase()}`] : []),
    ...(bounded(externalId) && bounded(system)
      ? [`ext:${JSON.stringify([system, externalId])}`]
      : []),
  ];
}

export function parsePohoda(
  base64: string,
  sourceCurrency: string,
  profile: CountryProfile,
): { provenance: ImportProvenance; rows: PohodaRow[] } | null {
  const source = readXmlSource(base64);
  if (!source || !currencySchema.safeParse(sourceCurrency).success) {
    return null;
  }
  const { root, sha256, encoding } = source;
  const envelope = is(root, dat, "dataPack")
    ? "dataPack"
    : is(root, rsp, "responsePack")
      ? "responsePack"
      : null;
  const packId = root.attributes.get("id");
  const sourceUnit = root.attributes.get("ico");
  const programVersion = root.attributes.get("programVersion") ?? null;
  if (
    !envelope ||
    !version(root) ||
    root.content.trim() ||
    !bounded(packId) ||
    !bounded(sourceUnit) ||
    (programVersion !== null && !bounded(programVersion)) ||
    !root.children.length ||
    root.children.length > MAX_RECORDS ||
    (envelope === "dataPack" && !bounded(root.attributes.get("application"))) ||
    (envelope === "responsePack" && root.attributes.get("state") !== "ok")
  ) {
    return null;
  }
  const entries: { sourceItemId: string; invoice: XmlNode }[] = [];
  const itemIds = new Set<string>();
  for (const item of root.children) {
    const sourceItemId = item.attributes.get("id");
    if (
      !bounded(sourceItemId) ||
      itemIds.has(sourceItemId) ||
      !version(item) ||
      item.content.trim() ||
      item.children.length !== 1
    ) {
      return null;
    }
    itemIds.add(sourceItemId);
    const [child] = item.children;
    if (envelope === "dataPack" && is(item, dat, "dataPackItem") && child) {
      entries.push({ sourceItemId, invoice: child });
    } else if (
      envelope === "responsePack" &&
      is(item, rsp, "responsePackItem") &&
      item.attributes.get("state") === "ok" &&
      is(child, lst, "listInvoice") &&
      version(child) &&
      child.attributes.get("state") === "ok" &&
      !child.content.trim()
    ) {
      if (entries.length + child.children.length > MAX_RECORDS) {
        return null;
      }
      entries.push(
        ...child.children.map((invoice) => ({
          sourceItemId,
          invoice,
        })),
      );
    } else {
      return null;
    }
  }
  const counts = new Map<string, number>();
  const identities = entries.map(({ invoice }) => sourceIdentities(invoice));
  for (const key of identities.flat()) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = entries.map(({ sourceItemId, invoice }, index): PohodaRow => {
    const normalized = normalizeInvoice(invoice, sourceCurrency, profile);
    const duplicate = identities[index]?.some(
      (key) => (counts.get(key) ?? 0) > 1,
    );
    return {
      sourceItemId,
      ...normalized,
      issue: duplicate ? "duplicate" : normalized.issue,
    };
  });
  return rows.length
    ? {
        provenance: {
          format,
          sha256,
          encoding,
          sourceUnit,
          packId,
          envelope,
          programVersion,
        },
        rows,
      }
    : null;
}
