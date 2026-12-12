import { expect, test } from "bun:test";

import {
  cleanPdfText,
  decryptEvidence,
  encryptEvidence,
  readPdfText,
  readSupplierMail,
} from "./attachments";
import { extractSupplierDocument } from "./parser";
import { parseBillPdf } from "./pdf-text-worker";

const supplierReceipt = [
  "Invoice number: OR-DEMO-42",
  "Receipt number: RC-DEMO-42",
  "Date issued: November 25, 2026",
  "Invoice total: USD 1,240.72",
  "Total tax: USD 40.72",
].join("\n");

test("extracts the issuer invoice number, date and exact tax in native currency", () => {
  expect(extractSupplierDocument([supplierReceipt])).toEqual({
    document: {
      reference: "OR-DEMO-42",
      date: "2026-11-25",
      currency: "USD",
      grossAmount: "1240.7200",
      taxAmount: "40.7200",
    },
    issue: null,
  });
});

test("requires explicit tax and refuses ambiguous currency, dates and conflicting attachments", () => {
  expect(
    extractSupplierDocument([
      supplierReceipt.replace("Total tax: USD 40.72", ""),
    ]).issue,
  ).toBe("missingFields");
  expect(
    extractSupplierDocument([supplierReceipt.replaceAll("USD ", "$")]).issue,
  ).toBe("missingFields");
  expect(
    extractSupplierDocument([
      supplierReceipt.replace("November 25, 2026", "February 29, 2026"),
    ]).issue,
  ).toBe("missingFields");
  expect(
    extractSupplierDocument([
      supplierReceipt,
      supplierReceipt.replace("OR-DEMO-42", "OR-DEMO-43"),
    ]).issue,
  ).toBe("conflictingDocuments");
});

test("recognizes a synthetic HTML attachment without loading its remote content", async () => {
  const html = [
    "<script>document.location = 'https://example.com/not-loaded'</script>",
    "<table>",
    ...supplierReceipt.split("\n").map((line) => `<tr><td>${line}</td></tr>`),
    "</table>",
  ].join("");
  const body = [
    "From: Receipts <receipts@example.com>",
    "To: accounts@example.com",
    "Subject: Synthetic receipt",
    "MIME-Version: 1.0",
    "Content-Type: multipart/mixed; boundary=synthetic",
    "",
    "--synthetic",
    "Content-Type: text/html; charset=utf-8",
    "Content-Disposition: attachment; filename=receipt.html",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(html).toString("base64"),
    "--synthetic--",
  ].join("\r\n");
  const mail = await readSupplierMail(Buffer.from(body));
  expect(mail.sender).toBe("receipts@example.com");
  expect(mail.recipients).toEqual(["accounts@example.com"]);
  expect(mail.texts.join("")).not.toContain("not-loaded");
  expect(extractSupplierDocument(mail.texts).document?.reference).toBe(
    "OR-DEMO-42",
  );
  const sealed = encryptEvidence(
    mail.evidence,
    "namespace.validity.uid.company",
  );
  expect(sealed).not.toContain(mail.evidence[0]?.data ?? html);
  expect(decryptEvidence(sealed, "wrong.company")).toBeUndefined();
  expect(decryptEvidence(sealed, "namespace.validity.uid.company")).toEqual(
    mail.evidence,
  );
});

