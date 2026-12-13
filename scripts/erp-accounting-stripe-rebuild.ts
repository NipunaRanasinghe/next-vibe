/**
 * Accounting runner modes for the 2026 customer-invoice cleanup.
 *
 * --rebuild-stripe-payments: paid live Stripe invoices of the window without
 *   a payment transaction get one (ledger only: no credits, no commission),
 *   so the normal runner pass can post them (late-issue invoice range).
 * --annotate-invoices: accounting sales records paid in the window get their
 *   legal snapshot (supply date = payment day, issue date = record creation
 *   day) and, for Stripe subscription payments, the marker that Stripe issued
 *   the invoice (record keeps its number, is never delivered).
 * --void-checkout-drafts: unnumbered checkout drafts created in the window
 *   become VOID: paid ones point at their numbered invoice (supersededBy),
 *   abandoned ones are closed.
 *
 * --redate-invoices: every provider payment gets exactly one invoice dated
 *   on the payment day (Whop sales/refunds get theirs), Stripe subscription
 *   records carry Stripe's number, our range is renumbered in invoice-date
 *   order (payment/accounting/invoice-redate.ts). Prints the old -> new
 *   mapping; keep the preview output with the pre-run backup.
 *
 * All preview without writing and print a digest; the apply run needs the
 * same digest and the verified pre-write backup from the wrapper.
 */

import { createHash } from "node:crypto";

import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  applyInvoiceAnnotations,
  planInvoiceAnnotations,
} from "@/payment/accounting/invoice-annotations";
import {
  applyInvoiceRedate,
  planInvoiceRedate,
} from "@/payment/accounting/invoice-redate";
import {
  applyCheckoutDraftCleanup,
  planCheckoutDraftCleanup,
} from "@/payment/invoice/checkout-drafts";
import {
  applyStripePaymentRebuild,
  planStripePaymentRebuild,
} from "@/payment/renewal/rebuild";

import { verifiedBackupPrimary } from "./erp-accounting-primary";

function window(
  fromDay: string,
  throughDay: string,
): { from: Date; until: Date } {
  const from = new Date(fromDay);
  const until = new Date(throughDay);
  until.setUTCDate(until.getUTCDate() + 1);
  return { from, until };
}

type PrintValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly PrintValue[]
  | { readonly [key: string]: PrintValue };

function print(value: PrintValue): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

async function approved(
  companyId: string,
  digest: string,
  approvedDigest: string | undefined,
): Promise<boolean | undefined> {
  if (!approvedDigest) {
    return undefined;
  }
  if (
    approvedDigest !== digest ||
    !(await verifiedBackupPrimary(db, companyId))
  ) {
    process.stderr.write(
      "Apply requires the reviewed plan for this run and a verified pre-write backup.\n",
    );
    return false;
  }
  return true;
}

export async function rebuildStripePayments(
  companyId: string,
  fromDay: string,
  throughDay: string,
  approvedDigest: string | undefined,
  logger: EndpointLogger,
): Promise<number> {
  const { from, until } = window(fromDay, throughDay);
  const plan = await planStripePaymentRebuild(from, until);
  const totals: Record<string, number> = {};
  for (const candidate of plan.candidates) {
    totals[candidate.currency] =
      (totals[candidate.currency] ?? 0) + candidate.amountPaidMinor;
  }
  const digest = createHash("sha256")
    .update(JSON.stringify([companyId, fromDay, throughDay, plan.candidates]))
    .digest("hex");
  print({
    mode: "rebuild-stripe-payments",
    companyId,
    fromDay,
    throughDay,
    digest,
    candidates: plan.candidates.length,
    blocked: plan.candidates.filter((candidate) => candidate.blocked).length,
    counts: plan.counts,
    totalsMinor: totals,
  });
  const go = await approved(companyId, digest, approvedDigest);
  if (go === undefined) {
    return 0;
  }
  if (!go) {
    return 2;
  }
  const result = await applyStripePaymentRebuild(plan, logger, defaultLocale);
  print({ applied: { ...result } });
  return result.failed > 0 ? 1 : 0;
}

export async function voidCheckoutDrafts(
  companyId: string,
  fromDay: string,
  throughDay: string,
  approvedDigest: string | undefined,
): Promise<number> {
  const { from, until } = window(fromDay, throughDay);
  const now = new Date();
  const full = await planCheckoutDraftCleanup(db, now);
  const inWindow = <T extends { createdAt: Date }>(rows: T[]): T[] =>
    rows.filter((row) => row.createdAt >= from && row.createdAt < until);
  const plan = {
    superseded: inWindow(full.superseded),
    abandoned: inWindow(full.abandoned),
  };
  const byMonth: Record<string, number> = {};
  for (const [kind, rows] of Object.entries(plan)) {
    for (const row of rows) {
      const key = `${row.createdAt.toISOString().slice(0, 7)}/${kind}`;
      byMonth[key] = (byMonth[key] ?? 0) + 1;
    }
  }
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        companyId,
        fromDay,
        throughDay,
        plan.superseded.map((row) => [row.draftId, row.invoiceId]),
        plan.abandoned.map((row) => row.draftId),
      ]),
    )
    .digest("hex");
  print({
    mode: "void-checkout-drafts",
    companyId,
    fromDay,
    throughDay,
    digest,
    superseded: plan.superseded.length,
    abandoned: plan.abandoned.length,
    leftOpen: full.open,
    leftPaidNotInvoiced: full.paidNotInvoiced,
    counts: byMonth,
  });
  const go = await approved(companyId, digest, approvedDigest);
  if (go === undefined) {
    return 0;
  }
  if (!go) {
    return 2;
  }
  const result = await db.transaction((tx) =>
    applyCheckoutDraftCleanup(tx, plan, now),
  );
  print({ applied: result });
  return result.superseded === plan.superseded.length &&
    result.abandoned === plan.abandoned.length
    ? 0
    : 1;
}

