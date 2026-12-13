/**
 * Pure, XXE-safe Inbound UBL 2.1 / EN 16931 / Peppol BIS 3.0 XML Parser.
 *
 * Supports both `<Invoice>` and `<CreditNote>` documents (namespace-prefix
 * tolerant: `cbc:`, `cac:`, custom prefixes, or default namespace), enforces
 * strict input size & security bounds, and performs exact integer-cent
 * reconciliation without silently mutating declared totals.
 */

export const MAX_INBOUND_UBL_BYTES = 512 * 1024;
const MAX_XML_DEPTH = 64;
const MAX_XML_NODES = 20_000;

export type InboundUblDocumentType = "INVOICE" | "CREDIT_NOTE";

export type InboundUblErrorCode =
  | "empty_input"
  | "payload_too_large"
  | "unsafe_xml"
  | "malformed_xml"
  | "unsupported_root";

export type InboundUblValidationIssueCode =
  | "line_sum_mismatch"
  | "tax_total_mismatch"
  | "payable_total_mismatch"
  | "tax_subtotal_mismatch"
  | "line_price_mismatch"
  | "missing_lines"
  | "invalid_date"
  | "invalid_amount";

export interface InboundUblValidationIssue {
  code: InboundUblValidationIssueCode;
  message: string;
  expectedCents?: number;
  actualCents?: number;
}

export interface InboundUblParty {
  name: string | null;
  vatNumber: string | null;
  taxId: string | null;
  registrationNumber: string | null;
  endpointId: string | null;
  endpointScheme: string | null;
  country: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postalCode: string | null;
  email: string | null;
  phone: string | null;
}

export interface InboundUblPaymentMeans {
  paymentMeansCode: string | null;
  paymentId: string | null;
  iban: string | null;
  bic: string | null;
}

export interface InboundUblTaxSubtotal {
  taxableAmount: number;
  taxableCents: number;
  taxAmount: number;
  taxCents: number;
  vatCategory: string | null;
  taxRatePercent: number | null;
  exemptionReasonCode: string | null;
  exemptionReason: string | null;
}

export interface InboundUblLine {
  lineId: string | null;
  description: string;
  quantity: number;
  unitCode: string | null;
  unitPrice: number;
  /** Net line amount (UBL LineExtensionAmount). */
  lineExtensionAmount: number;
  lineExtensionCents: number;
  /** VAT fraction (e.g. 0.23 for 23 %). */
  taxRate: number;
  /** VAT percentage as stated (e.g. 23). */
  taxRatePercent: number;
  taxAmount: number;
  taxCents: number;
  /** Gross line amount (net + tax). */
  lineTotal: number;
  lineTotalCents: number;
  vatCategory: string | null;
}

export interface InboundUblTotals {
  lineExtensionAmount: number | null;
  lineExtensionCents: number | null;
  allowanceTotalAmount: number | null;
  allowanceTotalCents: number | null;
  chargeTotalAmount: number | null;
  chargeTotalCents: number | null;
  prepaidAmount: number | null;
  prepaidCents: number | null;
  taxExclusiveAmount: number | null;
  taxExclusiveCents: number | null;
  taxAmount: number | null;
  taxCents: number | null;
  taxInclusiveAmount: number | null;
  taxInclusiveCents: number | null;
  payableAmount: number | null;
  payableCents: number | null;
  computedLinesNetCents: number;
  computedLinesTaxCents: number;
  computedLinesGrossCents: number;
}

export interface ParsedInboundUblDocument {
  documentType: InboundUblDocumentType;
  customizationId: string | null;
  profileId: string | null;
  typeCode: string | null;
  documentNumber: string | null;
  issueDate: string | null;
  dueDate: string | null;
  taxPointDate: string | null;
  currency: string | null;
  buyerReference: string | null;
  billingReference: { number: string; issueDate: string | null } | null;
  notes: string[];
  supplier: InboundUblParty;
  customer: InboundUblParty;
  paymentMeans: InboundUblPaymentMeans;
  taxSubtotals: InboundUblTaxSubtotal[];
  totals: InboundUblTotals;
  lines: InboundUblLine[];
  validationIssues: InboundUblValidationIssue[];
  isReconciled: boolean;
}

export type ParseInboundUblResult =
  | { ok: true; document: ParsedInboundUblDocument }
  | { ok: false; code: InboundUblErrorCode; message: string };

interface XmlElement {
  rawName: string;
  localName: string;
  attrs: Map<string, string>;
  children: XmlElement[];
  textParts: string[];
}

type XmlParseResult =
  | { ok: true; root: XmlElement }
  | { ok: false; code: InboundUblErrorCode; message: string };