function syntheticPdf(pages: readonly (readonly string[])[]): Buffer {
  const kids = pages.map((_, index) => `${4 + index * 2} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pages.flatMap((lines, index) => {
      const body = [
        "BT /F1 12 Tf 50 750 Td 18 TL",
        ...lines.map((line) => `(${line}) Tj T*`),
        "ET",
      ].join("\n");
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + index * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${Buffer.byteLength(body)} >>\nstream\n${body}\nendstream`,
      ];
    }),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((value, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${index + 1} 0 obj\n${value}\nendobj\n`;
    return offset;
  });
  const start = Buffer.byteLength(pdf);
  pdf += [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    String(start),
    "%%EOF",
    "",
  ].join("\n");
  return Buffer.from(pdf);
}

test("reads native amounts from a bounded synthetic PDF attachment", async () => {
  const pdf = syntheticPdf([supplierReceipt.split("\n")]);
  const message = [
    "From: Receipts <receipts@example.com>",
    "To: accounts@example.com",
    "Subject: Synthetic PDF receipt",
    "MIME-Version: 1.0",
    "Content-Type: application/pdf",
    "Content-Disposition: attachment; filename=sample.pdf",
    "Content-Transfer-Encoding: base64",
    "",
    pdf.toString("base64"),
  ].join("\r\n");
  const mail = await readSupplierMail(Buffer.from(message));
  expect(mail.incomplete).toBe(false);
  expect(mail.evidence[0]?.kind).toBe("pdf");
  expect(extractSupplierDocument(mail.texts).document?.grossAmount).toBe(
    "1240.7200",
  );
});

test("reuses a worker and applies page and text limits to queued PDF reads", async () => {
  const pdf = syntheticPdf(
    Array.from({ length: 6 }, (_, index) => [`Fixture page ${index + 1}`]),
  );
  const original = Buffer.from(pdf);
  const partial = await readPdfText(pdf);
  expect(partial?.incomplete).toBe(true);
  expect(partial?.text).toContain("Fixture page 5");
  expect(partial?.text).not.toContain("Fixture page 6");
  const worker = globalThis.__vibeBillPdfWorker?.worker;
  expect(worker?.threadId).toBeGreaterThan(0);

  const [unreadable, capped, readable] = await Promise.all([
    readPdfText(Buffer.from("%PDF-1.4\nbroken")),
    parseBillPdf(syntheticPdf([["Fixture text limit"]]), 12),
    readPdfText(syntheticPdf([["Second valid document"]])),
  ]);
  expect(unreadable).toBeNull();
  expect(capped).toEqual({ text: "Fixture text", incomplete: true });
  expect(readable).toMatchObject({
    text: expect.stringContaining("Second valid document"),
    incomplete: false,
  });
  expect(globalThis.__vibeBillPdfWorker?.worker).toBe(worker);
  expect(pdf.equals(original)).toBe(true);
});

test("reads an invoice number whose dash the PDF draws as an unmapped glyph", () => {
  const text = cleanPdfText("Invoice number RRBMDEMO\u00000047\nTotal\t$11.45");
  expect(text).not.toContain("\u0000");
  expect(
    extractSupplierDocument(
      [`${text}\nDate of issue December 1, 2026\nTax\t$0.00`],
      "USD",
    ).document?.reference,
  ).toBe("RRBMDEMO-0047");
});

const openRouterLayout = [
  "Receipt from supplier Receipt # SYN-884",
  "Amount paid",
  "$12.30",
  "Date paid",
  "Oct 17, 2026, 2:31:35 PM",
  "Payment method",
  "Synthetic card",
  "Usage credits: $12.30",
  "Subtotal: $12.30",
  "Amount paid: $12.30",
].join("\n");

test("recognizes the redacted provider layout without inventing tax or currency", () => {
  expect(
    extractSupplierDocument([openRouterLayout], undefined, "openRouter"),
  ).toEqual({
    issue: "missingFields",
    document: null,
  });
  const result = extractSupplierDocument(
    [openRouterLayout],
    "USD",
    "openRouter",
  );
  expect(result).toEqual({
    issue: "missingFields",
    document: null,
    taxUndisclosed: true,
    noTaxShown: true,
    receipt: {
      reference: "SYN-884",
      date: "2026-10-17",
      currency: "USD",
      grossAmount: "12.3000",
    },
  });
});

test("keeps malformed or conflicting tax disclosures out of gross-only drafting", () => {
  expect(
    extractSupplierDocument(
      [`${openRouterLayout}\nTax: illegible`],
      "USD",
      "openRouter",
    ),
  ).toMatchObject({ document: null, issue: "missingFields" });
  expect(
    extractSupplierDocument(
      [`${openRouterLayout}\nTax: illegible`],
      "USD",
      "openRouter",
    ),
  ).not.toHaveProperty("taxUndisclosed");
  expect(
    extractSupplierDocument(
      [`${openRouterLayout}\nTax: $0.00\nTax: $1.00`],
      "USD",
      "openRouter",
    ),
  ).toEqual({ document: null, issue: "conflictingDocuments" });
});

test("uses explicit tax and checks the gross against the displayed subtotal", () => {
  const domestic = openRouterLayout
    .replace("Oct 17, 2026, 2:31:35 PM", "October 17, 2026 at 2:31:35 PM UTC")
    .replace("Subtotal: $12.30", "Subtotal: $10.00\nTax: $2.30");
  expect(
    extractSupplierDocument([domestic], "USD", "openRouter").document
      ?.taxAmount,
  ).toBe("2.3000");
  expect(
    extractSupplierDocument(
      [domestic.replace("Tax: $2.30", "Tax: $2.00")],
      "USD",
      "openRouter",
    ).document,
  ).toBeNull();
});

test("keeps contradictory and credit documents out of automatic drafting", () => {
  const incompleteOtherInvoice = supplierReceipt
    .replace("OR-DEMO-42", "OR-DEMO-43")
    .replace("Total tax: USD 40.72", "");
  expect(
    extractSupplierDocument([supplierReceipt, incompleteOtherInvoice]).issue,
  ).toBe("conflictingDocuments");
  expect(
    extractSupplierDocument([`${supplierReceipt}\nTotal tax: USD 45.00`]).issue,
  ).toBe("conflictingDocuments");
  expect(
    extractSupplierDocument([`Credit note\n${supplierReceipt}`]).document,
  ).toBeNull();
  expect(
    extractSupplierDocument([`${supplierReceipt}\nSubtotal: USD 1,000.00`])
      .document,
  ).toBeNull();
});

test("uses the original provider layout and drops private inline forwarding notes", async () => {
  const mail = await readSupplierMail(
    Buffer.from(
      [
        "From: forwarder@example.test",
        "To: bills@example.test",
        "Subject: Fwd: Your OpenRouter receipt",
        "Content-Type: text/plain; charset=utf-8",
        "",
        "Private forwarder note.",
        "---------- Forwarded message ---------",
        "From: OpenRouter <receipts@openrouter.ai>",
        "Subject: Your OpenRouter receipt",
        "To: recipient@example.test",
        "",
        openRouterLayout.replace(
          "Subtotal: $12.30",
          "Subtotal: $10.00\nTax: $2.30",
        ),
      ].join("\r\n"),
    ),
  );
  expect(mail.forwarded).toEqual({
    sender: "receipts@openrouter.ai",
    subject: "Your OpenRouter receipt",
  });
  expect(mail.texts.join(" ")).not.toContain("Private forwarder note.");
  expect(
    Buffer.from(mail.evidence[0]?.data ?? "", "base64").toString(),
  ).not.toContain("recipient@example.test");
  expect(
    extractSupplierDocument(mail.texts, "USD", "openRouter").document,
  ).toBeDefined();
});

test("recognizes the original sender and subject in a forwarded RFC822 attachment", async () => {
  const original = [
    "From: billing@supplier.example.test",
    "To: recipient@example.test",
    "Subject: Supplier invoice",
    "Content-Type: text/plain; charset=utf-8",
    "",
    supplierReceipt,
  ].join("\r\n");
  const mail = await readSupplierMail(
    Buffer.from(
      [
        "From: forwarder@example.test",
        "To: bills@example.test",
        "Subject: Forwarded invoice",
        "MIME-Version: 1.0",
        'Content-Type: multipart/mixed; boundary="bill-forward"',
        "",
        "--bill-forward",
        "Content-Type: text/plain",
        "",
        "Private message.",
        "--bill-forward",
        "Content-Type: message/rfc822",
        "Content-Disposition: attachment",
        "",
        original,
        "--bill-forward--",
      ].join("\r\n"),
    ),
  );
  expect(mail.forwarded).toEqual({
    sender: "billing@supplier.example.test",
    subject: "Supplier invoice",
  });
  expect(mail.texts.join(" ")).not.toContain("Private message.");
  expect(extractSupplierDocument(mail.texts).document?.reference).toBe(
    "OR-DEMO-42",
  );
});

const stripeTaxFree = [
  "Invoice number DEMO1234-0007",
  "Date of issue December 1, 2026",
  "Subtotal $25.00",
  "Total $25.00",
  "Amount due $25.00",
].join("\n");

test("flags a Stripe-style invoice whose subtotal equals the total and shows no tax", () => {
  expect(extractSupplierDocument([stripeTaxFree], "USD")).toEqual({
    issue: "missingFields",
    document: null,
    noTaxShown: true,
    receipt: {
      reference: "DEMO1234-0007",
      date: "2026-12-01",
      currency: "USD",
      grossAmount: "25.0000",
    },
  });
  const different = extractSupplierDocument(
    [stripeTaxFree.replace("Subtotal $25.00", "Subtotal $20.00")],
    "USD",
  );
  expect(different.document).toBeNull();
  expect(different.document === null && different.noTaxShown).toBeFalsy();
  const vatIncluded = extractSupplierDocument(
    [`${stripeTaxFree}\nincl. VAT 19% $3.99`],
    "USD",
  );
  expect(vatIncluded.document === null && vatIncluded.noTaxShown).toBeFalsy();
});

const stripeReceipt = [
  "Receipt from Demo Credits Receipt #1581-9548",
  "Amount paid",
  "$10.00",
  "",
  "Date paid",
  "November 29, 2026 at 3:12:12 PM EST",
  "",
  "Summary",
  "",
  "-   - Demo credits (auto-pay) : $10.00",
  "",
  "- Amount paid : $10.00",
].join("\n");

test("flags a Stripe receipt whose single summary item is the amount paid and shows no tax", () => {
  const extraction = extractSupplierDocument([stripeReceipt], "USD");
  expect(extraction.document).toBeNull();
  expect(extraction.document === null && extraction.noTaxShown).toBe(true);
  const twoItems = extractSupplierDocument(
    [
      stripeReceipt.replace(
        "- Amount paid : $10.00",
        "-   - Fee : $1.00\n- Amount paid : $10.00",
      ),
    ],
    "USD",
  );
  expect(twoItems.document === null && twoItems.noTaxShown).toBeFalsy();
});

const renewal = [
  "SUBSCRIPTION RENEWED",
  "$10.00 was successfully charged and your credits have been reset for the new billing cycle. Your access continues through November 16, 2026.",
  "Manage or cancel your subscription",
].join("\n");

test("builds a stable identity for a renewal mail without an invoice number", () => {
  const first = extractSupplierDocument(
    [renewal],
    "USD",
    undefined,
    "2026-11-16",
  );
  expect(first).toEqual({
    issue: "missingFields",
    document: null,
    noTaxShown: true,
    receipt: {
      reference: "CHG-20261116-USD1000",
      date: "2026-11-16",
      currency: "USD",
      grossAmount: "10.0000",
    },
  });
  const next = extractSupplierDocument(
    [renewal],
    "USD",
    undefined,
    "2026-12-16",
  );
  expect(next.document === null && next.receipt?.reference).toBe(
    "CHG-20261216-USD1000",
  );
  const withOrder = extractSupplierDocument(
    [`${renewal}\nOrder ID: ord_83KX2`],
    "USD",
    undefined,
    "2026-11-16",
  );
  expect(withOrder.document === null && withOrder.receipt?.reference).toBe(
    "ord_83KX2",
  );
  const undated = extractSupplierDocument([renewal], "USD");
  expect(undated.issue).toBe("missingFields");
  expect(undated.document === null && undated.receipt).toBeFalsy();
  const otherCurrency = extractSupplierDocument(
    [renewal],
    "EUR",
    undefined,
    "2026-11-16",
  );
  expect(otherCurrency.document === null && otherCurrency.receipt).toBeFalsy();
});
