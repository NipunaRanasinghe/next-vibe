/**
 * Sales order server helpers: line amounts, numbering, references, access
 * and the invoicing status. Shared by every sales order endpoint and by the
 * quotation accept flow.
 */

import "server-only";

import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { CurrenciesArr } from "next-vibe/core/i18n/core/config";
import type { TranslatedKeyType } from "next-vibe/core/i18n/core/scoped-translation";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import {
  CompanyMemberRole,
  type CompanyMemberRoleValue,
} from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { contactPartners } from "@/contacts/db";
import { warehouses } from "@/inventory/db";
import { paymentInvoices } from "@/payment/db";
import { InvoiceStatus } from "@/payment/enum";
import { calculateInvoiceLine } from "@/payment/invoice/line/amounts";
import { catalogProducts } from "@/products/db";
import { ProductType } from "@/products/enum";
import { TaxCalculator } from "@/tax/calculator";
import {
  LINE_SETTLEMENT_V1,
  supportsLineCentSettlement,
} from "@/tax/line-settlement";

import {
  salesDeliveries,
  type SalesOrder,
  salesOrderInvoices,
  salesOrderLines,
  salesOrders,
} from "../db";
import {
  SalesInvoiceStatus,
  type SalesInvoiceStatusValue,
  SalesOrderInvoiceKind,
  SalesOrderStatus,
} from "../enum";

export type SalesTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

/** Order statuses that accept deliveries and invoices. */
export const OPEN_ORDER_STATUSES: readonly string[] = [
  SalesOrderStatus.CONFIRMED,
  SalesOrderStatus.PARTIALLY_DELIVERED,
  SalesOrderStatus.DELIVERED,
];

const UNITS = 10_000;

/** Quantity or amount as integer ten-thousandths, null if not representable. */
export function toUnits(value: number): number | null {
  const units = Math.round(value * UNITS);
  return Number.isSafeInteger(units) &&
    Math.abs(units) < 1_000_000_000_000 &&
    units / UNITS === value
    ? units
    : null;
}

export function fromUnits(units: number): number {
  return units / UNITS;
}

export function isSalesCurrency(
  currency: string,
): currency is (typeof CurrenciesArr)[number] {
  return CurrenciesArr.some((code) => code === currency);
}

export interface SalesLineInput {
  productId?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  discountPercent?: number;
  taxRate?: number;
}

export interface SalesLineAmounts {
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  taxRate: number;
  /** Unit price after discount, the price invoiced per unit. */
  netUnitPrice: number;
  taxAmount: number;
  /** Net line amount after discount, before tax. */
  lineTotal: number;
}

/** Net unit price after the line discount, rounded to four decimals. */
export function discountedUnitPrice(
  unitPrice: number,
  discountPercent: number,
): number {
  return TaxCalculator.roundToFour((unitPrice * (100 - discountPercent)) / 100);
}

/**
 * Discount first, then tax on the discounted net, rounded per line with the
 * same rule invoices use, so invoicing the full line reproduces the order
 * amounts exactly. Null when an input is out of range.
 */
export function salesLineAmounts(
  line: SalesLineInput,
  currency: string,
): SalesLineAmounts | null {
  const discountPercent = line.discountPercent ?? 0;
  const taxRate = line.taxRate ?? 0;
  if (
    line.quantity <= 0 ||
    line.unitPrice < 0 ||
    discountPercent < 0 ||
    discountPercent > 100 ||
    taxRate < 0 ||
    taxRate > 1 ||
    [line.quantity, line.unitPrice, discountPercent, taxRate].some(
      (value) => toUnits(value) === null,
    )
  ) {
    return null;
  }
  const netUnitPrice = discountedUnitPrice(line.unitPrice, discountPercent);
  const amounts = calculateInvoiceLine(
    { quantity: line.quantity, unitPrice: netUnitPrice, taxRate },
    supportsLineCentSettlement(currency) ? LINE_SETTLEMENT_V1 : undefined,
  );
  const lineTotal = TaxCalculator.roundToFour(
    amounts.lineTotal - amounts.taxAmount,
  );
  if (!Number.isFinite(amounts.lineTotal) || amounts.lineTotal >= 100_000_000) {
    return null;
  }
  return {
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    discountPercent,
    taxRate,
    netUnitPrice,
    taxAmount: amounts.taxAmount,
    lineTotal,
  };
}

