/**
 * Whop accounting offer mappings: ensures every live Whop variant (including
 * on-demand multi-quantity credit packs and existing single-currency plans) has
 * an active `payment_accounting_offers` row in every supported shop currency
 * (`CurrenciesArr`), copied strictly from the company's existing active Whop
 * template for that catalog SKU (never inventing ledger accounts).
 */

import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { CurrenciesArr } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { platformCatalogSku } from "@/products/catalog/platform-sku";
import { catalogProducts } from "@/products/db";

import { PaymentProvider } from "../enum";
import { paymentAccountingOffers } from "./db";

export interface LiveWhopOfferRef {
  offerId: string;
  productSku: string;
}

export interface UnmappedWhopOfferGap {
  offerId: string;
  missingCurrencies: string[];
}

export function whopMerchantId(
  environment: "production" | "sandbox",
  accountId: string,
): string {
  return `${environment}:${accountId}`;
}

/**
 * Derive the canonical `catalog_products.sku` from a live Whop variant's
 * metadata (`ubProductId`, `ubKey`) and billing fields. Returns null for
 * variants not created by this shop.
 */
export function parseWhopVariantSku(params: {
  metadata?: Record<string, string | number | boolean | null> | null;
  billingType?: string | null;
  billingPeriod?: number | null;
}): string | null {
  const productId = params.metadata?.ubProductId;
  if (typeof productId !== "string" || productId.trim().length === 0) {
    return null;
  }
  const key = params.metadata?.ubKey;
  if (typeof key === "string") {
    const prefix = `ub_${productId}_`;
    if (key.startsWith(prefix)) {
      const rest = key.slice(prefix.length);
      if (rest.startsWith("year_")) {
        return platformCatalogSku(productId, "year");
      }
      if (rest.startsWith("month_")) {
        return platformCatalogSku(productId, "month");
      }
      if (rest.startsWith("one_time_")) {
        return platformCatalogSku(productId, "one_time");
      }
    }
  }
  const interval =
    params.billingType === "renewal"
      ? (params.billingPeriod ?? 0) >= 360
        ? "year"
        : "month"
      : "one_time";
  return platformCatalogSku(productId, interval);
}

/**
 * Ensure active `payment_accounting_offers` rows across every currency in
 * `currencies` (default `CurrenciesArr`) for each live Whop offer, using the
 * operator company's existing active Whop mapping for the same catalog SKU as
 * the exact ledger template. Idempotent; never guesses accounts when no active
 * template exists for a SKU.
 */
export async function ensureWhopOfferAccountingMappings(params: {
  merchantId: string;
  offers: readonly LiveWhopOfferRef[];
  currencies?: readonly string[];
  logger: EndpointLogger;
}): Promise<{ inserted: number; missingTemplates: string[] }> {
  const currencies = params.currencies ?? CurrenciesArr;
  if (params.offers.length === 0 || currencies.length === 0) {
    return { inserted: 0, missingTemplates: [] };
  }

  const distinctSkus = [...new Set(params.offers.map((o) => o.productSku))];
  const templates = await db
    .select({
      sku: catalogProducts.sku,
      companyId: paymentAccountingOffers.companyId,
      productId: paymentAccountingOffers.productId,
      recognition: paymentAccountingOffers.recognition,
      receivableAccountId: paymentAccountingOffers.receivableAccountId,
      clearingAccountId: paymentAccountingOffers.clearingAccountId,
      considerationAccountId: paymentAccountingOffers.considerationAccountId,
      vatAccountId: paymentAccountingOffers.vatAccountId,
      expenseAccountId: paymentAccountingOffers.expenseAccountId,
      allowUnstatedZeroTax: paymentAccountingOffers.allowUnstatedZeroTax,
    })
    .from(paymentAccountingOffers)
    .innerJoin(
      catalogProducts,
      eq(catalogProducts.id, paymentAccountingOffers.productId),
    )
    .where(
      and(
        eq(paymentAccountingOffers.provider, PaymentProvider.WHOP),
        eq(paymentAccountingOffers.merchantId, params.merchantId),
        eq(paymentAccountingOffers.active, true),
        inArray(catalogProducts.sku, distinctSkus),
      ),
    );

  const templateBySku = new Map<string, (typeof templates)[number]>();
  for (const row of templates) {
    if (row.sku && !templateBySku.has(row.sku)) {
      templateBySku.set(row.sku, row);
    }
  }

  const missingTemplates = new Set<string>();
  const rowsToInsert: Array<typeof paymentAccountingOffers.$inferInsert> = [];

  for (const offer of params.offers) {
    const template = templateBySku.get(offer.productSku);
    if (!template) {
      missingTemplates.add(offer.productSku);
      continue;
    }
    for (const currency of currencies) {
      rowsToInsert.push({
        companyId: template.companyId,
        productId: template.productId,
        provider: PaymentProvider.WHOP,
        merchantId: params.merchantId,
        offerId: offer.offerId,
        currency,
        recognition: template.recognition,
        receivableAccountId: template.receivableAccountId,
        clearingAccountId: template.clearingAccountId,
        considerationAccountId: template.considerationAccountId,
        vatAccountId: template.vatAccountId,
        expenseAccountId: template.expenseAccountId,
        allowUnstatedZeroTax: template.allowUnstatedZeroTax,
        active: true,
      });
    }
  }

  let inserted = 0;
  if (rowsToInsert.length > 0) {
    const created = await db
      .insert(paymentAccountingOffers)
      .values(rowsToInsert)
      .onConflictDoNothing()
      .returning({ id: paymentAccountingOffers.id });
    inserted = created.length;
  }

  if (inserted > 0) {
    params.logger.info("Synced Whop accounting offer currency mappings", {
      merchantId: params.merchantId,
      offers: params.offers.length,
      inserted,
    });
  }
  return { inserted, missingTemplates: [...missingTemplates].toSorted() };
}

