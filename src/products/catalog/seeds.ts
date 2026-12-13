/**
 * Products Catalog Seeds
 * Seeds demo product categories and catalog products for the demo company.
 * Idempotent: skips existing records by company, owner, and name.
 */

import { and, eq, inArray } from "drizzle-orm";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { accountNodes } from "@/chart-of-accounts/db";
import { AccountSubtype } from "@/chart-of-accounts/enum";
import { lockLedgerCompany } from "@/chart-of-accounts/shared/ledger-write";
import { paymentAccountingOffers } from "@/payment/accounting/db";
import { PaymentProvider } from "@/payment/enum";

import { DEMO_COMPANY_NAME } from "../../companies/demo-company";
import { findDemoCompany } from "../../companies/demo-company.repository";
import { catalogProducts, productCategories, productPrices } from "../db";
import { ProductType } from "../enum";
import {
  DEMO_CATEGORIES,
  DEMO_CREDIT_PACK_SKU,
  DEMO_PRODUCTS,
  DEMO_SUBSCRIPTION_SKU,
  type DemoCategoryKey,
} from "./demo-products";

export const priority = 30; // After companies (80) and users (100)

/**
 * Development seed for the company created by the companies seed.
 */
export async function dev(logger: EndpointLogger): Promise<void> {
  const demoCompany = await findDemoCompany();

  if (!demoCompany) {
    logger.warn("Products catalog seed requires the demo company", {
      companyName: DEMO_COMPANY_NAME,
    });
    return;
  }

  const { id: companyId, adminId: ownerUserId } = demoCompany;

  await db.transaction(async (tx) => {
    if (!(await lockLedgerCompany(tx, companyId))) {
      return;
    }
    // ---- Seed product categories (rename the old generic ones in place) ----
    const categoryIds: Partial<Record<DemoCategoryKey, string>> = {};

    for (const [sortOrder, cat] of DEMO_CATEGORIES.entries()) {
      const names = cat.legacyName ? [cat.name, cat.legacyName] : [cat.name];
      const [existing] = await tx
        .select({ id: productCategories.id, name: productCategories.name })
        .from(productCategories)
        .where(
          and(
            eq(productCategories.companyId, companyId),
            eq(productCategories.ownerUserId, ownerUserId),
            inArray(productCategories.name, names),
          ),
        )
        .orderBy(productCategories.createdAt)
        .limit(1);

      if (existing) {
        categoryIds[cat.key] = existing.id;
        if (existing.name !== cat.name) {
          await tx
            .update(productCategories)
            .set({ name: cat.name, sortOrder, updatedAt: new Date() })
            .where(eq(productCategories.id, existing.id));
        }
        continue;
      }

      const [inserted] = await tx
        .insert(productCategories)
        .values({
          ownerUserId,
          companyId,
          name: cat.name,
          sortOrder,
          isActive: true,
        })
        .returning({ id: productCategories.id });

      if (!inserted) {
        logger.warn(`Failed to retrieve category id after insert: ${cat.name}`);
        continue;
      }
      categoryIds[cat.key] = inserted.id;
    }

    // ---- Seed catalog products (matched by SKU) ----
    for (const productDef of DEMO_PRODUCTS) {
      const categoryId = categoryIds[productDef.category];
      const [existing] = await tx
        .select({
          id: catalogProducts.id,
          name: catalogProducts.name,
          categoryId: catalogProducts.categoryId,
        })
        .from(catalogProducts)
        .where(
          and(
            eq(catalogProducts.companyId, companyId),
            eq(catalogProducts.ownerUserId, ownerUserId),
            eq(catalogProducts.sku, productDef.sku),
          ),
        )
        .limit(1);

      if (existing) {
        // Older demo data used generic names and categories: move them once.
        if (
          existing.name !== productDef.name ||
          existing.categoryId !== categoryId
        ) {
          await tx
            .update(catalogProducts)
            .set({
              name: productDef.name,
              description: productDef.description,
              categoryId,
              updatedAt: new Date(),
            })
            .where(eq(catalogProducts.id, existing.id));
        }
        continue;
      }

      await tx.insert(catalogProducts).values({
        ownerUserId,
        companyId,
        categoryId,
        name: productDef.name,
        description: productDef.description,
        type:
          productDef.kind === "stock"
            ? ProductType.PHYSICAL
            : productDef.kind === "digital"
              ? ProductType.DIGITAL
              : ProductType.SERVICE,
        sku: productDef.sku,
        basePrice: productDef.price,
        currency: "EUR",
        unit: productDef.unit,
        defaultTaxRate: productDef.taxRate,
        isSubscription: productDef.sku === DEMO_SUBSCRIPTION_SKU,
        billingInterval:
          productDef.sku === DEMO_SUBSCRIPTION_SKU ? "MONTHLY" : null,
        isActive: true,
      });

      logger.debug(`Seeded product: ${productDef.name}`);
    }

    const offers = await tx
      .select({ id: catalogProducts.id, sku: catalogProducts.sku })
      .from(catalogProducts)
      .where(
        and(
          eq(catalogProducts.companyId, companyId),
          inArray(catalogProducts.sku, [
            DEMO_SUBSCRIPTION_SKU,
            DEMO_CREDIT_PACK_SKU,
          ]),
        ),
      );
    const accounts = await tx
      .select({
        id: accountNodes.id,
        code: accountNodes.code,
        subtype: accountNodes.subtype,
      })
      .from(accountNodes)
      .where(
        and(
          eq(accountNodes.companyId, companyId),
          eq(accountNodes.isActive, true),
          eq(accountNodes.isPostable, true),
        ),
      )
      .orderBy(accountNodes.code);
    const receivable = accounts.find(
      ({ subtype }) => subtype === AccountSubtype.ACCOUNTS_RECEIVABLE,
    );
    const clearing = accounts.find(
      ({ subtype }) => subtype === AccountSubtype.CURRENT_ASSET,
    );
    const revenue = accounts.find(
      ({ subtype }) => subtype === AccountSubtype.REVENUE_SERVICE,
    );
    const liability = accounts.find(
      ({ subtype, code }) =>
        subtype === AccountSubtype.ACCRUED_LIABILITY && code === "2135",
    );
    const vat = accounts.find(
      ({ subtype }) => subtype === AccountSubtype.VAT_PAYABLE,
    );
    for (const offer of offers) {
      const subscription = offer.sku === DEMO_SUBSCRIPTION_SKU;
      const consideration = subscription ? revenue : liability;
      await tx
        .insert(productPrices)
        .values({
          productId: offer.id,
          currency: "EUR",
          tierName: "standard",
          price: subscription ? 39 : 15,
        })
        .onConflictDoNothing();
      if (receivable && clearing && consideration) {
        await tx
          .insert(paymentAccountingOffers)
          .values({
            companyId,
            productId: offer.id,
            provider: PaymentProvider.STRIPE,
            merchantId: `erp-demo-${companyId}`,
            offerId: subscription
              ? "price_demo_studio_monthly"
              : "price_demo_studio_credits",
            currency: "EUR",
            recognition: subscription ? "immediate" : "deferred",
            receivableAccountId: receivable.id,
            clearingAccountId: clearing.id,
            considerationAccountId: consideration.id,
            vatAccountId: vat?.id,
            active: true,
          })
          .onConflictDoNothing();
      }
    }
  });

  logger.debug("✅ Products catalog seed complete");
}

/**
 * Production seed — none. The catalog rows above are demo data (consulting
 * hours, print products, merchandise); a production catalog is created by its
 * owner. Running dev() here used to warn on every prod boot because prod's
 * first user is not the demo company's owner.
 */
export async function prod(logger: EndpointLogger): Promise<void> {
  logger.debug("Products catalog: no production seed (demo data only)");
}