/** Recompute and store subtotal, tax and total from the order lines. */
export async function refreshOrderTotals(
  tx: SalesTransaction,
  orderId: string,
): Promise<{ subtotal: number; taxAmount: number; total: number }> {
  const [sums] = await tx
    .select({
      subtotal:
        sql<number>`coalesce(sum(${salesOrderLines.lineTotal}),0)`.mapWith(
          Number,
        ),
      taxAmount:
        sql<number>`coalesce(sum(${salesOrderLines.taxAmount}),0)`.mapWith(
          Number,
        ),
    })
    .from(salesOrderLines)
    .where(eq(salesOrderLines.orderId, orderId));
  const subtotal = TaxCalculator.roundToFour(sums?.subtotal ?? 0);
  const taxAmount = TaxCalculator.roundToFour(sums?.taxAmount ?? 0);
  const totals = {
    subtotal,
    taxAmount,
    total: TaxCalculator.roundToFour(subtotal + taxAmount),
  };
  await tx
    .update(salesOrders)
    .set({ ...totals, updatedAt: new Date() })
    .where(eq(salesOrders.id, orderId));
  return totals;
}

/**
 * Next `<prefix>-YYYY-NNNN` number for the company. The caller holds the
 * company row lock until the new document is inserted.
 */
export async function nextSalesNumber(
  tx: SalesTransaction,
  companyId: string,
  kind: "order" | "delivery",
): Promise<string> {
  const prefix = `${kind === "order" ? "SO" : "DN"}-${new Date().getUTCFullYear()}-`;
  const pattern = `^${prefix}([0-9]+)$`;
  const [next] =
    kind === "order"
      ? await tx
          .select({
            value: sql<string>`(coalesce(max(substring(${salesOrders.orderNumber} from ${pattern})::numeric),0)+1)::text`,
          })
          .from(salesOrders)
          .where(eq(salesOrders.companyId, companyId))
      : await tx
          .select({
            value: sql<string>`(coalesce(max(substring(${salesDeliveries.deliveryNumber} from ${pattern})::numeric),0)+1)::text`,
          })
          .from(salesDeliveries)
          .innerJoin(salesOrders, eq(salesOrders.id, salesDeliveries.orderId))
          .where(eq(salesOrders.companyId, companyId));
  return `${prefix}${(next?.value ?? "1").padStart(4, "0")}`;
}

/** Every referenced partner, warehouse and product belongs to the company. */
export async function validSalesReferences(
  tx: SalesTransaction,
  companyId: string,
  userId: string,
  refs: {
    partnerId?: string | null;
    deliveryPartnerId?: string | null;
    warehouseId?: string | null;
    productIds?: readonly (string | null | undefined)[];
  },
): Promise<boolean> {
  const partnerIds = [refs.partnerId, refs.deliveryPartnerId].filter(
    (id): id is string => Boolean(id),
  );
  if (partnerIds.length) {
    const partners = await tx
      .select({ id: contactPartners.id })
      .from(contactPartners)
      .where(
        and(
          inArray(contactPartners.id, partnerIds),
          eq(contactPartners.companyId, companyId),
          eq(contactPartners.isActive, true),
        ),
      )
      .for("share");
    if (partners.length !== new Set(partnerIds).size) {
      return false;
    }
  }
  if (refs.warehouseId) {
    const [warehouse] = await tx
      .select({ id: warehouses.id })
      .from(warehouses)
      .where(
        and(
          eq(warehouses.id, refs.warehouseId),
          eq(warehouses.companyId, companyId),
          eq(warehouses.isActive, true),
        ),
      )
      .for("share");
    if (!warehouse) {
      return false;
    }
  }
  const ids = [
    ...new Set(
      (refs.productIds ?? []).filter((id): id is string => Boolean(id)),
    ),
  ];
  if (!ids.length) {
    return true;
  }
  const products = await tx
    .select({ id: catalogProducts.id })
    .from(catalogProducts)
    .where(
      and(
        inArray(catalogProducts.id, ids),
        or(
          eq(catalogProducts.companyId, companyId),
          and(
            isNull(catalogProducts.companyId),
            eq(catalogProducts.ownerUserId, userId),
          ),
        ),
      ),
    );
  return products.length === ids.length;
}

