/** Email verification, newsletter eligibility and signup guest-spend carryover. */

import "server-only";

import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lte,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { coreEnv } from "next-vibe/core/env";
import { isPrivateAddress } from "next-vibe/core/utils/ssrf-guard";
import { db } from "next-vibe/database";
import { Environment } from "next-vibe/env/env-util";
import { leads, userLeadLinks } from "next-vibe/identity/lead/db";
import { ipPoolKey, ipSubnetKey } from "next-vibe/identity/lead/ip-key";
import { users } from "next-vibe/identity/user/db";
import { canUseAccountWithEmail } from "next-vibe/identity/user/email-access";
import type { EndpointLogger } from "next-vibe/logger/types";

import { hostingAsnForIp } from "@/leads/geo/asn/lookup";

import { creditPacks, creditTransactions, creditWallets } from "../db";
import { CreditPackType, CreditTransactionType } from "../enum";
import { poolNewsletterConfirmedAt } from "../free-allowance";
import {
  FREE_POOL_CLAIMS_START,
  NEWSLETTER_BONUS_CLAIMS_START,
  NEWSLETTER_BONUSES_PER_NETWORK_PER_MONTH,
  SIGNUP_GUEST_SPEND_LOOKBACK_HOURS,
} from "./config";
import { type FreePoolClaimKind, freePoolClaims } from "./db";
import { protectionEnv } from "./env";
import { recordAntiFarmingEvent } from "./events";

/** Why an account pool gets (or does not get) its free tiers */
export type AccountFreeAccess = "active" | "verifyEmail" | "sharedPool";

/** Which free-pool guards run (env toggles in ./env.ts) */
export interface FreePoolGuards {
  /** daily account pools per hosting/VPN ASN */
  asnBudget: boolean;
  /** exact-IP link to a recently granted account: off, IP alone, or IP + user agent */
  ipLink: "off" | "ip" | "ip_ua";
  /** one new newsletter bonus per network per month */
  newsletterNetwork: boolean;
}

export function freePoolGuardsFromEnv(): FreePoolGuards {
  return {
    asnBudget: protectionEnv.FREE_ASN_BUDGET_MODE === "enforce",
    ipLink:
      protectionEnv.FREE_IP_LINK_MODE === "enforce"
        ? protectionEnv.FREE_IP_LINK_RULES
        : "off",
    newsletterNetwork: protectionEnv.FREE_NEWSLETTER_NETWORK_MODE === "enforce",
  };
}

const leadIp = sql<
  string | null
>`COALESCE(${leads.ipAddress}, ${leads.metadata}->>'ipAddress')`;

