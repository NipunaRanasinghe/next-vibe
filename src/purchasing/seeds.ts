/**
 * Purchasing seeds
 * Creates demo vendors for the demo company
 */

import { and, eq } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  demoRecordId,
  findDemoCompany,
} from "@/companies/demo-company.repository";
import { contactPartners } from "@/contacts/db";
import { PartnerKind } from "@/contacts/enum";
import { warehouses } from "@/inventory/db";
import { DEMO_MAIN_WAREHOUSE_CODE } from "@/inventory/demo-warehouse";
import { DEMO_STOCK_SKU } from "@/products/catalog/demo-products";
import { catalogProducts } from "@/products/db";

import { purchaseOrderLines, purchaseOrders } from "./db";
import { PurchaseOrderStatus } from "./enum";
import { OrderReceiveRepository } from "./order/[poId]/receive/repository";

interface DemoVendor {
  name: string;
  code: string;
  email: string;
  defaultCurrency: string;
  defaultPaymentTermsDays: number;
  vatNumber?: string;
  phone?: string;
  city?: string;
  country?: string;
}

const DEMO_VENDORS: DemoVendor[] = [
  {
    name: "Acme Supplies",
    code: "ACME",
    email: "orders@acme.example",
    defaultCurrency: "EUR",
    defaultPaymentTermsDays: 30,
    vatNumber: "DE123456789",
    phone: "+49 30 12345678",
    city: "Berlin",
    country: "DE",
  },
  {
    name: "Tech Components GmbH",
    code: "TECH-DE",
    email: "procurement@techcomp.example",
    defaultCurrency: "EUR",
    defaultPaymentTermsDays: 14,
    vatNumber: "DE987654321",
    phone: "+49 89 98765432",
    city: "Munich",
    country: "DE",
  },
  {
    name: "Global Office Supplies",
    code: "GOS-INT",
    email: "orders@globaloffice.example",
    defaultCurrency: "USD",
    defaultPaymentTermsDays: 45,
    phone: "+1 212 555 0100",
    city: "New York",
    country: "US",
  },
  {
    name: "Papierwerk Havel GmbH",
    code: "PAPIER-HAVEL",
    email: "bestellung@papierwerk-havel.example",
    defaultCurrency: "EUR",
    defaultPaymentTermsDays: 30,
    vatNumber: "DE274119305",
    phone: "+49 3381 555210",
    city: "Brandenburg an der Havel",
    country: "DE",
  },
  {
    name: "Farbwerk Nord KG",
    code: "FARBWERK",
    email: "vertrieb@farbwerk-nord.example",
    defaultCurrency: "EUR",
    defaultPaymentTermsDays: 14,
    vatNumber: "DE301558472",
    phone: "+49 40 5553390",
    city: "Hamburg",
    country: "DE",
  },
  {
    name: "Spreebote Kurierdienst",
    code: "SPREEBOTE",
    email: "auftrag@spreebote.example",
    defaultCurrency: "EUR",
    defaultPaymentTermsDays: 14,
    vatNumber: "DE318920664",
    phone: "+49 30 5557720",
    city: "Berlin",
    country: "DE",
  },
];

/**
 * Development seed — creates demo vendors for the demo company
 */
export async function dev(
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<void> {
  const company = await findDemoCompany();
  if (!company) {
    logger.warn("Purchasing demo requires the demo company");
    return;
  }

  // Vendors are supplier contacts: one contact_partners row per demo vendor.
  for (const vendor of DEMO_VENDORS) {
    const [existing] = await db
      .select({ id: contactPartners.id, isVendor: contactPartners.isVendor })
      .from(contactPartners)
      .where(
        and(
          eq(contactPartners.companyId, company.id),
          eq(contactPartners.code, vendor.code),
        ),
      )
      .limit(1);
    if (existing) {
      if (!existing.isVendor) {
        await db
          .update(contactPartners)
          .set({ isVendor: true, updatedAt: new Date() })
          .where(eq(contactPartners.id, existing.id));
      }
      continue;
    }
    await db
      .insert(contactPartners)
      .values({
        id: demoRecordId(company.id, `contact:vendor:${vendor.code}`),
        companyId: company.id,
        kind: PartnerKind.COMPANY,
        name: vendor.name,
        code: vendor.code,
        email: vendor.email,
        phone: vendor.phone ?? null,
        vatNumber: vendor.vatNumber ?? null,
        city: vendor.city ?? null,
        country: vendor.country ?? null,
        isVendor: true,
        defaultCurrency: vendor.defaultCurrency,
        vendorPaymentTermsDays: vendor.defaultPaymentTermsDays,
      })
      .onConflictDoNothing();
    logger.debug(`Created vendor: ${vendor.name} (${vendor.code})`);
  }

  const companyId = company.id;
  const [vendor] = await db
    .select({ id: contactPartners.id })
    .from(contactPartners)
    .where(
      and(
        eq(contactPartners.companyId, companyId),
        eq(contactPartners.isVendor, true),
        eq(contactPartners.code, "ACME"),
      ),
    )
    .limit(1);
  const [warehouse] = await db
    .select({ id: warehouses.id })
    .from(warehouses)
    .where(
      and(
        eq(warehouses.companyId, companyId),
        eq(warehouses.code, DEMO_MAIN_WAREHOUSE_CODE),
      ),
    )
    .limit(1);
  const [product] = await db
    .select({ id: catalogProducts.id })
    .from(catalogProducts)
    .where(
      and(
        eq(catalogProducts.companyId, companyId),
        eq(catalogProducts.sku, DEMO_STOCK_SKU),
      ),
    )
    .limit(1);
  if (!vendor || !warehouse || !product) {
    return;
  }

  const id = demoRecordId(companyId, "purchase:stands");
  const lineId = demoRecordId(id, "line");
  const receiptId = demoRecordId(id, "receipt");
  const now = new Date();
  await db.transaction(async (tx) => {
    const [order] = await tx
      .insert(purchaseOrders)
      .values({
        id,
        companyId,
        vendorId: vendor.id,
        poNumber: "DEMO-PO-001",
        currency: "EUR",
        status: PurchaseOrderStatus.CONFIRMED,
        confirmedAt: now,
        expectedDeliveryDate: now,
        deliveryWarehouseId: warehouse.id,
        createdByUserId: company.adminId,
        subtotal: 288,
        taxAmount: 54.72,
        total: 342.72,
      })
      .onConflictDoNothing()
      .returning({ id: purchaseOrders.id });
    if (order) {
      await tx.insert(purchaseOrderLines).values({
        id: lineId,
        poId: id,
        productId: product.id,
        description: "Laptop stand, reorder batch",
        quantity: 12,
        unitPrice: 24,
        taxRate: 0.19,
        taxAmount: 54.72,
        lineTotal: 342.72,
      });
    }
  });
  const [order] = await db
    .select({ status: purchaseOrders.status })
    .from(purchaseOrders)
    .where(eq(purchaseOrders.id, id));
  if (order?.status === PurchaseOrderStatus.CONFIRMED) {
    const receipt = await OrderReceiveRepository.receiveOrder(
      id,
      company.adminId,
      {
        receiptId,
        warehouseId: warehouse.id,
        lines: [{ poLineId: lineId, quantityReceived: 12 }],
        notes: "Demo delivery checked at the main warehouse.",
      },
      logger,
      locale,
    );
    if (!receipt.success) {
      logger.warn("Demo purchase order is ready but receipt was not saved");
    }
  }

  logger.debug("ERP demo purchasing is ready", { companyId });
}

// Priority: after companies (80), before nothing specific
export const priority = 20;