/** Products among `productIds` that are physical goods (delivered from stock). */
export async function physicalProductIds(
  tx: Pick<typeof db, "select">,
  productIds: readonly (string | null)[],
): Promise<Set<string>> {
  const ids = [
    ...new Set(productIds.filter((id): id is string => Boolean(id))),
  ];
  if (!ids.length) {
    return new Set();
  }
  const rows = await tx
    .select({ id: catalogProducts.id })
    .from(catalogProducts)
    .where(
      and(
        inArray(catalogProducts.id, ids),
        eq(catalogProducts.type, ProductType.PHYSICAL),
      ),
    );
  return new Set(rows.map((row) => row.id));
}

interface InvoiceStatusLine {
  productId: string | null;
  quantity: number;
  quantityDelivered: number;
  quantityInvoiced: number;
}

/**
 * Quantity a regular invoice bills by default: delivered goods not yet
 * invoiced, ordered services not yet invoiced.
 */
export function invoiceableUnits(
  line: InvoiceStatusLine,
  physical: Set<string>,
): number {
  const target =
    line.productId && physical.has(line.productId)
      ? line.quantityDelivered
      : line.quantity;
  return Math.max(
    0,
    Math.round(target * UNITS) - Math.round(line.quantityInvoiced * UNITS),
  );
}

/** Odoo invoice_status, derived from the lines and down payments. */
export function computeInvoiceStatus(
  status: string,
  lines: readonly InvoiceStatusLine[],
  physical: Set<string>,
  hasDownPayment: boolean,
): typeof SalesInvoiceStatusValue {
  if (
    status === SalesOrderStatus.DRAFT ||
    status === SalesOrderStatus.CANCELLED ||
    !lines.length
  ) {
    return SalesInvoiceStatus.NOTHING;
  }
  if (
    lines.every(
      (line) =>
        Math.round(line.quantityInvoiced * UNITS) >=
        Math.round(line.quantity * UNITS),
    )
  ) {
    return SalesInvoiceStatus.INVOICED;
  }
  if (lines.some((line) => invoiceableUnits(line, physical) > 0)) {
    return SalesInvoiceStatus.TO_INVOICE;
  }
  return hasDownPayment || lines.some((line) => line.quantityInvoiced > 0)
    ? SalesInvoiceStatus.PARTIALLY_INVOICED
    : SalesInvoiceStatus.NOTHING;
}

/** Recompute and store the order's invoice status. */
export async function refreshInvoiceStatus(
  tx: SalesTransaction,
  orderId: string,
  status: string,
): Promise<typeof SalesInvoiceStatusValue> {
  const lines = await tx
    .select({
      productId: salesOrderLines.productId,
      quantity: salesOrderLines.quantity,
      quantityDelivered: salesOrderLines.quantityDelivered,
      quantityInvoiced: salesOrderLines.quantityInvoiced,
    })
    .from(salesOrderLines)
    .where(eq(salesOrderLines.orderId, orderId));
  const [downPayment] = await tx
    .select({ id: salesOrderInvoices.id })
    .from(salesOrderInvoices)
    .innerJoin(
      paymentInvoices,
      eq(paymentInvoices.id, salesOrderInvoices.invoiceId),
    )
    .where(
      and(
        eq(salesOrderInvoices.orderId, orderId),
        eq(salesOrderInvoices.kind, SalesOrderInvoiceKind.DOWN_PAYMENT),
        ne(paymentInvoices.status, InvoiceStatus.VOID),
      ),
    )
    .limit(1);
  const invoiceStatus = computeInvoiceStatus(
    status,
    lines,
    await physicalProductIds(
      tx,
      lines.map((line) => line.productId),
    ),
    Boolean(downPayment),
  );
  await tx
    .update(salesOrders)
    .set({ invoiceStatus, updatedAt: new Date() })
    .where(eq(salesOrders.id, orderId));
  return invoiceStatus;
}