const UNSAFE_XML_PATTERN = /<!\s*(?:DOCTYPE|ENTITY)\b|<\?\s*xml-stylesheet\b/iu;

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function localNameOf(rawName: string): string {
  const colonIndex = rawName.indexOf(":");
  return colonIndex >= 0 ? rawName.slice(colonIndex + 1) : rawName;
}

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

function isNameStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === "_" ||
    ch === ":"
  );
}

function isNameChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    isNameStart(ch) || (code >= 48 && code <= 57) || ch === "-" || ch === "."
  );
}

function decodeXmlEntities(
  raw: string,
): { ok: true; value: string } | { ok: false; message: string } {
  if (!raw.includes("&")) {
    return { ok: true, value: raw };
  }
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const amp = raw.indexOf("&", i);
    if (amp === -1) {
      out += raw.slice(i);
      break;
    }
    out += raw.slice(i, amp);
    const semi = raw.indexOf(";", amp + 1);
    if (semi === -1) {
      return { ok: false, message: "Unterminated XML entity reference." };
    }
    const entity = raw.slice(amp + 1, semi);
    if (entity === "amp") {
      out += "&";
    } else if (entity === "lt") {
      out += "<";
    } else if (entity === "gt") {
      out += ">";
    } else if (entity === "quot") {
      out += '"';
    } else if (entity === "apos") {
      out += "'";
    } else if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const hex = entity.slice(2);
      if (!/^[0-9a-fA-F]{1,6}$/u.test(hex)) {
        return { ok: false, message: "Invalid hex XML character reference." };
      }
      const cp = Number.parseInt(hex, 16);
      if (cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return { ok: false, message: "Disallowed XML character code point." };
      }
      out += String.fromCodePoint(cp);
    } else if (entity.startsWith("#")) {
      const dec = entity.slice(1);
      if (!/^[0-9]{1,7}$/u.test(dec)) {
        return {
          ok: false,
          message: "Invalid numeric XML character reference.",
        };
      }
      const cp = Number.parseInt(dec, 10);
      if (cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
        return { ok: false, message: "Disallowed XML character code point." };
      }
      out += String.fromCodePoint(cp);
    } else {
      return {
        ok: false,
        message: `Unsupported XML entity reference &${entity};.`,
      };
    }
    i = semi + 1;
  }
  return { ok: true, value: out };
}