/**
 * For every active Whop offer already mapped in `payment_accounting_offers`
 * (e.g. a USD-only plan settled in EUR), add active rows for any missing
 * currency in `currencies` (default `CurrenciesArr`) using the offer's own
 * existing active row as the template.
 */
export async function backfillWhopOfferCurrencies(params: {
  merchantId?: string;
  currencies?: readonly string[];
  logger: EndpointLogger;
}): Promise<{ inserted: number; offersChecked: number }> {
  const currencies = params.currencies ?? CurrenciesArr;
  if (currencies.length === 0) {
    return { inserted: 0, offersChecked: 0 };
  }

  const activeRows = await db
    .select()
    .from(paymentAccountingOffers)
    .where(
      and(
        eq(paymentAccountingOffers.provider, PaymentProvider.WHOP),
        eq(paymentAccountingOffers.active, true),
        params.merchantId
          ? eq(paymentAccountingOffers.merchantId, params.merchantId)
          : undefined,
      ),
    );

  const byOffer = new Map<
    string,
    {
      template: (typeof activeRows)[number];
      currencies: Set<string>;
    }
  >();
  for (const row of activeRows) {
    const key = `${row.merchantId}\0${row.offerId}`;
    const entry = byOffer.get(key);
    if (entry) {
      entry.currencies.add(row.currency);
    } else {
      byOffer.set(key, {
        template: row,
        currencies: new Set([row.currency]),
      });
    }
  }

  const rowsToInsert: Array<typeof paymentAccountingOffers.$inferInsert> = [];
  for (const { template, currencies: have } of byOffer.values()) {
    for (const currency of currencies) {
      if (have.has(currency)) {
        continue;
      }
      rowsToInsert.push({
        companyId: template.companyId,
        productId: template.productId,
        provider: template.provider,
        merchantId: template.merchantId,
        offerId: template.offerId,
        currency,
        recognition: template.recognition,
        receivableAccountId: template.receivableAccountId,
        clearingAccountId: template.clearingAccountId,
        considerationAccountId: template.considerationAccountId,
        vatAccountId: template.vatAccountId,
        expenseAccountId: template.expenseAccountId,
        allowUnstatedZeroTax: template.allowUnstatedZeroTax,
        active: true,
      });
    }
  }

  let inserted = 0;
  if (rowsToInsert.length > 0) {
    const created = await db
      .insert(paymentAccountingOffers)
      .values(rowsToInsert)
      .onConflictDoNothing()
      .returning({ id: paymentAccountingOffers.id });
    inserted = created.length;
  }

  if (inserted > 0) {
    params.logger.info("Backfilled missing Whop offer currency mappings", {
      merchantId: params.merchantId ?? "all",
      offersChecked: byOffer.size,
      inserted,
    });
  }
  return { inserted, offersChecked: byOffer.size };
}

/**
 * Check that every live Whop offer has an active `payment_accounting_offers`
 * row in every supported currency. Returns one entry per offer that is missing
 * one or more currencies.
 */
export async function findUnmappedLiveWhopOffers(params: {
  merchantId: string;
  liveOfferIds: readonly string[];
  currencies?: readonly string[];
}): Promise<UnmappedWhopOfferGap[]> {
  const currencies = params.currencies ?? CurrenciesArr;
  const distinctOffers = [...new Set(params.liveOfferIds)].toSorted();
  if (distinctOffers.length === 0 || currencies.length === 0) {
    return [];
  }

  const activeRows = await db
    .select({
      offerId: paymentAccountingOffers.offerId,
      currency: paymentAccountingOffers.currency,
    })
    .from(paymentAccountingOffers)
    .where(
      and(
        eq(paymentAccountingOffers.provider, PaymentProvider.WHOP),
        eq(paymentAccountingOffers.merchantId, params.merchantId),
        eq(paymentAccountingOffers.active, true),
        inArray(paymentAccountingOffers.offerId, distinctOffers),
      ),
    );

  const activeByOffer = new Map<string, Set<string>>();
  for (const row of activeRows) {
    const set = activeByOffer.get(row.offerId) ?? new Set<string>();
    set.add(row.currency);
    activeByOffer.set(row.offerId, set);
  }

  const gaps: UnmappedWhopOfferGap[] = [];
  for (const offerId of distinctOffers) {
    const mapped = activeByOffer.get(offerId);
    const missingCurrencies = currencies.filter(
      (currency) => !mapped?.has(currency),
    );
    if (missingCurrencies.length > 0) {
      gaps.push({ offerId, missingCurrencies });
    }
  }
  return gaps;
}