function monthPeriod(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** The IP the account signed up from (its signup lead, else its first lead) */
async function accountSignupIp(userId: string): Promise<string | null> {
  const [row] = await db
    .select({ ip: leadIp })
    .from(userLeadLinks)
    .innerJoin(leads, eq(leads.id, userLeadLinks.leadId))
    .where(and(eq(userLeadLinks.userId, userId), isNotNull(leadIp)))
    .orderBy(
      sql`CASE WHEN ${userLeadLinks.linkReason} = 'signup' THEN 0 ELSE 1 END`,
      userLeadLinks.createdAt,
    )
    .limit(1);
  return row?.ip ?? null;
}

/**
 * Claim a slot in the subnet's budget for this pool and period.
 * Idempotent per pool + period; returns whether the pool may have free credits.
 */
async function claimSlot(
  {
    kind,
    subnet,
    period,
    poolKey,
    limit,
  }: {
    kind: "newsletter";
    subnet: string;
    period: string;
    poolKey: string;
    limit: number;
  },
  logger: EndpointLogger,
): Promise<boolean> {
  const [existing] = await db
    .select({ granted: freePoolClaims.granted })
    .from(freePoolClaims)
    .where(
      and(
        eq(freePoolClaims.kind, kind),
        eq(freePoolClaims.period, period),
        eq(freePoolClaims.poolKey, poolKey),
      ),
    )
    .limit(1);
  if (existing) {
    return existing.granted;
  }
  const [{ used }] = await db
    .select({ used: sql<number>`count(*)::int` })
    .from(freePoolClaims)
    .where(
      and(
        eq(freePoolClaims.kind, kind),
        eq(freePoolClaims.subnet, subnet),
        eq(freePoolClaims.period, period),
        eq(freePoolClaims.granted, true),
      ),
    );
  const granted = used < limit;
  const [inserted] = await db
    .insert(freePoolClaims)
    .values({ kind, subnet, period, poolKey, granted })
    .onConflictDoNothing()
    .returning({ granted: freePoolClaims.granted });
  if (!inserted) {
    // A concurrent request claimed first: its decision wins
    const [winner] = await db
      .select({ granted: freePoolClaims.granted })
      .from(freePoolClaims)
      .where(
        and(
          eq(freePoolClaims.kind, kind),
          eq(freePoolClaims.period, period),
          eq(freePoolClaims.poolKey, poolKey),
        ),
      )
      .limit(1);
    return winner?.granted ?? granted;
  }
  if (!granted) {
    await recordAntiFarmingEvent(
      { kind: "newsletter_network_limit", subnet },
      logger,
    );
  }
  return granted;
}

/** Budget key of a hosting/VPN network, or null for any other network */
async function hostingNetworkKey(
  ip: string | null,
  logger: EndpointLogger,
): Promise<string | null> {
  if (!ip || isPrivateAddress(ip)) {
    return null;
  }
  const asn = await hostingAsnForIp(ip, logger);
  return asn ? `asn:${String(asn)}` : null;
}

/** The pool's claim of this kind for this period, if any */
async function existingClaim(
  kind: FreePoolClaimKind,
  period: string,
  poolKey: string,
): Promise<{ granted: boolean } | undefined> {
  const [row] = await db
    .select({ granted: freePoolClaims.granted })
    .from(freePoolClaims)
    .where(
      and(
        eq(freePoolClaims.kind, kind),
        eq(freePoolClaims.period, period),
        eq(freePoolClaims.poolKey, poolKey),
      ),
    )
    .limit(1);
  return row;
}

/** Did the account ever get a granted claim of this kind? */
async function everGrantedClaim(
  kind: FreePoolClaimKind,
  poolKey: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: freePoolClaims.id })
    .from(freePoolClaims)
    .where(
      and(
        eq(freePoolClaims.kind, kind),
        eq(freePoolClaims.poolKey, poolKey),
        eq(freePoolClaims.granted, true),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** Did the account ever buy credits (one-off pack or subscription)? */
async function hasPurchased(userId: string): Promise<boolean> {
  const [purchase] = await db
    .select({ id: creditPacks.id })
    .from(creditPacks)
    .innerJoin(creditWallets, eq(creditWallets.id, creditPacks.walletId))
    .where(
      and(
        eq(creditWallets.userId, userId),
        inArray(creditPacks.type, [
          CreditPackType.PERMANENT,
          CreditPackType.SUBSCRIPTION,
        ]),
      ),
    )
    .limit(1);
  return purchase !== undefined;
}

/** Eligible accounts draw from their own or a related free pool. */
export async function resolveAccountFreeAccess(
  userId: string,
): Promise<AccountFreeAccess> {
  const [user] = await db
    .select({ allowed: canUseAccountWithEmail() })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user?.allowed ? "active" : "verifyEmail";
}

/**
 * Does the account get its newsletter bonus? Needs a confirmed subscription
 * (the double opt-in link clicked). A subscription confirmed since
 * NEWSLETTER_BONUS_CLAIMS_START on an account created under the anti-farming
 * rules also needs a slot in its network's monthly newsletter budget
 * (NEWSLETTER_BONUSES_PER_NETWORK_PER_MONTH; network = hosting ASN, else the
 * signup subnet). A granted bonus stays; a purchase skips the budget.
 * Loopback/private signup IPs are exempt.
 */
export async function resolveNewsletterBonus(
  { userId, leadIds }: { userId: string; leadIds: string[] },
  logger: EndpointLogger,
  guards: FreePoolGuards = freePoolGuardsFromEnv(),
): Promise<boolean> {
  const confirmedAt = await poolNewsletterConfirmedAt({ userId, leadIds });
  if (!confirmedAt) {
    return false;
  }
  if (!guards.newsletterNetwork) {
    return true;
  }
  if (confirmedAt < NEWSLETTER_BONUS_CLAIMS_START) {
    return true;
  }
  if (!(await isBudgetedAccount(userId))) {
    return true;
  }
  const poolKey = `user:${userId}`;
  if (await everGrantedClaim("newsletter", poolKey)) {
    return true;
  }
  if (await hasPurchased(userId)) {
    return true;
  }
  const signupIp = await accountSignupIp(userId);
  if (!signupIp || isPrivateAddress(signupIp)) {
    return true;
  }
  const network =
    (await hostingNetworkKey(signupIp, logger)) ?? ipSubnetKey(signupIp);
  if (!network) {
    return true;
  }
  return await claimSlot(
    {
      kind: "newsletter",
      subnet: network,
      period: monthPeriod(new Date()),
      poolKey,
      limit: NEWSLETTER_BONUSES_PER_NETWORK_PER_MONTH,
    },
    logger,
  );
}

/**
 * True when the account's confirmed newsletter bonus was refused this month
 * because its network already got one (read-only: the balance read made the
 * claim). Lets the bonus UI say so instead of showing "active".
 */
export async function isNewsletterBonusNetworkLimited(
  userId: string,
  now: Date = new Date(),
  guards: FreePoolGuards = freePoolGuardsFromEnv(),
): Promise<boolean> {
  if (!guards.newsletterNetwork) {
    return false;
  }
  const poolKey = `user:${userId}`;
  const claim = await existingClaim("newsletter", monthPeriod(now), poolKey);
  if (!claim || claim.granted) {
    return false;
  }
  // Same exits as resolveNewsletterBonus: a buyer or an earlier grant keeps it
  return !(
    (await everGrantedClaim("newsletter", poolKey)) ||
    (await hasPurchased(userId))
  );
}

/**
 * True when the account was created under the anti-farming rules
 * (FREE_POOL_CLAIMS_START or later). Such accounts get no free credits at all
 * until their email is verified. Unknown users count as budgeted.
 */
export async function isBudgetedAccount(userId: string): Promise<boolean> {
  const [user] = await db
    .select({ createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return !user || user.createdAt >= FREE_POOL_CLAIMS_START;
}

/**
 * Account tier an unverified account created before FREE_POOL_CLAIMS_START
 * already received in the current monthly period: it keeps that cap until the
 * next refill, then needs a verified email like every new account.
 * Counts grants made under the current tiers (tier stamped on the row);
 * pre-2026-11 grants are kept by computeGrandfatheredFreeCap.
 * Returns 0 when the account is newer or got no account tier this period.
 */
export async function grandfatheredUnverifiedCap({
  userId,
  leadWalletIds,
  now = new Date(),
}: {
  userId: string;
  leadWalletIds: string[];
  now?: Date;
}): Promise<number> {
  if (leadWalletIds.length === 0) {
    return 0;
  }
  const [user] = await db
    .select({ createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || user.createdAt >= FREE_POOL_CLAIMS_START) {
    return 0;
  }
  const meta = creditTransactions.metadata;
  const [row] = await db
    .select({
      cap: sql<
        string | null
      >`max(COALESCE((${meta}->>'totalPoolFreeCredits')::numeric, ${creditTransactions.amount}))`,
    })
    .from(creditTransactions)
    .where(
      and(
        inArray(creditTransactions.walletId, leadWalletIds),
        eq(creditTransactions.freePeriodId, monthPeriod(now)),
        eq(creditTransactions.type, CreditTransactionType.FREE_GRANT),
        isNotNull(sql`${meta}->>'tierVersion'`),
        inArray(sql`${meta}->>'tier'`, ["account", "accountNewsletter"]),
      ),
    );
  return Math.max(0, Number(row?.cap ?? 0));
}

/** Production guests need a real client identity to receive free credits. */
export async function claimGuestPool(
  leadId: string,
  logger: EndpointLogger | undefined,
  production: boolean = coreEnv.NODE_ENV === Environment.PRODUCTION &&
    !coreEnv.IS_PREVIEW_MODE,
): Promise<boolean> {
  const [lead] = await db
    .select({ ip: leadIp, isBot: leads.isBot })
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);
  if (lead?.isBot) {
    return false;
  }
  if (production && !ipSubnetKey(lead?.ip)) {
    logger?.warn("Guest pool without a client IP gets no free credits", {
      leadId,
    });
    if (logger) {
      await recordAntiFarmingEvent({ kind: "subnet_guest_limit" }, logger);
    }
    return false;
  }
  return true;
}

/**
 * Free credits guests spent from the account's signup IP in the 24 h before
 * the account was created, on leads outside the account's pool. Counted once
 * against the new account (a signed-in user cannot start fresh after burning
 * an incognito guest pool).
 *
 * Only real guest spend counts, and each guest row only once per IP:
 * - carryover rows are bookkeeping, never spend (counting them doubled the
 *   charge with every signup from one browser, 2026-11-16)
 * - leads linked to an account are that account's spend, not guest spend
 * - rows up to the last carryover's `carriedUntil` at this IP were already
 *   counted against an earlier account
 */
export async function signupGuestCarryover({
  userId,
  poolLeadIds,
}: {
  userId: string;
  poolLeadIds: string[];
}): Promise<{ amount: number; carriedUntil: Date } | null> {
  const [user] = await db
    .select({ createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) {
    return null;
  }
  const ip = await accountSignupIp(userId);
  const key = ipPoolKey(ip);
  if (!ip || !key) {
    return null;
  }
  const sameIp = or(sql`${leads.metadata}->>'ipKey' = ${key}`, eq(leadIp, ip));
  const isCarryover = sql`(${creditTransactions.metadata}->>'signupCarryover') = 'true'`;
  const lookbackFrom = new Date(
    user.createdAt.getTime() - SIGNUP_GUEST_SPEND_LOOKBACK_HOURS * 3_600_000,
  );
  const [watermark] = await db
    .select({
      until: sql<
        string | null
      >`max(COALESCE((${creditTransactions.metadata}->>'carriedUntil')::timestamptz, ${creditTransactions.createdAt}))`,
    })
    .from(creditTransactions)
    .innerJoin(creditWallets, eq(creditWallets.id, creditTransactions.walletId))
    .innerJoin(leads, eq(leads.id, creditWallets.leadId))
    .where(
      and(
        sameIp,
        isCarryover,
        eq(creditTransactions.type, CreditTransactionType.USAGE),
        gte(creditTransactions.createdAt, lookbackFrom),
        sql`${creditTransactions.metadata}->>'grantKey' <> ${signupCarryoverGrantKey(userId)}`,
      ),
    );
  const carriedBefore = watermark?.until ? new Date(watermark.until) : null;
  const from =
    carriedBefore && carriedBefore > lookbackFrom
      ? carriedBefore
      : lookbackFrom;
  // One query: the guest leads of that IP are a join, not a materialised id
  // list. A shared IP (CGNAT, VPN exit, localhost in dev) has thousands of
  // guest leads; loading them and binding each as an IN parameter cost
  // ~30 ms of sync drizzle query building per credit check.
  const [row] = await db
    .select({
      spent: sql<string>`COALESCE(sum((${creditTransactions.metadata}->>'freeCreditsUsed')::numeric), 0)`,
    })
    .from(creditTransactions)
    .innerJoin(creditWallets, eq(creditWallets.id, creditTransactions.walletId))
    .innerJoin(leads, eq(leads.id, creditWallets.leadId))
    .where(
      and(
        sameIp,
        poolLeadIds.length > 0
          ? notInArray(creditWallets.leadId, poolLeadIds)
          : undefined,
        sql`NOT EXISTS (SELECT 1 FROM ${userLeadLinks} WHERE ${userLeadLinks.leadId} = ${leads.id})`,
        sql`COALESCE((${creditTransactions.metadata}->>'signupCarryover') = 'true', false) = false`,
        eq(creditTransactions.type, CreditTransactionType.USAGE),
        carriedBefore && carriedBefore > lookbackFrom
          ? gt(creditTransactions.createdAt, from)
          : gte(creditTransactions.createdAt, from),
        lte(creditTransactions.createdAt, user.createdAt),
      ),
    );
  return {
    amount: Math.round(Number(row?.spent ?? 0) * 1_000_000) / 1_000_000,
    carriedUntil: user.createdAt,
  };
}

/** Idempotency key of the account's one carryover row */
export function signupCarryoverGrantKey(userId: string): string {
  return `free:user:${userId}:signup-carryover`;
}