function parseXmlDocument(input: string): XmlParseResult {
  const xml = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const len = xml.length;
  let pos = 0;
  let nodeCount = 0;
  let root: XmlElement | null = null;
  const stack: XmlElement[] = [];

  const skipWhitespace = (): void => {
    while (pos < len && isWhitespace(xml[pos] ?? "")) {
      pos += 1;
    }
  };

  const readName = (): string | null => {
    const start = pos;
    if (pos >= len || !isNameStart(xml[pos] ?? "")) {
      return null;
    }
    pos += 1;
    while (pos < len && isNameChar(xml[pos] ?? "")) {
      pos += 1;
    }
    return xml.slice(start, pos);
  };

  while (pos < len) {
    const lt = xml.indexOf("<", pos);
    if (lt === -1) {
      const tail = xml.slice(pos);
      if (stack.length === 0) {
        if (tail.trim().length > 0) {
          return {
            ok: false,
            code: "malformed_xml",
            message: "Unexpected character content outside root element.",
          };
        }
        break;
      }
      return {
        ok: false,
        code: "malformed_xml",
        message: "Unexpected end of XML before closing tag.",
      };
    }

    if (lt > pos) {
      const textSegment = xml.slice(pos, lt);
      if (stack.length > 0) {
        const decoded = decodeXmlEntities(textSegment);
        if (!decoded.ok) {
          return {
            ok: false,
            code: decoded.message.includes("Unsupported XML entity")
              ? "unsafe_xml"
              : "malformed_xml",
            message: decoded.message,
          };
        }
        const current = stack[stack.length - 1];
        if (current) {
          current.textParts.push(decoded.value);
        }
      } else if (textSegment.trim().length > 0) {
        return {
          ok: false,
          code: "malformed_xml",
          message: "Unexpected text outside root XML element.",
        };
      }
    }

    pos = lt;
    if (xml.startsWith("<!--", pos)) {
      const end = xml.indexOf("-->", pos + 4);
      if (end === -1) {
        return {
          ok: false,
          code: "malformed_xml",
          message: "Unterminated XML comment.",
        };
      }
      pos = end + 3;
      continue;
    }

    if (xml.startsWith("<![CDATA[", pos)) {
      if (stack.length === 0) {
        return {
          ok: false,
          code: "malformed_xml",
          message: "CDATA section outside root element.",
        };
      }
      const end = xml.indexOf("]]>", pos + 9);
      if (end === -1) {
        return {
          ok: false,
          code: "malformed_xml",
          message: "Unterminated CDATA section.",
        };
      }
      const current = stack[stack.length - 1];
      if (current) {
        current.textParts.push(xml.slice(pos + 9, end));
      }
      pos = end + 3;
      continue;
    }

    if (xml.startsWith("<?", pos)) {
      const end = xml.indexOf("?>", pos + 2);
      if (end === -1) {
        return {
          ok: false,
          code: "malformed_xml",
          message: "Unterminated XML processing instruction.",
        };
      }
      pos = end + 2;
      continue;
    }

    if (xml.startsWith("<!", pos)) {
      return {
        ok: false,
        code: "unsafe_xml",
        message: "Disallowed XML declaration construct.",
      };
    }

    if (xml.startsWith("</", pos)) {
      pos += 2;
      const closeName = readName();
      if (!closeName) {
        return {
          ok: false,
          code: "malformed_xml",
          message: "Malformed closing XML tag.",
        };
      }
      skipWhitespace();
      if (xml[pos] !== ">") {
        return {
          ok: false,
          code: "malformed_xml",
          message: `Expected '>' in closing tag </${closeName}>.`,
        };
      }
      pos += 1;
      const open = stack.pop();
      if (!open || open.rawName !== closeName) {
        return {
          ok: false,
          code: "malformed_xml",
          message: `Mismatched closing tag </${closeName}>.`,
        };
      }
      continue;
    }

    // Opening tag
    pos += 1;
    const tagName = readName();
    if (!tagName) {
      return {
        ok: false,
        code: "malformed_xml",
        message: "Malformed opening XML tag.",
      };
    }

    nodeCount += 1;
    if (nodeCount > MAX_XML_NODES) {
      return {
        ok: false,
        code: "unsafe_xml",
        message: "XML document exceeds maximum element count.",
      };
    }
    if (stack.length >= MAX_XML_DEPTH) {
      return {
        ok: false,
        code: "unsafe_xml",
        message: "XML document exceeds maximum nesting depth.",
      };
    }

    const attrs = new Map<string, string>();
    let selfClosing = false;

    while (pos < len) {
      skipWhitespace();
      if (xml.startsWith("/>", pos)) {
        selfClosing = true;
        pos += 2;
        break;
      }
      if (xml[pos] === ">") {
        pos += 1;
        break;
      }
      const attrName = readName();
      if (!attrName) {
        return {
          ok: false,
          code: "malformed_xml",
          message: `Malformed attribute on <${tagName}>.`,
        };
      }
      skipWhitespace();
      if (xml[pos] !== "=") {
        return {
          ok: false,
          code: "malformed_xml",
          message: `Expected '=' after attribute ${attrName}.`,
        };
      }
      pos += 1;
      skipWhitespace();
      const quote = xml[pos];
      if (quote !== '"' && quote !== "'") {
        return {
          ok: false,
          code: "malformed_xml",
          message: `Expected quoted value for attribute ${attrName}.`,
        };
      }
      pos += 1;
      const valueEnd = xml.indexOf(quote, pos);
      if (valueEnd === -1) {
        return {
          ok: false,
          code: "malformed_xml",
          message: `Unterminated attribute value for ${attrName}.`,
        };
      }
      const decodedAttr = decodeXmlEntities(xml.slice(pos, valueEnd));
      if (!decodedAttr.ok) {
        return {
          ok: false,
          code: decodedAttr.message.includes("Unsupported XML entity")
            ? "unsafe_xml"
            : "malformed_xml",
          message: decodedAttr.message,
        };
      }
      attrs.set(localNameOf(attrName), decodedAttr.value);
      pos = valueEnd + 1;
    }

    const element: XmlElement = {
      rawName: tagName,
      localName: localNameOf(tagName),
      attrs,
      children: [],
      textParts: [],
    };

    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(element);
    } else if (root) {
      return {
        ok: false,
        code: "malformed_xml",
        message: "Multiple root XML elements are not allowed.",
      };
    } else {
      root = element;
    }

    if (!selfClosing) {
      stack.push(element);
    }
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    return {
      ok: false,
      code: "malformed_xml",
      message: `Unclosed XML element <${unclosed?.rawName ?? "unknown"}>.`,
    };
  }
  if (!root) {
    return {
      ok: false,
      code: "malformed_xml",
      message: "XML document has no root element.",
    };
  }
  return { ok: true, root };
}

function childOf(
  node: XmlElement | undefined,
  name: string,
): XmlElement | undefined {
  return node?.children.find((child) => child.localName === name);
}

function childrenOf(node: XmlElement | undefined, name: string): XmlElement[] {
  return node ? node.children.filter((child) => child.localName === name) : [];
}

