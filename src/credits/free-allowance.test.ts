/**
 * Tiered monthly free allowance: no account 20, account 40, account + CONFIRMED
 * newsletter subscription 90 (guests never get the newsletter bonus). Pure math + real-DB pool scenarios through
 * CreditRepository (balance reads, deductions, top-ups).
 * Requires the dev DB (PGlite socket or Postgres) - same as other repository tests.
 */

import { and, eq, inArray } from "drizzle-orm";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { getLanguageAndCountryFromLocale } from "next-vibe/core/i18n/core/language-utils";
import { success } from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import {
  leadLeadLinks,
  leads,
  userLeadLinks,
} from "next-vibe/identity/lead/db";
import { LeadSource, LeadStatus } from "next-vibe/identity/lead/enum";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { users } from "next-vibe/identity/user/db";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  createTestUser as createUnverifiedTestUser,
  deleteTestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";
import { afterAll, describe, expect, it, vi } from "vitest";

import { newsletterSubscriptions } from "@/newsletter/db";
import {
  NewsletterSubscriptionStatus,
  type NewsletterSubscriptionStatusValue,
} from "@/newsletter/enum";
import { FREE_CREDIT_ALLOWANCE } from "@/products/constants";

import { freePoolClaims } from "./anti-farming/db";
import { creditTransactions, creditWallets } from "./db";
import { CreditTransactionType } from "./enum";
import { FREE_GRANT_TIER_VERSION } from "./free-allowance";
import {
  computeFreeAllowance,
  computeFreeAvailable,
  computeFreeTopUp,
  computeGrandfatheredFreeCap,
  computeLegacyFreeAllowance,
} from "./free-allowance";
import { scopedTranslation } from "./i18n";
import { scopedTranslation as publicCapTranslation } from "./public-cap/i18n";
import { PublicCapRepository } from "./public-cap/repository";
import { CreditRepository } from "./repository";

const { guest, newsletterBonus } = FREE_CREDIT_ALLOWANCE;
// A USER pool stacks the lead's guest allowance under the signed-in grant:
// guest 20 + signedIn 20 = 40 base, +50 newsletter = 90.
const userBase = FREE_CREDIT_ALLOWANCE.guest + FREE_CREDIT_ALLOWANCE.signedIn;
const logger = createEndpointLogger(false, defaultLocale);
// DB cases sign up real accounts (signup sends its emails over SMTP, ~1s each,
// plus cold module loads on the first one): far past bun's 5s default.
const POOL_TEST_TIMEOUT_MS = 30_000;
const { t } = scopedTranslation.scopedT(defaultLocale);

function privateIp(): string {
  const octet = (): string => String(1 + Math.floor(Math.random() * 250));
  return `10.${octet()}.${octet()}.${octet()}`;
}

/** Account tiers need a verified email: these cases start verified */
async function createTestUser(
  email: string,
): ReturnType<typeof createUnverifiedTestUser> {
  const created = await createUnverifiedTestUser(email);
  if (created.success && !created.data.user.isPublic) {
    const userId = created.data.user.id;
    await db
      .update(users)
      .set({ emailVerified: true })
      .where(eq(users.id, userId));
    // A private network of its own: no guest spend from other tests behind
    // the shared test IP is carried over, and no subnet budget is shared
    const linked = await db
      .select({ leadId: userLeadLinks.leadId })
      .from(userLeadLinks)
      .where(eq(userLeadLinks.userId, userId));
    await db
      .update(leads)
      .set({ ipAddress: privateIp() })
      .where(
        inArray(
          leads.id,
          linked.map((l) => l.leadId),
        ),
      );
  }
  return created;
}

const createdLeadIds: string[] = [];
const createdUserIds: string[] = [];
const createdEmails: string[] = [];

function uniqueEmail(tag: string): string {
  return `free-allowance-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example-test.invalid`;
}

async function createGuestLead(): Promise<string> {
  const { language, country } = getLanguageAndCountryFromLocale(defaultLocale);
  const [lead] = await db
    .insert(leads)
    .values({
      businessName: "",
      status: LeadStatus.WEBSITE_USER,
      source: LeadSource.WEBSITE,
      country,
      language,
    })
    .returning({ id: leads.id });
  createdLeadIds.push(lead.id);
  return lead.id;
}

function guestUser(leadId: string): JwtPayloadType {
  return { isPublic: true, leadId, roles: [UserPermissionRole.PUBLIC] };
}

async function freeBalance(user: JwtPayloadType): Promise<number> {
  const res = await CreditRepository.getBalance(user, logger, t, defaultLocale);
  expect(res.success, JSON.stringify(res)).toBe(true);
  return res.success ? res.data.free : -1;
}

