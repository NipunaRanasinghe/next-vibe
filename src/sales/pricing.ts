/**
 * Price resolution from pricelists
 * Which unit price a new quote, order or invoice line gets when the user
 * picks a product without typing a price:
 *  1. The document's pricelist, else the partner's pricelist, else the
 *     company default pricelist for the currency (a pricelist in another
 *     currency is skipped).
 *  2. Inside that pricelist the first item valid on the date that matches:
 *     product-specific before all-products, then the highest min quantity
 *     not above the line quantity, then sort order.
 *  3. A fixed price wins as is; a discount applies to the product's list
 *     price. No matching item = the list price.
 * Null when no price can be derived (no list price and no fixed price).
 */

import "server-only";

import { and, asc, desc, eq, isNull, or, type SQL } from "drizzle-orm";
import type { db } from "next-vibe/database";

import { contactPartners } from "@/contacts/db";
import { catalogProducts, productPrices } from "@/products/db";
import { TaxCalculator } from "@/tax/calculator";

import {
  type SalesPricelistItem,
  salesPricelistItems,
  salesPricelists,
} from "./db";

type Reader = Pick<typeof db, "select">;

export const PriceSource = {
  PRICELIST_FIXED: "pricelistFixed",
  PRICELIST_DISCOUNT: "pricelistDiscount",
  LIST_PRICE: "listPrice",
} as const;

export type PriceSourceValue = (typeof PriceSource)[keyof typeof PriceSource];

export interface ResolvedPrice {
  /** Unit price for the line, discount already applied. */
  unitPrice: number;
  /** Discount the pricelist gave on the list price (0 for fixed/list). */
  discountPercent: number;
  source: PriceSourceValue;
  pricelistId: string | null;
  itemId: string | null;
}

export interface ResolveUnitPriceInput {
  companyId: string;
  /** The caller: their personal products count next to the company's. */
  userId: string;
  partnerId?: string | null;
  /** The document's pricelist; wins over the partner's. */
  pricelistId?: string | null;
  productId: string;
  quantity: number;
  currency: string;
  date?: Date;
}

/**
 * Products a document of the company may use: the company's own, or a
 * personal product (no company) of the caller.
 */
export function productInScope(
  scope: Pick<ResolveUnitPriceInput, "companyId" | "userId">,
): SQL | undefined {
  return or(
    eq(catalogProducts.companyId, scope.companyId),
    and(
      isNull(catalogProducts.companyId),
      eq(catalogProducts.ownerUserId, scope.userId),
    ),
  );
}

/**
 * Active standard price of the product in the currency (catalog price list),
 * else its base price when that is in the same currency. Null for a product
 * outside the scope, so another company's prices never leak.
 */
export async function productListPrice(
  client: Reader,
  scope: Pick<ResolveUnitPriceInput, "companyId" | "userId">,
  productId: string,
  currency: string,
): Promise<number | null> {
  const [price] = await client
    .select({ price: productPrices.price, tierName: productPrices.tierName })
    .from(productPrices)
    .innerJoin(catalogProducts, eq(catalogProducts.id, productPrices.productId))
    .where(
      and(
        eq(productPrices.productId, productId),
        productInScope(scope),
        eq(productPrices.currency, currency),
        eq(productPrices.isActive, true),
        or(
          eq(productPrices.tierName, "standard"),
          isNull(productPrices.tierName),
        ),
      ),
    )
    // "standard" before an untiered price.
    .orderBy(asc(productPrices.tierName))
    .limit(1);
  if (price) {
    return price.price;
  }
  const [product] = await client
    .select({
      basePrice: catalogProducts.basePrice,
      currency: catalogProducts.currency,
    })
    .from(catalogProducts)
    .where(and(eq(catalogProducts.id, productId), productInScope(scope)))
    .limit(1);
  // A base price of 0 is the column default: no price was set.
  if (
    !product ||
    product.basePrice <= 0 ||
    product.currency.toUpperCase() !== currency.toUpperCase()
  ) {
    return null;
  }
  return product.basePrice;
}

