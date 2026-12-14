import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { CurrenciesArr, defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  createTestUser,
  deleteTestUser,
  type TestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";

import { accountNodes } from "@/chart-of-accounts/db";
import { AccountSubtype, AccountType } from "@/chart-of-accounts/enum";
import { companies, companyMembers } from "@/companies/db";
import { CompanyMemberRole, CompanyType } from "@/companies/enum";
import { catalogProducts } from "@/products/db";
import { ProductType } from "@/products/enum";
import { ProductIds } from "@/products/repository-client";

import { PaymentProvider } from "../enum";
import { paymentAccountingOffers } from "./db";
import {
  backfillWhopOfferCurrencies,
  ensureWhopOfferAccountingMappings,
  findUnmappedLiveWhopOffers,
  parseWhopVariantSku,
  whopMerchantId,
} from "./whop-offer-mappings";

const logger = createEndpointLogger(false, defaultLocale);
const key = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const companyId = crypto.randomUUID();
const merchantId = whopMerchantId("sandbox", `biz_${key}`);
const usdOnlyOffer = `plan_usd_${key}`;
const dynamicPack3Offer = `plan_pack3_${key}`;
const dynamicPack4Offer = `plan_pack4_${key}`;

let owner: TestUser;
let productId = "";

describe("Whop multi-currency accounting offer mappings", () => {
  beforeAll(async () => {
    const created = await createTestUser(`whop-mappings-${key}@example.com`);
    expect(created.success).toBe(true);
    if (!created.success) {
      return;
    }
    owner = created.data;
    await db.insert(companies).values({
      id: companyId,
      ownerUserId: owner.user.id,
      name: `Whop Mapping Fixture ${key}`,
      type: CompanyType.B2B,
      country: "DE",
      currency: "EUR",
      addressLine1: "Teststrasse 1",
      postalCode: "10115",
      city: "Berlin",
    });
    await db.insert(companyMembers).values({
      companyId,
      userId: owner.user.id,
      role: CompanyMemberRole.OWNER,
    });
    const [receivable, clearing, revenue] = await db
      .insert(accountNodes)
      .values([
        {
          companyId,
          name: "Receivable",
          code: "1400",
          type: AccountType.ASSET,
          subtype: AccountSubtype.ACCOUNTS_RECEIVABLE,
        },
        {
          companyId,
          name: "Processor clearing",
          code: "1360",
          type: AccountType.ASSET,
          subtype: AccountSubtype.CURRENT_ASSET,
        },
        {
          companyId,
          name: "Sales revenue",
          code: "4185",
          type: AccountType.REVENUE,
          subtype: AccountSubtype.REVENUE_SERVICE,
        },
      ])
      .returning({ id: accountNodes.id });

    const [packProduct] = await db
      .insert(catalogProducts)
      .values({
        companyId,
        ownerUserId: owner.user.id,
        name: "Credit pack fixture",
        sku: ProductIds.CREDIT_PACK,
        type: ProductType.DIGITAL,
        currency: "EUR",
        defaultTaxRate: 0,
      })
      .returning({ id: catalogProducts.id });
    expect(
      Boolean(receivable && clearing && revenue && packProduct),
    ).toBe(true);
    if (!receivable || !clearing || !revenue || !packProduct) {
      return;
    }
    productId = packProduct.id;

    // Seed one active USD-only Whop mapping for credit_pack, mirroring the
    // prod state where USD-only plans and new dynamic multi-quantity credit
    // pack plans lacked EUR/GBP/PLN rows.
    await db.insert(paymentAccountingOffers).values({
      companyId,
      productId,
      provider: PaymentProvider.WHOP,
      merchantId,
      offerId: usdOnlyOffer,
      currency: "USD",
      recognition: "immediate",
      receivableAccountId: receivable.id,
      clearingAccountId: clearing.id,
      considerationAccountId: revenue.id,
      allowUnstatedZeroTax: true,
      active: true,
    });
  }, 30_000);

  afterAll(async () => {
    await db
      .delete(paymentAccountingOffers)
      .where(eq(paymentAccountingOffers.companyId, companyId));
    await db
      .delete(catalogProducts)
      .where(eq(catalogProducts.companyId, companyId));
    await db
      .delete(accountNodes)
      .where(eq(accountNodes.companyId, companyId));
    await db
      .delete(companyMembers)
      .where(eq(companyMembers.companyId, companyId));
    await db.delete(companies).where(eq(companies.id, companyId));
    if (owner) {
      await deleteTestUser(owner.user.id);
    }
  });

  it("derives canonical catalog SKUs from live Whop variant metadata", () => {
    expect(
      parseWhopVariantSku({
        metadata: {
          ubProductId: ProductIds.CREDIT_PACK,
          ubKey: "ub_credit_pack_one_time_eur_1797",
        },
        billingType: "one_time",
      }),
    ).toBe(ProductIds.CREDIT_PACK);
    expect(
      parseWhopVariantSku({
        metadata: {
          ubProductId: ProductIds.SUBSCRIPTION,
          ubKey: "ub_subscription_year_eur_8800",
        },
        billingType: "renewal",
        billingPeriod: 365,
      }),
    ).toBe(`${ProductIds.SUBSCRIPTION}-yearly`);
    expect(
      parseWhopVariantSku({
        metadata: { ubProductId: ProductIds.SUBSCRIPTION_PLUS },
        billingType: "renewal",
        billingPeriod: 30,
      }),
    ).toBe(ProductIds.SUBSCRIPTION_PLUS);
    expect(parseWhopVariantSku({ metadata: {} })).toBeNull();
  });

  it("fails coverage check when any live Whop offer lacks a currency and reaches zero gaps after sync + backfill", async () => {
    const liveOfferIds = [usdOnlyOffer, dynamicPack3Offer, dynamicPack4Offer];

    // Before sync: every live offer lacking any currency in CurrenciesArr fails.
    const gapsBefore = await findUnmappedLiveWhopOffers({
      merchantId,
      liveOfferIds,
    });
    expect(gapsBefore).toEqual(
      [
        {
          offerId: dynamicPack3Offer,
          missingCurrencies: [...CurrenciesArr],
        },
        {
          offerId: dynamicPack4Offer,
          missingCurrencies: [...CurrenciesArr],
        },
        {
          offerId: usdOnlyOffer,
          missingCurrencies: CurrenciesArr.filter((c) => c !== "USD"),
        },
      ].toSorted((a, b) => a.offerId.localeCompare(b.offerId)),
    );

    // Sync the dynamic credit-pack offers and backfill existing offers across
    // all supported currencies.
    const ensured = await ensureWhopOfferAccountingMappings({
      merchantId,
      offers: [
        { offerId: dynamicPack3Offer, productSku: ProductIds.CREDIT_PACK },
        { offerId: dynamicPack4Offer, productSku: ProductIds.CREDIT_PACK },
        {
          offerId: `plan_unconfigured_${key}`,
          productSku: ProductIds.SUBSCRIPTION_PRO,
        },
      ],
      logger,
    });
    expect(ensured.inserted).toBe(2 * CurrenciesArr.length);
    expect(ensured.missingTemplates).toEqual([ProductIds.SUBSCRIPTION_PRO]);

    const backfilled = await backfillWhopOfferCurrencies({
      merchantId,
      logger,
    });
    expect(backfilled.inserted).toBe(CurrenciesArr.length - 1);

    // Coverage check now passes with zero missing currencies across all live offers.
    const gapsAfter = await findUnmappedLiveWhopOffers({
      merchantId,
      liveOfferIds,
    });
    expect(gapsAfter).toEqual([]);

    // Re-running both helpers is strictly idempotent.
    const rerunEnsure = await ensureWhopOfferAccountingMappings({
      merchantId,
      offers: [
        { offerId: dynamicPack3Offer, productSku: ProductIds.CREDIT_PACK },
      ],
      logger,
    });
    const rerunBackfill = await backfillWhopOfferCurrencies({
      merchantId,
      logger,
    });
    expect(rerunEnsure.inserted).toBe(0);
    expect(rerunBackfill.inserted).toBe(0);
  });
});