// Daily policy has its own tests. Keep these charges in the real wallet
// settlement path without consulting or updating the shared daily cap.
async function deductForAllowanceTest(
  user: JwtPayloadType,
  amount: number,
  feature: string,
): ReturnType<typeof CreditRepository.deductCreditsForFeature> {
  const { t: capT } = publicCapTranslation.scopedT(defaultLocale);
  const gate = vi.spyOn(PublicCapRepository, "gate").mockResolvedValue(
    success({
      remaining: amount,
      limitMessage: capT("repository.leadCapExceeded"),
    }),
  );
  const incrementSpend = vi
    .spyOn(PublicCapRepository, "incrementSpend")
    .mockResolvedValue(undefined);
  try {
    return await CreditRepository.deductCreditsForFeature(
      user,
      amount,
      feature,
      logger,
      t,
      defaultLocale,
    );
  } finally {
    incrementSpend.mockRestore();
    gate.mockRestore();
  }
}

async function spend(user: JwtPayloadType, amount: number): Promise<void> {
  const res = await deductForAllowanceTest(user, amount, "free-allowance-test");
  expect(res.success, JSON.stringify(res)).toBe(true);
}

async function addNewsletter(
  owner: { leadId?: string; userId?: string },
  confirmed: boolean,
): Promise<string> {
  const email = uniqueEmail("nl");
  createdEmails.push(email);
  await db.insert(newsletterSubscriptions).values({
    email,
    status: NewsletterSubscriptionStatus.SUBSCRIBED,
    leadId: owner.leadId ?? null,
    userId: owner.userId ?? null,
    confirmedAt: confirmed ? new Date() : null,
  });
  return email;
}

afterAll(async () => {
  if (createdEmails.length > 0) {
    await db
      .delete(newsletterSubscriptions)
      .where(inArray(newsletterSubscriptions.email, createdEmails));
  }
  if (createdUserIds.length > 0) {
    await db.delete(freePoolClaims).where(
      inArray(
        freePoolClaims.poolKey,
        createdUserIds.map((id) => `user:${id}`),
      ),
    );
  }
  for (const userId of createdUserIds) {
    await deleteTestUser(userId);
  }
  if (createdLeadIds.length > 0) {
    await db
      .delete(leadLeadLinks)
      .where(inArray(leadLeadLinks.leadId1, createdLeadIds));
    await db.delete(leads).where(inArray(leads.id, createdLeadIds));
  }
});

describe("free allowance math", () => {
  it("tiers: guest, guest+newsletter, user, user+newsletter", () => {
    expect(
      computeFreeAllowance({ isUserPool: false, hasConfirmedNewsletter: false }),
    ).toBe(20);
    // Account first: a guest pool never gets the newsletter bonus
    expect(
      computeFreeAllowance({ isUserPool: false, hasConfirmedNewsletter: true }),
    ).toBe(20);
    // User pool is ADDITIVE: lead 20 + user 20 = 40 base, +50 newsletter = 90.
    expect(
      computeFreeAllowance({ isUserPool: true, hasConfirmedNewsletter: false }),
    ).toBe(40);
    expect(
      computeFreeAllowance({ isUserPool: true, hasConfirmedNewsletter: true }),
    ).toBe(90);
  });

  it("tier cut: what was granted under the old tiers stays until the next refill", () => {
    const legacyAccount = computeLegacyFreeAllowance({
      isUserPool: true,
      hasConfirmedNewsletter: false,
    });
    expect(legacyAccount).toBe(70);
    // Existing account refilled at 70 before the cut keeps 70 this month
    expect(
      computeGrandfatheredFreeCap({
        allowance: 40,
        legacyAllowance: legacyAccount,
        legacyGrantedThisPeriod: 70,
      }),
    ).toBe(70);
    // Nothing granted under the old tiers (new month, new account): new cap
    expect(
      computeGrandfatheredFreeCap({
        allowance: 40,
        legacyAllowance: legacyAccount,
        legacyGrantedThisPeriod: 0,
      }),
    ).toBe(40);
    // Merged guest grants never stack past the old tier cap
    expect(
      computeGrandfatheredFreeCap({
        allowance: 40,
        legacyAllowance: legacyAccount,
        legacyGrantedThisPeriod: 140,
      }),
    ).toBe(70);
    // Never below the new cap
    expect(
      computeGrandfatheredFreeCap({
        allowance: 90,
        legacyAllowance: 90,
        legacyGrantedThisPeriod: 20,
      }),
    ).toBe(90);
  });

  it("available is capped by allowance minus period spending", () => {
    expect(
      computeFreeAvailable({
        allowance: 20,
        spentThisPeriod: 30,
        remainingInWallets: 10,
      }),
    ).toBe(0);
    expect(
      computeFreeAvailable({
        allowance: 50,
        spentThisPeriod: 15,
        remainingInWallets: 40,
      }),
    ).toBe(35);
  });

  it("top-up only fills what the cap still owes", () => {
    expect(
      computeFreeTopUp({
        allowance: 50,
        spentThisPeriod: 15,
        remainingInWallets: 5,
      }),
    ).toBe(30);
    expect(
      computeFreeTopUp({
        allowance: 20,
        spentThisPeriod: 0,
        remainingInWallets: 20,
      }),
    ).toBe(0);
  });
});