function pathOf(
  node: XmlElement | undefined,
  ...names: string[]
): XmlElement | undefined {
  let current = node;
  for (const name of names) {
    current = childOf(current, name);
    if (!current) {
      return undefined;
    }
  }
  return current;
}

function textOf(node: XmlElement | undefined): string | null {
  if (!node) {
    return null;
  }
  const value = node.textParts.join("").trim();
  return value.length > 0 ? value : null;
}

function cleanId(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const compacted = value.replace(/[\s]+/gu, "").toUpperCase();
  return compacted.length > 0 ? compacted : null;
}

function parseIsoDate(
  raw: string | null,
  fieldLabel: string,
  issues: InboundUblValidationIssue[],
): string | null {
  if (!raw) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(raw);
  if (!match) {
    issues.push({
      code: "invalid_date",
      message: `Invalid ISO date for ${fieldLabel}: ${raw}`,
    });
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    issues.push({
      code: "invalid_date",
      message: `Calendar date out of range for ${fieldLabel}: ${raw}`,
    });
    return null;
  }
  return raw;
}

/**
 * Parses a decimal monetary string into exact integer cents using string arithmetic
 * (avoids IEEE-754 float drift). Rounds half-away-from-zero when more than 2 decimal
 * places are present.
 */
export function parseExactCents(raw: string | null): number | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/u.exec(trimmed);
  if (!match) {
    return null;
  }
  const sign = match[1] === "-" ? -1 : 1;
  const wholePart = match[2] ?? "0";
  const fracPart = match[3] ?? "";
  if (wholePart.length > 13) {
    return null;
  }
  const whole = Number(wholePart);
  const firstTwo = Number(fracPart.slice(0, 2).padEnd(2, "0"));
  const thirdDigit = fracPart.length > 2 ? Number(fracPart[2]) : 0;
  const carry = thirdDigit >= 5 ? 1 : 0;
  const absCents = whole * 100 + firstTwo + carry;
  if (!Number.isSafeInteger(absCents)) {
    return null;
  }
  return absCents === 0 ? 0 : sign * absCents;
}

function parseFiniteDecimal(raw: string | null): number | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!/^[+-]?\d+(?:\.\d+)?$/u.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function centsToNumber(centsValue: number): number {
  return centsValue / 100;
}

function parseParty(partyNode: XmlElement | undefined): InboundUblParty {
  const endpointNode = childOf(partyNode, "EndpointID");
  const legalEntity = childOf(partyNode, "PartyLegalEntity");
  const partyName = childOf(partyNode, "PartyName");
  const address = childOf(partyNode, "PostalAddress");
  const contact = childOf(partyNode, "Contact");

  let vatNumber: string | null = null;
  let taxId: string | null = null;
  for (const taxSchemeWrapper of childrenOf(partyNode, "PartyTaxScheme")) {
    const companyId = textOf(childOf(taxSchemeWrapper, "CompanyID"));
    const schemeId =
      textOf(pathOf(taxSchemeWrapper, "TaxScheme", "ID"))?.toUpperCase() ??
      null;
    if (!companyId) {
      continue;
    }
    if (schemeId === "VAT") {
      vatNumber = cleanId(companyId);
    } else if (schemeId === "FC" || schemeId === "TAX") {
      taxId = companyId.trim();
    } else if (
      !vatNumber &&
      /^[A-Z]{2}[A-Z0-9]{4,14}$/u.test(cleanId(companyId) ?? "")
    ) {
      vatNumber = cleanId(companyId);
    } else if (!taxId) {
      taxId = companyId.trim();
    }
  }

  return {
    name:
      textOf(childOf(legalEntity, "RegistrationName")) ??
      textOf(childOf(partyName, "Name")),
    vatNumber,
    taxId,
    registrationNumber: textOf(childOf(legalEntity, "CompanyID")),
    endpointId: textOf(endpointNode),
    endpointScheme: endpointNode?.attrs.get("schemeID") ?? null,
    country:
      textOf(pathOf(address, "Country", "IdentificationCode"))?.toUpperCase() ??
      null,
    addressLine1: textOf(childOf(address, "StreetName")),
    addressLine2: textOf(childOf(address, "AdditionalStreetName")),
    city: textOf(childOf(address, "CityName")),
    postalCode: textOf(childOf(address, "PostalZone")),
    email: textOf(childOf(contact, "ElectronicMail")),
    phone: textOf(childOf(contact, "Telephone")),
  };
}