export async function annotateInvoices(
  companyId: string,
  fromDay: string,
  throughDay: string,
  approvedDigest: string | undefined,
): Promise<number> {
  const { from, until } = window(fromDay, throughDay);
  const plan = await planInvoiceAnnotations(db, companyId, from, until);
  const byMonth: Record<string, number> = {};
  for (const entry of plan) {
    const key = `${entry.supplyDay.slice(0, 7)}/${entry.addSnapshot ? "supplyDate" : "-"}/${
      entry.providerIssued
        ? entry.providerIssued.providerInvoiceNumber
          ? "stripeIssued"
          : "stripeIssuedWithoutNumber"
        : "own"
    }`;
    byMonth[key] = (byMonth[key] ?? 0) + 1;
  }
  const digest = createHash("sha256")
    .update(JSON.stringify([companyId, fromDay, throughDay, plan]))
    .digest("hex");
  print({
    mode: "annotate-invoices",
    companyId,
    fromDay,
    throughDay,
    digest,
    records: plan.length,
    supplyDates: plan.filter((entry) => entry.addSnapshot).length,
    stripeIssued: plan.filter((entry) => entry.providerIssued).length,
    counts: byMonth,
  });
  const go = await approved(companyId, digest, approvedDigest);
  if (go === undefined) {
    return 0;
  }
  if (!go) {
    return 2;
  }
  const changed = await db.transaction((tx) =>
    applyInvoiceAnnotations(tx, companyId, plan, defaultLocale),
  );
  print({ applied: { changed } });
  return changed === plan.length ? 0 : 1;
}

export async function redateInvoices(
  companyId: string,
  fromDay: string,
  throughDay: string,
  approvedDigest: string | undefined,
): Promise<number> {
  const { from, until } = window(fromDay, throughDay);
  const plan = await planInvoiceRedate(db, companyId, from, until);
  if (!plan) {
    process.stderr.write("Unknown company.\n");
    return 2;
  }
  const before: Record<string, number> = {};
  const after: Record<string, number> = {};
  for (const doc of plan.documents) {
    const range = doc.kind === "providerIssued" ? "stripe" : "own";
    if (doc.oldDate) {
      const key = `${doc.oldDate.slice(0, 7)}/${range}`;
      before[key] = (before[key] ?? 0) + 1;
    }
    const key = `${doc.newDate.slice(0, 7)}/${range}`;
    after[key] = (after[key] ?? 0) + 1;
  }
  const newByMonth: Record<string, number> = {};
  for (const doc of plan.newDocuments) {
    const key = `${doc.sourceDate.slice(0, 7)}/whop-${doc.sourceKind}`;
    newByMonth[key] = (newByMonth[key] ?? 0) + 1;
  }
  const digest = createHash("sha256")
    .update(JSON.stringify([companyId, fromDay, throughDay, plan]))
    .digest("hex");
  print({
    mode: "redate-invoices",
    companyId,
    fromDay,
    throughDay,
    digest,
    documents: plan.documents.length,
    newDocuments: plan.newDocuments.length,
    blocked: plan.blocked,
    invoiceDatesBefore: Object.fromEntries(
      Object.entries(before).toSorted(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    ),
    invoiceDatesAfter: Object.fromEntries(
      Object.entries(after).toSorted(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    ),
    newDocumentsByMonth: Object.fromEntries(
      Object.entries(newByMonth).toSorted(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0,
      ),
    ),
    mapping: plan.documents.map(
      (doc) =>
        `${doc.oldNumber ?? "(new)"} ${doc.oldDate ?? "-"} -> ${doc.newNumber} ${doc.newDate}${
          doc.key.startsWith("evidence:") ? ` ${doc.key}` : ""
        }`,
    ),
  });
  if (plan.blocked.length > 0) {
    return approvedDigest ? 2 : 0;
  }
  const go = await approved(companyId, digest, approvedDigest);
  if (go === undefined) {
    return 0;
  }
  if (!go) {
    return 2;
  }
  const result = await db.transaction(async (tx) => {
    const applied = await applyInvoiceRedate(tx, plan, defaultLocale);
    if (applied.issued !== plan.newDocuments.length) {
      tx.rollback();
    }
    return applied;
  });
  print({ applied: result });
  return 0;
}