describe("free allowance pools (DB)", () => {
  it("guest pool gets the guest allowance", async () => {
    const leadId = await createGuestLead();
    expect(await freeBalance(guestUser(leadId))).toBe(guest);
  }, POOL_TEST_TIMEOUT_MS);

  it("rolls back a feature charge that exceeds the spendable balance", async () => {
    const leadId = await createGuestLead();
    const user = guestUser(leadId);
    const initialBalance = await freeBalance(user);
    expect(initialBalance).toBeGreaterThan(0);
    const feature = `partial-feature-charge-${leadId}`;
    const cost = initialBalance + 1;
    const result = await deductForAllowanceTest(user, cost, feature);
    expect(result.success).toBe(false);
    expect(!result.success && result.cause?.errorType.errorCode).toBe(400);
    expect(!result.success && result.cause?.message).toBe(
      t("errors.insufficientCredits", { cost }),
    );
    expect(await freeBalance(user)).toBe(initialBalance);
    const usage = await db
      .select({ id: creditTransactions.id })
      .from(creditTransactions)
      .where(eq(creditTransactions.feature, feature));
    expect(usage).toHaveLength(0);
  }, POOL_TEST_TIMEOUT_MS);

  it("guest pool: even a confirmed newsletter adds nothing (account first)", async () => {
    const leadId = await createGuestLead();
    const user = guestUser(leadId);
    expect(await freeBalance(user)).toBe(guest);

    const email = await addNewsletter({ leadId }, false);
    expect(await freeBalance(user)).toBe(guest);

    await db
      .update(newsletterSubscriptions)
      .set({ confirmedAt: new Date() })
      .where(eq(newsletterSubscriptions.email, email));
    expect(await freeBalance(user)).toBe(guest);
  }, POOL_TEST_TIMEOUT_MS);

  it("user pool: unconfirmed adds nothing; confirmed adds the bonus once", async () => {
    const created = await createTestUser(uniqueEmail("user-nl"));
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (!created.success) {
      return;
    }
    const user = created.data.user;
    createdUserIds.push(user.id);

    const email = await addNewsletter({ userId: user.id }, false);
    expect(await freeBalance(user)).toBe(userBase);

    await db
      .update(newsletterSubscriptions)
      .set({ confirmedAt: new Date() })
      .where(eq(newsletterSubscriptions.email, email));
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus);
    // Idempotent: repeated reads never stack a second bonus
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus);
  }, POOL_TEST_TIMEOUT_MS);

  it("signed-in user gets the user allowance, +bonus with a confirmed newsletter", async () => {
    const created = await createTestUser(uniqueEmail("user"));
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (!created.success) {
      return;
    }
    const user = created.data.user;
    createdUserIds.push(user.id);

    expect(await freeBalance(user)).toBe(userBase);
    await addNewsletter({ userId: user.id }, true);
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus);
  }, POOL_TEST_TIMEOUT_MS);

  it("linked leads share one cap - spending on both counts together", async () => {
    const a = await createGuestLead();
    const b = await createGuestLead();
    expect(await freeBalance(guestUser(a))).toBe(guest);
    expect(await freeBalance(guestUser(b))).toBe(guest);
    await spend(guestUser(a), 15);
    await spend(guestUser(b), 15);

    await db.insert(leadLeadLinks).values({
      leadId1: a,
      leadId2: b,
      linkReason: "test",
    });

    // 30 spent across the pool against the guest allowance -> nothing left on either device
    expect(await freeBalance(guestUser(a))).toBe(0);
    expect(await freeBalance(guestUser(b))).toBe(0);
  }, POOL_TEST_TIMEOUT_MS);

  it("guest -> user mid-month carries usage over (no double dipping)", async () => {
    const guestLead = await createGuestLead();
    const asGuest = guestUser(guestLead);
    expect(await freeBalance(asGuest)).toBe(guest);
    await spend(asGuest, 15);
    expect(await freeBalance(asGuest)).toBe(guest - 15);

    const created = await createTestUser(uniqueEmail("upgrade"));
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (!created.success) {
      return;
    }
    const user = created.data.user;
    createdUserIds.push(user.id);
    // Login on the guest's device links its lead into the user pool
    await db
      .insert(userLeadLinks)
      .values({ userId: user.id, leadId: guestLead, linkReason: "login" });

    expect(await freeBalance(user)).toBe(userBase - 15);

    // Guest's earlier newsletter claim (lead-owned) follows into the user pool
    await addNewsletter({ leadId: guestLead }, true);
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus - 15);
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus - 15);

    // Logged out on that device: display matches what deductions draw on
    // (account cap + account-wide spending, free credits only)
    const expected = userBase + newsletterBonus - 15;
    expect(await freeBalance(asGuest)).toBe(expected);
    const shown = await CreditRepository.getCreditBalanceForUser(
      asGuest,
      defaultLocale,
      logger,
      t,
    );
    expect(shown.success && shown.data.free).toBe(expected);
    expect(shown.success && shown.data.total).toBe(expected);
    await spend(asGuest, 5);
    expect(await freeBalance(user)).toBe(expected - 5);
  }, POOL_TEST_TIMEOUT_MS);

  it("existing user under the old cap is topped up to the new cap on next activity (not double-granted, prior spend carries)", async () => {
    const created = await createTestUser(uniqueEmail("existing"));
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (!created.success) {
      return;
    }
    const user = created.data.user;
    createdUserIds.push(user.id);
    // Create the lead's wallet by accessing it as a guest first (free credits
    // live only on lead wallets, created lazily on access), then link it into
    // the user pool - the same path a real login takes.
    const leadId = await createGuestLead();
    expect(await freeBalance(guestUser(leadId))).toBe(guest);
    await db
      .insert(userLeadLinks)
      .values({ userId: user.id, leadId, linkReason: "login" });

    // Fresh account already converges to the new additive base on first read.
    expect(await freeBalance(user)).toBe(userBase);

    const now = new Date();
    const periodId = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const [wallet] = await db
      .select({ id: creditWallets.id })
      .from(creditWallets)
      .where(eq(creditWallets.leadId, leadId))
      .limit(1);
    expect(wallet).toBeDefined();
    if (!wallet) {
      return;
    }

    // Simulate an EXISTING user left mid-period under the OLD, lower cap: wipe
    // this period's grant rows (so grantedThisPeriod reflects only the old cap)
    // and force stored free credits down to the old amount. No usage yet.
    const oldCap = 20;
    await db
      .delete(creditTransactions)
      .where(
        and(
          eq(creditTransactions.walletId, wallet.id),
          eq(creditTransactions.freePeriodId, periodId),
          eq(creditTransactions.type, CreditTransactionType.FREE_GRANT),
        ),
      );
    await db
      .update(creditWallets)
      .set({ freeCreditsRemaining: oldCap })
      .where(eq(creditWallets.id, wallet.id));

    // Next activity recomputes the allowance (40) and lazily tops up the delta,
    // never beyond the cap.
    expect(await freeBalance(user)).toBe(userBase);

    // Prior spend carries: after spending 15, the balance is cap - spent = 25.
    await spend(user, 15);
    expect(await freeBalance(user)).toBe(userBase - 15);

    // Confirming the newsletter lifts the ceiling to 90; still minus prior spend.
    await addNewsletter({ userId: user.id }, true);
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus - 15);
    // Idempotent: repeated reads never push past the cap.
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus - 15);
  }, POOL_TEST_TIMEOUT_MS);

  it("zeroed or spent free credits are never regenerated by the top-up", async () => {
    const leadId = await createGuestLead();
    const user = guestUser(leadId);
    expect(await freeBalance(user)).toBe(guest);
    await db
      .update(creditWallets)
      .set({ freeCreditsRemaining: 0 })
      .where(eq(creditWallets.leadId, leadId));
    expect(await freeBalance(user)).toBe(0);
  }, POOL_TEST_TIMEOUT_MS);

  it("unsubscribe + resubscribe never pays the bonus twice in a period", async () => {
    const created = await createTestUser(uniqueEmail("user-resub"));
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (!created.success) {
      return;
    }
    const user = created.data.user;
    createdUserIds.push(user.id);
    const email = await addNewsletter({ userId: user.id }, true);
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus);
    await spend(user, 30);
    const afterSpend = userBase + newsletterBonus - 30;
    expect(await freeBalance(user)).toBe(afterSpend);

    const setStatus = async (
      status: typeof NewsletterSubscriptionStatusValue,
    ): Promise<void> => {
      await db
        .update(newsletterSubscriptions)
        .set({ status })
        .where(eq(newsletterSubscriptions.email, email));
    };
    await setStatus(NewsletterSubscriptionStatus.UNSUBSCRIBED);
    expect(await freeBalance(user)).toBe(userBase - 30);
    // Back on: the cap returns, the spend still counts. No fresh +bonus.
    await setStatus(NewsletterSubscriptionStatus.SUBSCRIBED);
    expect(await freeBalance(user)).toBe(afterSpend);
  }, POOL_TEST_TIMEOUT_MS);

  it("existing account refilled at the old 70 keeps it this month, drops to 40 at the next refill", async () => {
    const created = await createTestUser(uniqueEmail("legacy-70"));
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (!created.success) {
      return;
    }
    const user = created.data.user;
    createdUserIds.push(user.id);
    const leadId = await createGuestLead();
    expect(await freeBalance(guestUser(leadId))).toBe(guest);
    await db
      .insert(userLeadLinks)
      .values({ userId: user.id, leadId, linkReason: "login" });
    expect(await freeBalance(user)).toBe(userBase);

    const now = new Date();
    const periodId = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const [wallet] = await db
      .select({ id: creditWallets.id })
      .from(creditWallets)
      .where(eq(creditWallets.leadId, leadId))
      .limit(1);
    expect(wallet).toBeDefined();
    if (!wallet) {
      return;
    }

    // Replace this period's grants with one refill made by the OLD code:
    // 70 credits, no tierVersion stamp.
    const legacyCap = 70;
    await db
      .delete(creditTransactions)
      .where(
        and(
          eq(creditTransactions.walletId, wallet.id),
          eq(creditTransactions.freePeriodId, periodId),
          eq(creditTransactions.type, CreditTransactionType.FREE_GRANT),
        ),
      );
    await db.insert(creditTransactions).values({
      walletId: wallet.id,
      amount: legacyCap,
      balanceAfter: legacyCap,
      type: CreditTransactionType.FREE_GRANT,
      freePeriodId: periodId,
      metadata: { reason: "monthly_reset", freeCreditsRemaining: legacyCap },
    });
    await db
      .update(creditWallets)
      .set({ freeCreditsRemaining: legacyCap })
      .where(eq(creditWallets.id, wallet.id));

    // No clawback mid-month
    expect(await freeBalance(user)).toBe(legacyCap);
    await spend(user, 10);
    expect(await freeBalance(user)).toBe(legacyCap - 10);

    // Move the whole pool to last month: the next read is the monthly refill
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15);
    const lastPeriodId = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}`;
    const poolLeadIds = (
      await db
        .select({ leadId: userLeadLinks.leadId })
        .from(userLeadLinks)
        .where(eq(userLeadLinks.userId, user.id))
    ).map((r) => r.leadId);
    const poolWalletIds = (
      await db
        .select({ id: creditWallets.id })
        .from(creditWallets)
        .where(inArray(creditWallets.leadId, poolLeadIds))
    ).map((r) => r.id);
    await db
      .update(creditTransactions)
      .set({ freePeriodId: lastPeriodId })
      .where(
        and(
          inArray(creditTransactions.walletId, poolWalletIds),
          eq(creditTransactions.freePeriodId, periodId),
        ),
      );
    await db
      .update(creditWallets)
      .set({ freePeriodStart: lastMonth, freePeriodId: lastPeriodId })
      .where(inArray(creditWallets.id, poolWalletIds));

    expect(await freeBalance(user)).toBe(userBase);
    // Newsletter still lifts the new base to 90
    await addNewsletter({ userId: user.id }, true);
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus);
  }, POOL_TEST_TIMEOUT_MS);
});

/**
 * One account = one free pool: its user-linked leads, converted leads and every
 * guest lead connected to them through lead_lead_links share the account cap.
 */
describe("account pool membership (DB)", () => {
  async function newAccount(tag: string): Promise<JwtPayloadType | null> {
    const created = await createTestUser(uniqueEmail(tag));
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (!created.success) {
      return null;
    }
    createdUserIds.push(created.data.user.id);
    return created.data.user;
  }

  function userIdOf(user: JwtPayloadType): string {
    return user.isPublic ? "" : user.id;
  }

  async function linkLeads(
    a: string,
    b: string,
    linkReason: "test" | "ip_match" = "test",
  ): Promise<void> {
    await db.insert(leadLeadLinks).values({ leadId1: a, leadId2: b, linkReason });
  }

  async function linkToUser(
    user: JwtPayloadType,
    leadId: string,
    linkReason: "signup" | "login",
  ): Promise<void> {
    await db
      .insert(userLeadLinks)
      .values({ userId: userIdOf(user), leadId, linkReason });
  }

  it("guest devices linked to each other, then signup on one: guest spend on both counts against the account", async () => {
    const deviceA = await createGuestLead();
    const deviceB = await createGuestLead();
    await linkLeads(deviceA, deviceB);
    expect(await freeBalance(guestUser(deviceA))).toBe(guest);
    await spend(guestUser(deviceA), 5);
    await spend(guestUser(deviceB), 7);
    expect(await freeBalance(guestUser(deviceB))).toBe(guest - 12);

    const user = await newAccount("pool-signup");
    if (!user) {
      return;
    }
    await linkToUser(user, deviceA, "signup");

    // Not 20 + 40 fresh: one account cap minus everything spent as a guest
    expect(await freeBalance(user)).toBe(userBase - 12);
    // Device B never logged in, but it is the same person: same pool
    expect(await freeBalance(guestUser(deviceB))).toBe(userBase - 12);
    await spend(guestUser(deviceB), 3);
    expect(await freeBalance(user)).toBe(userBase - 15);
    expect(await freeBalance(guestUser(deviceA))).toBe(userBase - 15);
  }, POOL_TEST_TIMEOUT_MS);

  it("login on a second device: that device's guest spend joins the pool, no extra 20", async () => {
    const user = await newAccount("pool-second-device");
    if (!user) {
      return;
    }
    const first = await createGuestLead();
    expect(await freeBalance(guestUser(first))).toBe(guest);
    await linkToUser(user, first, "signup");
    expect(await freeBalance(user)).toBe(userBase);
    await spend(user, 10);

    // New device browses as a guest first (its own fresh 20), then logs in
    const second = await createGuestLead();
    expect(await freeBalance(guestUser(second))).toBe(guest);
    await spend(guestUser(second), 4);
    await linkToUser(user, second, "login");

    expect(await freeBalance(user)).toBe(userBase - 14);
    expect(await freeBalance(guestUser(second))).toBe(userBase - 14);
  }, POOL_TEST_TIMEOUT_MS);

  it("logout on a linked device keeps drawing on the account pool (no fresh guest 20)", async () => {
    const user = await newAccount("pool-logout");
    if (!user) {
      return;
    }
    const device = await createGuestLead();
    expect(await freeBalance(guestUser(device))).toBe(guest);
    await linkToUser(user, device, "signup");
    await spend(user, userBase - 2);
    expect(await freeBalance(user)).toBe(2);

    // Logged out: same lead, same exhausted pool
    expect(await freeBalance(guestUser(device))).toBe(2);
    // Sharing the IP is not proof of being the same person: a guest device
    // only IP-linked to the account's device keeps its own guest pool
    const sameIp = await createGuestLead();
    await linkLeads(sameIp, device, "ip_match");
    expect(await freeBalance(guestUser(sameIp))).toBe(guest);
    expect(await freeBalance(user)).toBe(2);
  }, POOL_TEST_TIMEOUT_MS);

  it("a lead converted into the account (converted_user_id) shares the pool", async () => {
    const user = await newAccount("pool-converted");
    if (!user) {
      return;
    }
    const primary = await createGuestLead();
    expect(await freeBalance(guestUser(primary))).toBe(guest);
    await linkToUser(user, primary, "signup");
    const converted = await createGuestLead();
    expect(await freeBalance(guestUser(converted))).toBe(guest);
    await spend(guestUser(converted), 6);
    await db
      .update(leads)
      .set({ convertedUserId: userIdOf(user) })
      .where(eq(leads.id, converted));
    try {
      expect(await freeBalance(user)).toBe(userBase - 6);
      expect(await freeBalance(guestUser(converted))).toBe(userBase - 6);
    } finally {
      await db
        .update(leads)
        .set({ convertedUserId: null })
        .where(eq(leads.id, converted));
    }
  }, POOL_TEST_TIMEOUT_MS);

  it("two accounts behind one IP never merge pools", async () => {
    const userX = await newAccount("pool-x");
    const userY = await newAccount("pool-y");
    if (!userX || !userY) {
      return;
    }
    const leadX = await createGuestLead();
    const leadY = await createGuestLead();
    expect(await freeBalance(guestUser(leadX))).toBe(guest);
    expect(await freeBalance(guestUser(leadY))).toBe(guest);
    await linkToUser(userX, leadX, "signup");
    await linkToUser(userY, leadY, "signup");
    await linkLeads(leadX, leadY);

    await spend(userX, 11);
    expect(await freeBalance(userX)).toBe(userBase - 11);
    expect(await freeBalance(userY)).toBe(userBase);
    expect(await freeBalance(guestUser(leadY))).toBe(userBase);
  }, POOL_TEST_TIMEOUT_MS);

  it("tier cut: old 70 on the account plus an old guest grant on a linked device stays capped at 70", async () => {
    const user = await newAccount("pool-legacy");
    if (!user) {
      return;
    }
    const accountLead = await createGuestLead();
    const guestDevice = await createGuestLead();
    expect(await freeBalance(guestUser(accountLead))).toBe(guest);
    expect(await freeBalance(guestUser(guestDevice))).toBe(guest);
    await linkToUser(user, accountLead, "signup");
    await linkLeads(accountLead, guestDevice);
    expect(await freeBalance(user)).toBe(userBase);

    const now = new Date();
    const periodId = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const wallets = await db
      .select({ id: creditWallets.id, leadId: creditWallets.leadId })
      .from(creditWallets)
      .where(inArray(creditWallets.leadId, [accountLead, guestDevice]));
    const walletIds = wallets.map((w) => w.id);
    const accountWallet = wallets.find((w) => w.leadId === accountLead);
    const deviceWallet = wallets.find((w) => w.leadId === guestDevice);
    expect(accountWallet && deviceWallet).toBeTruthy();
    if (!accountWallet || !deviceWallet) {
      return;
    }

    // Rewrite this period as the OLD code left it: 70 on the account lead,
    // 20 on the guest device, no tierVersion stamps
    await db
      .delete(creditTransactions)
      .where(
        and(
          inArray(creditTransactions.walletId, walletIds),
          eq(creditTransactions.freePeriodId, periodId),
          eq(creditTransactions.type, CreditTransactionType.FREE_GRANT),
        ),
      );
    for (const [walletId, amount] of [
      [accountWallet.id, 70],
      [deviceWallet.id, guest],
    ] as const) {
      await db.insert(creditTransactions).values({
        walletId,
        amount,
        balanceAfter: amount,
        type: CreditTransactionType.FREE_GRANT,
        freePeriodId: periodId,
        metadata: { reason: "monthly_reset", freeCreditsRemaining: amount },
      });
      await db
        .update(creditWallets)
        .set({ freeCreditsRemaining: amount })
        .where(eq(creditWallets.id, walletId));
    }

    // Old account cap kept this month, never 70 + 20
    expect(await freeBalance(user)).toBe(70);
    expect(await freeBalance(guestUser(guestDevice))).toBe(70);
    await spend(guestUser(guestDevice), 5);
    expect(await freeBalance(user)).toBe(65);

    // New-tier grants never count toward the grace
    const [stamped] = await db
      .select({ metadata: creditTransactions.metadata })
      .from(creditTransactions)
      .where(
        and(
          inArray(creditTransactions.walletId, walletIds),
          eq(creditTransactions.type, CreditTransactionType.FREE_GRANT),
        ),
      )
      .limit(1);
    expect(stamped).toBeDefined();
    expect(FREE_GRANT_TIER_VERSION).toBe(2);
  }, POOL_TEST_TIMEOUT_MS);
});

/**
 * Every free grant is a real transaction row in the history, and spending on
 * the pool's other devices shows as one summary row: the free balance is the
 * sum of the history.
 */
describe("free grants in transaction history (DB)", () => {
  async function history(
    user: JwtPayloadType,
  ): Promise<{ type: string; amount: number }[]> {
    const res = await CreditRepository.getTransactionHistory(
      { paginationInfo: { page: 1, limit: 100 } },
      user,
      logger,
      t,
      defaultLocale,
    );
    expect(res.success, JSON.stringify(res)).toBe(true);
    return res.success
      ? res.data.transactions.map((r) => ({
          type: r.type ?? "",
          amount: r.amount,
        }))
      : [];
  }

  function sum(rows: { amount: number }[]): number {
    return Math.round(rows.reduce((s, r) => s + r.amount, 0) * 1e6) / 1e6;
  }

  function labels(rows: { type: string }[]): string[] {
    return rows.map((r) => r.type);
  }

  async function account(tag: string): Promise<JwtPayloadType | null> {
    const created = await createTestUser(uniqueEmail(tag));
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (!created.success) {
      return null;
    }
    createdUserIds.push(created.data.user.id);
    return created.data.user;
  }

  async function linkDevice(
    user: JwtPayloadType,
    linkReason: "signup" | "login",
  ): Promise<string> {
    const leadId = await createGuestLead();
    expect(await freeBalance(guestUser(leadId))).toBe(guest);
    await db.insert(userLeadLinks).values({
      userId: user.isPublic ? "" : user.id,
      leadId,
      linkReason,
    });
    return leadId;
  }

  it("guest: the first-visit grant is a row and history sums to the balance", async () => {
    const leadId = await createGuestLead();
    const asGuest = guestUser(leadId);
    expect(await freeBalance(asGuest)).toBe(guest);
    await spend(asGuest, 5);
    const rows = await history(asGuest);
    expect(labels(rows)).toContain(t("historyLabels.freeGuest"));
    expect(sum(rows)).toBe(await freeBalance(asGuest));
  }, POOL_TEST_TIMEOUT_MS);

  it("account, then account + newsletter: upgrade and bonus rows, history sums to the balance", async () => {
    const user = await account("hist-account");
    if (!user) {
      return;
    }
    await linkDevice(user, "signup");
    expect(await freeBalance(user)).toBe(userBase);
    await spend(user, 3);

    let rows = await history(user);
    expect(labels(rows)).toContain(t("historyLabels.freeGuest"));
    expect(labels(rows)).toContain(t("historyLabels.accountUpgrade"));
    expect(sum(rows)).toBe(userBase - 3);
    expect(sum(rows)).toBe(await freeBalance(user));

    await addNewsletter({ userId: user.isPublic ? "" : user.id }, true);
    expect(await freeBalance(user)).toBe(userBase + newsletterBonus - 3);
    rows = await history(user);
    const bonus = rows.filter(
      (r) => r.type === t("historyLabels.newsletterBonus"),
    );
    expect(bonus).toEqual([
      { type: t("historyLabels.newsletterBonus"), amount: newsletterBonus },
    ]);
    expect(sum(rows)).toBe(await freeBalance(user));

    // Reading history again never mints another grant
    const again = await history(user);
    expect(again.length).toBe(rows.length);
  }, POOL_TEST_TIMEOUT_MS);

  it("linked devices: the other device's spend shows as one row, labelled by who reads it", async () => {
    const user = await account("hist-devices");
    if (!user) {
      return;
    }
    const deviceA = await linkDevice(user, "signup");
    const deviceB = await linkDevice(user, "login");
    expect(await freeBalance(user)).toBe(userBase);

    // Logged out on A spends; logged out on B reads its history
    await spend(guestUser(deviceA), 6);
    await spend(guestUser(deviceB), 2);
    const onB = await history(guestUser(deviceB));
    expect(onB).toContainEqual({
      type: t("historyLabels.linkedAccount"),
      amount: -6,
    });
    expect(sum(onB)).toBe(await freeBalance(guestUser(deviceB)));
    expect(sum(onB)).toBe(userBase - 8);

    // Signed in (neither device is the session lead): both show as other devices
    const signedIn = await history(user);
    expect(signedIn).toContainEqual({
      type: t("historyLabels.otherDevices"),
      amount: -8,
    });
    expect(sum(signedIn)).toBe(await freeBalance(user));
  }, POOL_TEST_TIMEOUT_MS);

  it("monthly refill is one grant row per pool and month, even under concurrent reads", async () => {
    const user = await account("hist-refill");
    if (!user) {
      return;
    }
    await linkDevice(user, "signup");
    expect(await freeBalance(user)).toBe(userBase);

    const now = new Date();
    const periodId = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15);
    const lastPeriodId = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, "0")}`;
    const poolLeadIds = (
      await db
        .select({ leadId: userLeadLinks.leadId })
        .from(userLeadLinks)
        .where(eq(userLeadLinks.userId, user.isPublic ? "" : user.id))
    ).map((r) => r.leadId);
    const poolWalletIds = (
      await db
        .select({ id: creditWallets.id })
        .from(creditWallets)
        .where(inArray(creditWallets.leadId, poolLeadIds))
    ).map((r) => r.id);
    await db
      .update(creditTransactions)
      .set({ freePeriodId: lastPeriodId })
      .where(
        and(
          inArray(creditTransactions.walletId, poolWalletIds),
          eq(creditTransactions.freePeriodId, periodId),
        ),
      );
    await db
      .update(creditWallets)
      .set({ freePeriodStart: lastMonth, freePeriodId: lastPeriodId })
      .where(inArray(creditWallets.id, poolWalletIds));

    const balances = await Promise.all(
      Array.from({ length: 5 }, () => freeBalance(user)),
    );
    expect(balances).toEqual(Array.from({ length: 5 }, () => userBase));
    const refills = await db
      .select({ amount: creditTransactions.amount })
      .from(creditTransactions)
      .where(
        and(
          inArray(creditTransactions.walletId, poolWalletIds),
          eq(creditTransactions.freePeriodId, periodId),
          eq(creditTransactions.type, CreditTransactionType.FREE_GRANT),
        ),
      );
    expect(refills).toEqual([{ amount: userBase }]);
    const rows = await history(user);
    expect(labels(rows)).toContain(t("historyLabels.monthlyAccount"));
  }, POOL_TEST_TIMEOUT_MS);
});