/**
 * Resolve the order's company and check the caller's company role. Missing
 * orders and foreign companies both answer without leaking the other.
 */
export async function authorizeOrder(
  orderId: string,
  userId: string,
  minimumRole: typeof CompanyMemberRoleValue,
  logger: EndpointLogger,
  locale: CountryLanguage,
  messages: { notFound: TranslatedKeyType; forbidden: TranslatedKeyType },
): Promise<
  ResponseType<{ companyId: string; role: typeof CompanyMemberRoleValue }>
> {
  const [owner] = await db
    .select({ companyId: salesOrders.companyId })
    .from(salesOrders)
    .where(eq(salesOrders.id, orderId));
  if (!owner) {
    return fail({
      message: messages.notFound,
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
  }
  const access = await CompanyAuthRepository.requireMember(
    userId,
    owner.companyId,
    minimumRole,
    logger,
    locale,
  );
  if (!access.success) {
    return fail({
      message: messages.forbidden,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  return success({ companyId: owner.companyId, role: access.data.role });
}

/** Run `operate` on a DRAFT order locked for update. */
export async function withDraftOrder<T>(
  orderId: string,
  userId: string,
  logger: EndpointLogger,
  locale: CountryLanguage,
  messages: {
    notFound: TranslatedKeyType;
    forbidden: TranslatedKeyType;
    notDraft: TranslatedKeyType;
  },
  operate: (
    tx: SalesTransaction,
    order: SalesOrder,
  ) => Promise<ResponseType<T>>,
): Promise<ResponseType<T>> {
  const access = await authorizeOrder(
    orderId,
    userId,
    CompanyMemberRole.MEMBER,
    logger,
    locale,
    messages,
  );
  if (!access.success) {
    return access;
  }
  return db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.id, orderId),
          eq(salesOrders.companyId, access.data.companyId),
        ),
      )
      .for("update");
    if (!order) {
      return fail({
        message: messages.notFound,
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    if (order.status !== SalesOrderStatus.DRAFT) {
      return fail({
        message: messages.notDraft,
        errorType: ErrorResponseTypes.CONFLICT,
      });
    }
    return operate(tx, order);
  });
}

/** Insert computed order lines; false when a line is out of range. */
export async function insertOrderLines(
  tx: SalesTransaction,
  orderId: string,
  currency: string,
  lines: readonly SalesLineInput[],
  firstSortOrder = 0,
): Promise<boolean> {
  const rows = [];
  for (const [index, line] of lines.entries()) {
    const amounts = salesLineAmounts(line, currency);
    if (!amounts || !line.description.trim()) {
      return false;
    }
    rows.push({
      orderId,
      productId: line.productId ?? null,
      description: line.description.trim(),
      quantity: amounts.quantity,
      unitPrice: amounts.unitPrice,
      discountPercent: amounts.discountPercent,
      taxRate: amounts.taxRate,
      taxAmount: amounts.taxAmount,
      lineTotal: amounts.lineTotal,
      sortOrder: firstSortOrder + index,
    });
  }
  if (rows.length) {
    await tx.insert(salesOrderLines).values(rows);
  }
  return true;
}

/**
 * Create an order with its lines inside the caller's transaction. The caller
 * has checked the company role, locked the company row and validated the
 * references. Null when a line is out of range.
 */
export async function insertSalesOrder(
  tx: SalesTransaction,
  values: {
    companyId: string;
    partnerId: string;
    deliveryPartnerId: string | null;
    warehouseId: string | null;
    currency: string;
    commitmentDate: Date | null;
    customerReference: string | null;
    paymentTermsDays: number | null;
    notes: string | null;
    estimateId: string | null;
    /** The quote's pricelist; else the partner's. */
    pricelistId?: string | null;
    createdByUserId: string;
    confirmed: boolean;
    lines: readonly SalesLineInput[];
  },
): Promise<SalesOrder | null> {
  const orderNumber = await nextSalesNumber(tx, values.companyId, "order");
  // The customer's pricelist and payment terms carry onto the order.
  const [partner] = await tx
    .select({
      days: contactPartners.customerPaymentTermsDays,
      pricelistId: contactPartners.pricelistId,
      paymentTermsId: contactPartners.customerPaymentTermsId,
    })
    .from(contactPartners)
    .where(eq(contactPartners.id, values.partnerId));
  const paymentTermsDays = values.paymentTermsDays ?? partner?.days ?? null;
  const now = new Date();
  const [order] = await tx
    .insert(salesOrders)
    .values({
      companyId: values.companyId,
      partnerId: values.partnerId,
      deliveryPartnerId: values.deliveryPartnerId,
      orderNumber,
      status: values.confirmed
        ? SalesOrderStatus.CONFIRMED
        : SalesOrderStatus.DRAFT,
      estimateId: values.estimateId,
      currency: values.currency,
      commitmentDate: values.commitmentDate,
      warehouseId: values.warehouseId,
      customerReference: values.customerReference,
      paymentTermsDays,
      pricelistId: values.pricelistId ?? partner?.pricelistId ?? null,
      paymentTermsId: partner?.paymentTermsId ?? null,
      notes: values.notes,
      createdByUserId: values.createdByUserId,
      confirmedAt: values.confirmed ? now : null,
    })
    .returning();
  if (
    !order ||
    !(await insertOrderLines(tx, order.id, values.currency, values.lines))
  ) {
    return null;
  }
  const totals = await refreshOrderTotals(tx, order.id);
  const invoiceStatus = await refreshInvoiceStatus(tx, order.id, order.status);
  return { ...order, ...totals, invoiceStatus };
}

const salesInvoiceMetadataSchema = z.object({
  salesOrderId: z.uuid(),
  salesOrderLineUnits: z.record(z.string(), z.number().int()).optional(),
});

/**
 * A voided sales-order invoice gives its quantities back to the order lines
 * (stored per line in the invoice metadata when it was drafted) and the
 * order's invoice status is recomputed, so the goods can be invoiced again
 * and the order can be cancelled.
 */
export async function releaseVoidedSalesInvoice(
  tx: SalesTransaction,
  metadata: (typeof paymentInvoices.$inferSelect)["metadata"],
): Promise<void> {
  const parsed = salesInvoiceMetadataSchema.safeParse(metadata);
  if (!parsed.success) {
    return;
  }
  const { salesOrderId, salesOrderLineUnits = {} } = parsed.data;
  const [order] = await tx
    .select({ id: salesOrders.id, status: salesOrders.status })
    .from(salesOrders)
    .where(eq(salesOrders.id, salesOrderId))
    .limit(1)
    .for("update");
  if (!order) {
    return;
  }
  const lineIds = Object.keys(salesOrderLineUnits);
  const lines = lineIds.length
    ? await tx
        .select({
          id: salesOrderLines.id,
          quantityInvoiced: salesOrderLines.quantityInvoiced,
        })
        .from(salesOrderLines)
        .where(
          and(
            eq(salesOrderLines.orderId, order.id),
            inArray(salesOrderLines.id, lineIds),
          ),
        )
        .for("update")
    : [];
  for (const line of lines) {
    const units = salesOrderLineUnits[line.id] ?? 0;
    const left = Math.max(
      0,
      Math.round(line.quantityInvoiced * 10_000) - units,
    );
    await tx
      .update(salesOrderLines)
      .set({ quantityInvoiced: left / 10_000 })
      .where(eq(salesOrderLines.id, line.id));
  }
  await refreshInvoiceStatus(tx, order.id, order.status);
}