function parseMonetaryField(
  node: XmlElement | undefined,
  fieldLabel: string,
  issues: InboundUblValidationIssue[],
): { amount: number | null; cents: number | null } {
  const raw = textOf(node);
  if (raw === null) {
    return { amount: null, cents: null };
  }
  const cents = parseExactCents(raw);
  if (cents === null) {
    issues.push({
      code: "invalid_amount",
      message: `Invalid monetary amount for ${fieldLabel}: ${raw}`,
    });
    return { amount: null, cents: null };
  }
  return { amount: centsToNumber(cents), cents };
}

function roundHalfAwayFromZero(numerator: number, denominator: number): number {
  const sign = numerator < 0 ? -1 : 1;
  return (
    sign * Math.floor((Math.abs(numerator) + denominator / 2) / denominator)
  );
}

/**
 * Parses an inbound UBL 2.1 `<Invoice>` or `<CreditNote>` XML document safely.
 */
export function parseInboundUblXml(xml: string): ParseInboundUblResult {
  if (typeof xml !== "string" || xml.trim().length === 0) {
    return {
      ok: false,
      code: "empty_input",
      message: "UBL XML input is empty.",
    };
  }
  if (utf8ByteLength(xml) > MAX_INBOUND_UBL_BYTES) {
    return {
      ok: false,
      code: "payload_too_large",
      message: `UBL XML exceeds maximum size of ${MAX_INBOUND_UBL_BYTES} bytes.`,
    };
  }
  if (xml.includes("\u0000") || UNSAFE_XML_PATTERN.test(xml)) {
    return {
      ok: false,
      code: "unsafe_xml",
      message:
        "XML contains forbidden DOCTYPE, ENTITY, xml-stylesheet, or null byte constructs.",
    };
  }

  const parsed = parseXmlDocument(xml);
  if (!parsed.ok) {
    return parsed;
  }

  const { root } = parsed;
  let documentType: InboundUblDocumentType;
  if (root.localName === "Invoice") {
    documentType = "INVOICE";
  } else if (root.localName === "CreditNote") {
    documentType = "CREDIT_NOTE";
  } else {
    return {
      ok: false,
      code: "unsupported_root",
      message: `Unsupported UBL root element <${root.localName}>. Expected Invoice or CreditNote.`,
    };
  }

  const isCredit = documentType === "CREDIT_NOTE";
  const issues: InboundUblValidationIssue[] = [];

  const customizationId = textOf(childOf(root, "CustomizationID"));
  const profileId = textOf(childOf(root, "ProfileID"));
  const typeCode = textOf(
    childOf(root, isCredit ? "CreditNoteTypeCode" : "InvoiceTypeCode"),
  );
  const documentNumber = textOf(childOf(root, "ID"));
  const issueDate = parseIsoDate(
    textOf(childOf(root, "IssueDate")),
    "IssueDate",
    issues,
  );
  const dueDate = parseIsoDate(
    textOf(childOf(root, "DueDate")) ??
      textOf(pathOf(root, "PaymentMeans", "PaymentDueDate")),
    "DueDate",
    issues,
  );
  const taxPointDate = parseIsoDate(
    textOf(childOf(root, "TaxPointDate")) ??
      textOf(pathOf(root, "Delivery", "ActualDeliveryDate")),
    "TaxPointDate",
    issues,
  );

  const monetaryTotalNode = childOf(root, "LegalMonetaryTotal");
  const payableNode = childOf(monetaryTotalNode, "PayableAmount");
  const rawCurrency =
    textOf(childOf(root, "DocumentCurrencyCode")) ??
    payableNode?.attrs.get("currencyID") ??
    null;
  const currency = rawCurrency ? rawCurrency.trim().toUpperCase() : null;
  const buyerReference = textOf(childOf(root, "BuyerReference"));

  const invoiceDocRef = pathOf(
    root,
    "BillingReference",
    "InvoiceDocumentReference",
  );
  const refNumber = textOf(childOf(invoiceDocRef, "ID"));
  const billingReference = refNumber
    ? {
        number: refNumber,
        issueDate: parseIsoDate(
          textOf(childOf(invoiceDocRef, "IssueDate")),
          "BillingReference/IssueDate",
          issues,
        ),
      }
    : null;

  const notes = childrenOf(root, "Note")
    .map((n) => textOf(n))
    .filter((value): value is string => value !== null);

  const supplier = parseParty(pathOf(root, "AccountingSupplierParty", "Party"));
  const customer = parseParty(pathOf(root, "AccountingCustomerParty", "Party"));

  const paymentMeansNodes = childrenOf(root, "PaymentMeans");
  const primaryPaymentMeans =
    paymentMeansNodes.find((pm) =>
      Boolean(pathOf(pm, "PayeeFinancialAccount", "ID")),
    ) ?? paymentMeansNodes[0];
  const paymentMeans: InboundUblPaymentMeans = {
    paymentMeansCode: textOf(childOf(primaryPaymentMeans, "PaymentMeansCode")),
    paymentId: textOf(childOf(primaryPaymentMeans, "PaymentID")),
    iban: cleanId(
      textOf(pathOf(primaryPaymentMeans, "PayeeFinancialAccount", "ID")),
    ),
    bic: cleanId(
      textOf(
        pathOf(
          primaryPaymentMeans,
          "PayeeFinancialAccount",
          "FinancialInstitutionBranch",
          "ID",
        ),
      ),
    ),
  };

  // Document-currency TaxTotal (EN 16931 may carry a second TaxTotal in tax accounting currency)
  const taxTotalNodes = childrenOf(root, "TaxTotal");
  const documentTaxTotal =
    taxTotalNodes.find((tt) => {
      const amountNode = childOf(tt, "TaxAmount");
      const attrCurrency = amountNode?.attrs
        .get("currencyID")
        ?.trim()
        .toUpperCase();
      return !currency || !attrCurrency || attrCurrency === currency;
    }) ?? taxTotalNodes[0];

  const taxAmountParsed = parseMonetaryField(
    childOf(documentTaxTotal, "TaxAmount"),
    "TaxTotal/TaxAmount",
    issues,
  );

  const taxSubtotals: InboundUblTaxSubtotal[] = [];
  for (const sub of childrenOf(documentTaxTotal, "TaxSubtotal")) {
    const taxable = parseMonetaryField(
      childOf(sub, "TaxableAmount"),
      "TaxSubtotal/TaxableAmount",
      issues,
    );
    const subTax = parseMonetaryField(
      childOf(sub, "TaxAmount"),
      "TaxSubtotal/TaxAmount",
      issues,
    );
    const catNode = childOf(sub, "TaxCategory");
    const vatCategory = textOf(childOf(catNode, "ID"))?.toUpperCase() ?? null;
    const rawPercent = textOf(childOf(catNode, "Percent"));
    const taxRatePercent =
      rawPercent !== null
        ? parseFiniteDecimal(rawPercent)
        : vatCategory === "O"
          ? 0
          : null;
    if (taxable.cents !== null && subTax.cents !== null) {
      taxSubtotals.push({
        taxableAmount: taxable.amount ?? 0,
        taxableCents: taxable.cents,
        taxAmount: subTax.amount ?? 0,
        taxCents: subTax.cents,
        vatCategory,
        taxRatePercent,
        exemptionReasonCode: textOf(childOf(catNode, "TaxExemptionReasonCode")),
        exemptionReason: textOf(childOf(catNode, "TaxExemptionReason")),
      });
    }
  }

  const lineExtension = parseMonetaryField(
    childOf(monetaryTotalNode, "LineExtensionAmount"),
    "LegalMonetaryTotal/LineExtensionAmount",
    issues,
  );
  const allowanceTotal = parseMonetaryField(
    childOf(monetaryTotalNode, "AllowanceTotalAmount"),
    "LegalMonetaryTotal/AllowanceTotalAmount",
    issues,
  );
  const chargeTotal = parseMonetaryField(
    childOf(monetaryTotalNode, "ChargeTotalAmount"),
    "LegalMonetaryTotal/ChargeTotalAmount",
    issues,
  );
  const prepaid = parseMonetaryField(
    childOf(monetaryTotalNode, "PrepaidAmount"),
    "LegalMonetaryTotal/PrepaidAmount",
    issues,
  );
  const taxExclusive = parseMonetaryField(
    childOf(monetaryTotalNode, "TaxExclusiveAmount"),
    "LegalMonetaryTotal/TaxExclusiveAmount",
    issues,
  );
  const taxInclusive = parseMonetaryField(
    childOf(monetaryTotalNode, "TaxInclusiveAmount"),
    "LegalMonetaryTotal/TaxInclusiveAmount",
    issues,
  );
  const payable = parseMonetaryField(
    payableNode,
    "LegalMonetaryTotal/PayableAmount",
    issues,
  );

  const lineTag = isCredit ? "CreditNoteLine" : "InvoiceLine";
  const quantityTag = isCredit ? "CreditedQuantity" : "InvoicedQuantity";
  const lineNodes = childrenOf(root, lineTag);
  const lines: InboundUblLine[] = [];

  for (const [index, lineNode] of lineNodes.entries()) {
    const lineId = textOf(childOf(lineNode, "ID"));
    const qtyNode = childOf(lineNode, quantityTag);
    const parsedQty = parseFiniteDecimal(textOf(qtyNode));
    const quantity = parsedQty ?? 1;
    const unitCode = qtyNode?.attrs.get("unitCode") ?? null;

    const lineNet = parseMonetaryField(
      childOf(lineNode, "LineExtensionAmount"),
      `${lineTag}[${index + 1}]/LineExtensionAmount`,
      issues,
    );
    const lineNetCents = lineNet.cents ?? 0;

    const itemNode = childOf(lineNode, "Item");
    const itemName = textOf(childOf(itemNode, "Name"));
    const itemDescription = textOf(childOf(itemNode, "Description"));
    const description =
      itemName && itemDescription && itemName !== itemDescription
        ? `${itemName} — ${itemDescription}`
        : (itemName ??
          itemDescription ??
          `Line ${lineId ?? String(index + 1)}`);

    const classifiedTax = childOf(itemNode, "ClassifiedTaxCategory");
    const vatCategory =
      textOf(childOf(classifiedTax, "ID"))?.toUpperCase() ?? null;
    const rawPercent = textOf(childOf(classifiedTax, "Percent"));
    const parsedPercent =
      rawPercent !== null ? parseFiniteDecimal(rawPercent) : null;
    const taxRatePercent = parsedPercent ?? 0;
    const taxRate = Math.round(taxRatePercent * 100) / 10_000;

    const priceNode = childOf(lineNode, "Price");
    const rawPriceAmount = parseFiniteDecimal(
      textOf(childOf(priceNode, "PriceAmount")),
    );
    const baseQuantity = parseFiniteDecimal(
      textOf(childOf(priceNode, "BaseQuantity")),
    );
    const effectivePrice =
      rawPriceAmount !== null
        ? baseQuantity && baseQuantity > 0 && baseQuantity !== 1
          ? rawPriceAmount / baseQuantity
          : rawPriceAmount
        : quantity !== 0
          ? centsToNumber(lineNetCents) / quantity
          : 0;

    // Optional per-line TaxTotal/TaxAmount if provided by sender; else exact integer-cent rate calculation.
    const explicitLineTax = parseExactCents(
      textOf(pathOf(lineNode, "TaxTotal", "TaxAmount")),
    );
    const rateBasisPoints = Math.round(taxRatePercent * 100);
    const lineTaxCents =
      explicitLineTax !== null
        ? explicitLineTax
        : roundHalfAwayFromZero(lineNetCents * rateBasisPoints, 10_000);
    const lineTotalCents = lineNetCents + lineTaxCents;

    // Check line quantity * price vs declared net (allow 1 cent rounding tolerance on unit price)
    if (rawPriceAmount !== null && parsedQty !== null) {
      const expectedNetCents = Math.round(quantity * effectivePrice * 100);
      if (Math.abs(expectedNetCents - lineNetCents) > 1) {
        issues.push({
          code: "line_price_mismatch",
          message: `Line ${lineId ?? String(index + 1)} quantity × unit price (${centsToNumber(expectedNetCents).toFixed(2)}) differs from LineExtensionAmount (${centsToNumber(lineNetCents).toFixed(2)}).`,
          expectedCents: expectedNetCents,
          actualCents: lineNetCents,
        });
      }
    }

    lines.push({
      lineId,
      description,
      quantity,
      unitCode,
      unitPrice: Math.round(effectivePrice * 10_000) / 10_000,
      lineExtensionAmount: centsToNumber(lineNetCents),
      lineExtensionCents: lineNetCents,
      taxRate,
      taxRatePercent,
      taxAmount: centsToNumber(lineTaxCents),
      taxCents: lineTaxCents,
      lineTotal: centsToNumber(lineTotalCents),
      lineTotalCents,
      vatCategory,
    });
  }

  if (lines.length === 0) {
    issues.push({
      code: "missing_lines",
      message: `UBL ${documentType} contains no ${lineTag} entries.`,
    });
  }

  const computedLinesNetCents = lines.reduce(
    (sum, line) => sum + line.lineExtensionCents,
    0,
  );
  const computedLinesTaxCents = lines.reduce(
    (sum, line) => sum + line.taxCents,
    0,
  );
  const computedLinesGrossCents = computedLinesNetCents + computedLinesTaxCents;

  // Exact integer-cent validations (never silently overwrite declared values!)
  if (
    lineExtension.cents !== null &&
    lines.length > 0 &&
    computedLinesNetCents !== lineExtension.cents
  ) {
    issues.push({
      code: "line_sum_mismatch",
      message: `Sum of line net amounts (${centsToNumber(computedLinesNetCents).toFixed(2)}) does not match LineExtensionAmount (${centsToNumber(lineExtension.cents).toFixed(2)}).`,
      expectedCents: computedLinesNetCents,
      actualCents: lineExtension.cents,
    });
  }

  const expectedTaxExclusiveCents =
    computedLinesNetCents -
    (allowanceTotal.cents ?? 0) +
    (chargeTotal.cents ?? 0);
  if (
    taxExclusive.cents !== null &&
    lines.length > 0 &&
    expectedTaxExclusiveCents !== taxExclusive.cents
  ) {
    issues.push({
      code: "line_sum_mismatch",
      message: `Net line sum adjusted for allowances/charges (${centsToNumber(expectedTaxExclusiveCents).toFixed(2)}) does not match TaxExclusiveAmount (${centsToNumber(taxExclusive.cents).toFixed(2)}).`,
      expectedCents: expectedTaxExclusiveCents,
      actualCents: taxExclusive.cents,
    });
  }

  if (
    taxExclusive.cents !== null &&
    taxAmountParsed.cents !== null &&
    taxInclusive.cents !== null &&
    taxExclusive.cents + taxAmountParsed.cents !== taxInclusive.cents
  ) {
    const expectedInclusive = taxExclusive.cents + taxAmountParsed.cents;
    issues.push({
      code: "tax_total_mismatch",
      message: `TaxExclusiveAmount + TaxAmount (${centsToNumber(expectedInclusive).toFixed(2)}) does not match TaxInclusiveAmount (${centsToNumber(taxInclusive.cents).toFixed(2)}).`,
      expectedCents: expectedInclusive,
      actualCents: taxInclusive.cents,
    });
  }

  if (
    taxInclusive.cents !== null &&
    payable.cents !== null &&
    taxInclusive.cents - (prepaid.cents ?? 0) !== payable.cents
  ) {
    const expectedPayable = taxInclusive.cents - (prepaid.cents ?? 0);
    issues.push({
      code: "payable_total_mismatch",
      message: `TaxInclusiveAmount - PrepaidAmount (${centsToNumber(expectedPayable).toFixed(2)}) does not match PayableAmount (${centsToNumber(payable.cents).toFixed(2)}).`,
      expectedCents: expectedPayable,
      actualCents: payable.cents,
    });
  }

  if (taxSubtotals.length > 0) {
    const subtotalTaxCents = taxSubtotals.reduce(
      (sum, sub) => sum + sub.taxCents,
      0,
    );
    const subtotalTaxableCents = taxSubtotals.reduce(
      (sum, sub) => sum + sub.taxableCents,
      0,
    );
    if (
      taxAmountParsed.cents !== null &&
      subtotalTaxCents !== taxAmountParsed.cents
    ) {
      issues.push({
        code: "tax_subtotal_mismatch",
        message: `Sum of TaxSubtotal/TaxAmount (${centsToNumber(subtotalTaxCents).toFixed(2)}) does not match TaxTotal/TaxAmount (${centsToNumber(taxAmountParsed.cents).toFixed(2)}).`,
        expectedCents: subtotalTaxCents,
        actualCents: taxAmountParsed.cents,
      });
    }
    if (
      taxExclusive.cents !== null &&
      subtotalTaxableCents !== taxExclusive.cents
    ) {
      issues.push({
        code: "tax_subtotal_mismatch",
        message: `Sum of TaxSubtotal/TaxableAmount (${centsToNumber(subtotalTaxableCents).toFixed(2)}) does not match TaxExclusiveAmount (${centsToNumber(taxExclusive.cents).toFixed(2)}).`,
        expectedCents: subtotalTaxableCents,
        actualCents: taxExclusive.cents,
      });
    }
  }

  const totals: InboundUblTotals = {
    lineExtensionAmount: lineExtension.amount,
    lineExtensionCents: lineExtension.cents,
    allowanceTotalAmount: allowanceTotal.amount,
    allowanceTotalCents: allowanceTotal.cents,
    chargeTotalAmount: chargeTotal.amount,
    chargeTotalCents: chargeTotal.cents,
    prepaidAmount: prepaid.amount,
    prepaidCents: prepaid.cents,
    taxExclusiveAmount: taxExclusive.amount,
    taxExclusiveCents: taxExclusive.cents,
    taxAmount: taxAmountParsed.amount,
    taxCents: taxAmountParsed.cents,
    taxInclusiveAmount: taxInclusive.amount,
    taxInclusiveCents: taxInclusive.cents,
    payableAmount: payable.amount,
    payableCents: payable.cents,
    computedLinesNetCents,
    computedLinesTaxCents,
    computedLinesGrossCents,
  };

  return {
    ok: true,
    document: {
      documentType,
      customizationId,
      profileId,
      typeCode,
      documentNumber,
      issueDate,
      dueDate,
      taxPointDate,
      currency,
      buyerReference,
      billingReference,
      notes,
      supplier,
      customer,
      paymentMeans,
      taxSubtotals,
      totals,
      lines,
      validationIssues: issues,
      isReconciled: issues.length === 0,
    },
  };
}