async function activePricelist(
  client: Reader,
  companyId: string,
  pricelistId: string,
  currency: string,
): Promise<string | null> {
  const [row] = await client
    .select({ id: salesPricelists.id })
    .from(salesPricelists)
    .where(
      and(
        eq(salesPricelists.id, pricelistId),
        eq(salesPricelists.companyId, companyId),
        eq(salesPricelists.isActive, true),
        eq(salesPricelists.currency, currency),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

/** Pricelist that applies: document, partner, company default. */
export async function applicablePricelistId(
  client: Reader,
  input: Pick<
    ResolveUnitPriceInput,
    "companyId" | "partnerId" | "pricelistId" | "currency"
  >,
): Promise<string | null> {
  if (input.pricelistId) {
    const own = await activePricelist(
      client,
      input.companyId,
      input.pricelistId,
      input.currency,
    );
    if (own) {
      return own;
    }
  }
  if (input.partnerId) {
    const [partner] = await client
      .select({ pricelistId: contactPartners.pricelistId })
      .from(contactPartners)
      .where(
        and(
          eq(contactPartners.id, input.partnerId),
          eq(contactPartners.companyId, input.companyId),
        ),
      )
      .limit(1);
    if (partner?.pricelistId) {
      const partners = await activePricelist(
        client,
        input.companyId,
        partner.pricelistId,
        input.currency,
      );
      if (partners) {
        return partners;
      }
    }
  }
  const [fallback] = await client
    .select({ id: salesPricelists.id })
    .from(salesPricelists)
    .where(
      and(
        eq(salesPricelists.companyId, input.companyId),
        eq(salesPricelists.isDefault, true),
        eq(salesPricelists.isActive, true),
        eq(salesPricelists.currency, input.currency),
      ),
    )
    .orderBy(desc(salesPricelists.updatedAt))
    .limit(1);
  return fallback?.id ?? null;
}

/** The first item that applies, in the precedence described above. */
export function pickPricelistItem(
  items: readonly SalesPricelistItem[],
  productId: string,
  quantity: number,
  date: Date,
): SalesPricelistItem | null {
  const time = date.getTime();
  const candidates = items.filter(
    (item) =>
      (item.productId === null || item.productId === productId) &&
      item.minQuantity <= quantity &&
      (!item.validFrom || item.validFrom.getTime() <= time) &&
      (!item.validTo || item.validTo.getTime() >= time),
  );
  candidates.sort(
    (left, right) =>
      Number(right.productId !== null) - Number(left.productId !== null) ||
      right.minQuantity - left.minQuantity ||
      left.sortOrder - right.sortOrder,
  );
  return candidates[0] ?? null;
}

export async function resolveUnitPrice(
  client: Reader,
  input: ResolveUnitPriceInput,
): Promise<ResolvedPrice | null> {
  const date = input.date ?? new Date();
  const [product] = await client
    .select({ id: catalogProducts.id })
    .from(catalogProducts)
    .where(and(eq(catalogProducts.id, input.productId), productInScope(input)))
    .limit(1);
  if (!product) {
    return null;
  }
  const pricelistId = await applicablePricelistId(client, input);
  const listPrice = await productListPrice(
    client,
    input,
    input.productId,
    input.currency,
  );
  if (pricelistId) {
    const items = await client
      .select()
      .from(salesPricelistItems)
      .where(
        and(
          eq(salesPricelistItems.pricelistId, pricelistId),
          or(
            eq(salesPricelistItems.productId, input.productId),
            isNull(salesPricelistItems.productId),
          ),
        ),
      );
    const item = pickPricelistItem(
      items,
      input.productId,
      input.quantity,
      date,
    );
    if (item?.fixedPrice !== null && item?.fixedPrice !== undefined) {
      return {
        unitPrice: item.fixedPrice,
        discountPercent: 0,
        source: PriceSource.PRICELIST_FIXED,
        pricelistId,
        itemId: item.id,
      };
    }
    if (item && item.discountPercent !== null) {
      if (listPrice === null) {
        return null;
      }
      return {
        unitPrice: TaxCalculator.roundToFour(
          (listPrice * (100 - item.discountPercent)) / 100,
        ),
        discountPercent: item.discountPercent,
        source: PriceSource.PRICELIST_DISCOUNT,
        pricelistId,
        itemId: item.id,
      };
    }
  }
  if (listPrice === null) {
    return null;
  }
  return {
    unitPrice: listPrice,
    discountPercent: 0,
    source: PriceSource.LIST_PRICE,
    pricelistId,
    itemId: null,
  };
}
