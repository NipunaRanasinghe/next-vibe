/**
 * User View Repository Implementation
 * Business logic for fetching comprehensive user details with statistics
 */

import "server-only";

import { and, count, desc, eq, gt, inArray, or, sql, sum } from "drizzle-orm";
import { chatMessages, chatThreads } from "next-vibe/agent/chat/db";
import { ChatMessageRole, ThreadStatusDB } from "next-vibe/agent/chat/enum";
import { customSkills } from "next-vibe/agent/skills/db";
import { chatFavorites } from "next-vibe/agent/skills/favorites/db";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import {
  leadLeadLinks,
  leads,
  userLeadLinks,
} from "next-vibe/identity/lead/db";
import { sessions } from "next-vibe/identity/session/db";
import { userRoles, users } from "next-vibe/identity/user/db";
import { errorLogs } from "next-vibe/logger/error-monitor/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { creditPacks, creditTransactions, creditWallets } from "@/credits/db";
import { CreditPackType, CreditTransactionType } from "@/credits/enum";
import {
  CreditUsageChannel,
  CreditUsageChannelDB,
} from "@/credits/usage-channel";
import { notSignupCarryover } from "@/credits/usage-filter";
import { growthJourneys } from "@/leads/growth/db";
import { newsletterSubscriptions } from "@/newsletter/db";
import { NewsletterSubscriptionStatus } from "@/newsletter/enum";
import { paymentRefunds, paymentTransactions } from "@/payment/db";
import { PaymentProvider, PaymentStatus, RefundStatus } from "@/payment/enum";
import { NOWPAYMENTS_REFUND_REVIEW_CODE } from "@/payment/providers/nowpayments/checkout-policy";
import { canStartStripeRefund } from "@/payment/refund/eligibility";
import { paymentRiskAssessments } from "@/payment/risk/db";
import { loadWhopEvidence } from "@/payment/risk/provider-evidence";
import {
  cardRisk,
  loadBillingCountries,
  loadLatestUpgradeAt,
  loadPurchaseRisk,
  resolveCheckoutCountry,
} from "@/payment/risk/repository";
import { referralCodes, referralEarnings, userReferrals } from "@/referral/db";
import { ReferralEarningStatus } from "@/referral/enum";
import { subscriptions } from "@/subscription/db";
import { SubscriptionStatus } from "@/subscription/enum";

import { roundMoney, usdAmountSql } from "../money-sql";
import type { UserViewResponseOutput } from "./definition";
import { scopedTranslation } from "./i18n";

/** Connected leads listed in the view (the total is reported separately). */
const MAX_CONNECTED_LEADS = 200;

export class UserViewRepository {
  /**
   * Get comprehensive user view data
   */
  static async getUserView(
    userId: string,
    requestingUser: JwtPrivatePayloadType,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<UserViewResponseOutput>> {
    try {
      logger.debug("Fetching user view data", {
        userId,
        requestingUserId: requestingUser.id,
      });

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user) {
        const { t } = scopedTranslation.scopedT(locale);
        return fail({
          message: t("errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      // Wallets whose spend belongs to this user: own wallet + directly linked
      // lead wallets (free-tier spend happens on lead wallets).
      const walletIds = await UserViewRepository.getWalletIds(userId);

      const [
        chatStats,
        creditInfo,
        paymentStats,
        payments,
        purchaseRisk,
        subscriptionRows,
        newsletterInfo,
        referralStats,
        referredBy,
        referredUsers,
        attribution,
        roles,
        recentActivity,
        engagement,
        errorLogRows,
        modelUsageStats,
        usageByChannel,
        connections,
      ] = await Promise.all([
        UserViewRepository.getChatStats(userId),
        UserViewRepository.getCreditInfo(userId, walletIds),
        UserViewRepository.getPaymentStats(userId, user.stripeCustomerId),
        UserViewRepository.getPayments(userId, logger),
        UserViewRepository.getPurchaseRisk(userId, user.createdAt),
        UserViewRepository.getSubscriptions(userId),
        UserViewRepository.getNewsletterInfo(user.email),
        UserViewRepository.getReferralStats(userId),
        UserViewRepository.getReferredBy(userId),
        UserViewRepository.getReferredUsers(userId),
        UserViewRepository.getAttribution(userId),
        UserViewRepository.getUserRoles(userId),
        UserViewRepository.getRecentActivity(userId, walletIds),
        UserViewRepository.getEngagement(userId),
        UserViewRepository.getErrorLogs(userId),
        UserViewRepository.getModelUsageStats(userId),
        UserViewRepository.getUsageByChannel(walletIds),
        UserViewRepository.getConnections(userId),
      ]);

      logger.debug("User view data fetched successfully", { userId });

      return success({
        basicInfo: {
          id: user.id,
          email: user.email,
          privateName: user.privateName,
          publicName: user.publicName,
          avatarUrl: user.avatarUrl,
          locale: user.locale,
          isActive: user.isActive,
          emailVerified: user.emailVerified,
          marketingConsent: user.marketingConsent,
          isBanned: user.isBanned,
          bannedReason: user.bannedReason,
          twoFactorEnabled: user.twoFactorEnabled,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        },
        chatStats,
        creditInfo,
        paymentStats,
        payments,
        purchaseRisk,
        subscriptions: subscriptionRows,
        newsletterInfo,
        referralStats,
        referredBy,
        referredUsers,
        attribution,
        roles,
        recentActivity,
        engagement,
        errorLogs: errorLogRows,
        modelUsageStats,
        usageByChannel,
        connectedLeads: connections.connectedLeads,
        connectedUsers: connections.connectedUsers,
        connectedLeadsTotal: connections.connectedLeadsTotal,
      });
    } catch (error) {
      logger.error("Error fetching user view data", parseError(error), {
        userId,
      });
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.serverError.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  private static async getWalletIds(userId: string): Promise<string[]> {
    const [own, leadWallets] = await Promise.all([
      db
        .select({ id: creditWallets.id })
        .from(creditWallets)
        .where(eq(creditWallets.userId, userId)),
      db
        .select({ id: creditWallets.id })
        .from(userLeadLinks)
        .innerJoin(
          creditWallets,
          eq(creditWallets.leadId, userLeadLinks.leadId),
        )
        .where(eq(userLeadLinks.userId, userId)),
    ]);
    return [...new Set([...own, ...leadWallets].map((w) => w.id))];
  }

  /**
   * Chat statistics. Incognito chats are never stored, so these undercount;
   * credit spend is the real usage signal.
   */
  private static async getChatStats(userId: string): Promise<{
    totalThreads: number;
    activeThreads: number;
    archivedThreads: number;
    totalMessages: number;
    userMessages: number;
    aiMessages: number;
    lastActivityAt: Date | null;
  }> {
    const [[threadCounts], [messageCounts]] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${chatThreads.status} = ${ThreadStatusDB[0]} and ${chatThreads.archived} = false)::int`,
          archived: sql<number>`count(*) filter (where ${chatThreads.archived} = true)::int`,
        })
        .from(chatThreads)
        .where(eq(chatThreads.userId, userId)),
      db
        .select({
          total: sql<number>`count(*)::int`,
          user: sql<number>`count(*) filter (where ${chatMessages.role} = ${ChatMessageRole.USER})::int`,
          ai: sql<number>`count(*) filter (where ${chatMessages.role} = ${ChatMessageRole.ASSISTANT})::int`,
          lastAt: sql<Date | null>`max(${chatMessages.createdAt})`.mapWith(
            chatMessages.createdAt,
          ),
        })
        .from(chatMessages)
        .innerJoin(chatThreads, eq(chatThreads.id, chatMessages.threadId))
        .where(eq(chatThreads.userId, userId)),
    ]);

    return {
      totalThreads: threadCounts?.total ?? 0,
      activeThreads: threadCounts?.active ?? 0,
      archivedThreads: threadCounts?.archived ?? 0,
      totalMessages: messageCounts?.total ?? 0,
      userMessages: messageCounts?.user ?? 0,
      aiMessages: messageCounts?.ai ?? 0,
      lastActivityAt: messageCounts?.lastAt ?? null,
    };
  }

  /**
   * Credit wallet. freeCreditsRemaining sums linked lead wallets (the user
   * wallet itself never holds free credits). Spend counts every wallet that
   * belongs to the user.
   */
  private static async getCreditInfo(
    userId: string,
    walletIds: string[],
  ): Promise<{
    currentBalance: number;
    freeCreditsRemaining: number;
    totalCreditsEarned: number;
    totalCreditsSpent: number;
    totalCreditsPurchased: number;
    freePeriodStart: Date | null;
    freePeriodId: string | null;
    subscriptionCredits: number;
    permanentCredits: number;
    bonusCredits: number;
    earnedCredits: number;
    nextExpiry: Date | null;
  }> {
    const [wallet] = await db
      .select()
      .from(creditWallets)
      .where(eq(creditWallets.userId, userId))
      .limit(1);

    const [freeResult] = await db
      .select({ total: sum(creditWallets.freeCreditsRemaining) })
      .from(userLeadLinks)
      .innerJoin(creditWallets, eq(creditWallets.leadId, userLeadLinks.leadId))
      .where(eq(userLeadLinks.userId, userId));

    const [[totals], packBreakdown] = await Promise.all([
      walletIds.length > 0
        ? db
            .select({
              spent: sql<number>`coalesce(sum(-${creditTransactions.amount}) filter (where ${creditTransactions.type} = ${CreditTransactionType.USAGE} AND ${notSignupCarryover}), 0)::float8`,
              earned: sql<number>`coalesce(sum(${creditTransactions.amount}) filter (where ${creditTransactions.type} = ${CreditTransactionType.REFERRAL_EARNING}), 0)::float8`,
              purchased: sql<number>`coalesce(sum(${creditTransactions.amount}) filter (where ${creditTransactions.type} in (${CreditTransactionType.PURCHASE}, ${CreditTransactionType.SUBSCRIPTION})), 0)::float8`,
            })
            .from(creditTransactions)
            .where(inArray(creditTransactions.walletId, walletIds))
        : Promise.resolve([{ spent: 0, earned: 0, purchased: 0 }]),
      wallet
        ? db
            .select({
              type: creditPacks.type,
              total: sum(creditPacks.remaining),
              nextExpiry:
                sql<Date | null>`min(${creditPacks.expiresAt})`.mapWith(
                  creditPacks.expiresAt,
                ),
            })
            .from(creditPacks)
            .where(
              and(
                eq(creditPacks.walletId, wallet.id),
                gt(creditPacks.remaining, 0),
              ),
            )
            .groupBy(creditPacks.type)
        : Promise.resolve([]),
    ]);

    let subscriptionCredits = 0;
    let permanentCredits = 0;
    let bonusCredits = 0;
    let earnedCreditsRemaining = 0;
    let nextExpiry: Date | null = null;
    for (const pack of packBreakdown) {
      const amount = Number(pack.total) || 0;
      if (pack.type === CreditPackType.SUBSCRIPTION) {
        subscriptionCredits = amount;
        nextExpiry = pack.nextExpiry;
      } else if (pack.type === CreditPackType.PERMANENT) {
        permanentCredits = amount;
      } else if (pack.type === CreditPackType.BONUS) {
        bonusCredits = amount;
      } else if (pack.type === CreditPackType.EARNED) {
        earnedCreditsRemaining = amount;
      }
    }

    return {
      currentBalance: roundMoney(wallet?.balance ?? 0),
      freeCreditsRemaining: roundMoney(Number(freeResult?.total ?? 0)),
      totalCreditsEarned: roundMoney(totals?.earned ?? 0),
      totalCreditsSpent: roundMoney(totals?.spent ?? 0),
      totalCreditsPurchased: roundMoney(totals?.purchased ?? 0),
      freePeriodStart: wallet?.freePeriodStart ?? null,
      freePeriodId: wallet?.freePeriodId ?? null,
      subscriptionCredits: roundMoney(subscriptionCredits),
      permanentCredits: roundMoney(permanentCredits),
      bonusCredits: roundMoney(bonusCredits),
      earnedCredits: roundMoney(earnedCreditsRemaining),
      nextExpiry,
    };
  }

  /**
   * Payment totals in USD (static FX, same table as finance-status).
   */
  private static async getPaymentStats(
    userId: string,
    stripeCustomerId: string | null,
  ): Promise<{
    totalPaidUsd: number;
    totalRefundedUsd: number;
    totalPayments: number;
    successfulPayments: number;
    failedPayments: number;
    pendingPayments: number;
    firstPaymentAt: Date | null;
    lastPaymentAt: Date | null;
    stripeCustomerId: string | null;
    hasActiveSubscription: boolean;
    subscriptionPlan: string | null;
    subscriptionInterval: string | null;
    subscriptionNextBilling: Date | null;
    subscriptionStatus: string | null;
    cancelAtPeriodEnd: boolean;
  }> {
    const [[paymentRow], [refundRow], [subscription]] = await Promise.all([
      db
        .select({
          paidUsd: sql<number>`coalesce(sum(${usdAmountSql(paymentTransactions.amount, paymentTransactions.currency)}) filter (where ${paymentTransactions.status} = ${PaymentStatus.SUCCEEDED}), 0)::float8`,
          total: sql<number>`count(*)::int`,
          succeeded: sql<number>`count(*) filter (where ${paymentTransactions.status} = ${PaymentStatus.SUCCEEDED})::int`,
          failed: sql<number>`count(*) filter (where ${paymentTransactions.status} = ${PaymentStatus.FAILED})::int`,
          pending: sql<number>`count(*) filter (where ${paymentTransactions.status} in (${PaymentStatus.PENDING}, ${PaymentStatus.PROCESSING}))::int`,
          firstAt:
            sql<Date | null>`min(${paymentTransactions.createdAt}) filter (where ${paymentTransactions.status} = ${PaymentStatus.SUCCEEDED})`.mapWith(
              paymentTransactions.createdAt,
            ),
          lastAt:
            sql<Date | null>`max(${paymentTransactions.createdAt}) filter (where ${paymentTransactions.status} = ${PaymentStatus.SUCCEEDED})`.mapWith(
              paymentTransactions.createdAt,
            ),
        })
        .from(paymentTransactions)
        .where(eq(paymentTransactions.userId, userId)),
      db
        .select({
          refundedUsd: sql<number>`coalesce(sum(${usdAmountSql(paymentRefunds.amount, paymentRefunds.currency)}), 0)::float8`,
        })
        .from(paymentRefunds)
        .where(
          and(
            eq(paymentRefunds.userId, userId),
            eq(paymentRefunds.status, RefundStatus.SUCCEEDED),
          ),
        ),
      db
        .select({
          status: subscriptions.status,
          planId: subscriptions.planId,
          billingInterval: subscriptions.billingInterval,
          currentPeriodEnd: subscriptions.currentPeriodEnd,
          cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
        })
        .from(subscriptions)
        .where(eq(subscriptions.userId, userId))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1),
    ]);

    const status = subscription?.status ?? null;
    return {
      totalPaidUsd: roundMoney(paymentRow?.paidUsd ?? 0),
      totalRefundedUsd: roundMoney(refundRow?.refundedUsd ?? 0),
      totalPayments: paymentRow?.total ?? 0,
      successfulPayments: paymentRow?.succeeded ?? 0,
      failedPayments: paymentRow?.failed ?? 0,
      pendingPayments: paymentRow?.pending ?? 0,
      firstPaymentAt: paymentRow?.firstAt ?? null,
      lastPaymentAt: paymentRow?.lastAt ?? null,
      stripeCustomerId,
      hasActiveSubscription:
        status === SubscriptionStatus.ACTIVE ||
        status === SubscriptionStatus.TRIALING,
      subscriptionPlan: subscription?.planId ?? null,
      subscriptionInterval: subscription?.billingInterval ?? null,
      subscriptionNextBilling: subscription?.currentPeriodEnd ?? null,
      subscriptionStatus: status,
      cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
    };
  }

  /** Most recent payment attempts, any status. */
  private static async getPayments(
    userId: string,
    logger: EndpointLogger,
  ): Promise<UserViewResponseOutput["payments"]> {
    const rows = await db
      .select({
        id: paymentTransactions.id,
        createdAt: paymentTransactions.createdAt,
        amount: paymentTransactions.amount,
        currency: paymentTransactions.currency,
        amountUsd: sql<number>`${usdAmountSql(paymentTransactions.amount, paymentTransactions.currency)}::float8`,
        status: paymentTransactions.status,
        provider: paymentTransactions.provider,
        providerPaymentIntentId: paymentTransactions.providerPaymentIntentId,
        providerSessionId: paymentTransactions.providerSessionId,
        failureCode: paymentTransactions.failureCode,
        mode: paymentTransactions.mode,
        riskScore: paymentRiskAssessments.score,
        riskLevel: paymentRiskAssessments.level,
      })
      .from(paymentTransactions)
      .leftJoin(
        paymentRiskAssessments,
        eq(paymentRiskAssessments.paymentTransactionId, paymentTransactions.id),
      )
      .where(eq(paymentTransactions.userId, userId))
      .orderBy(desc(paymentTransactions.createdAt))
      .limit(25);
    const whopIds = rows.flatMap((row) =>
      row.provider === PaymentProvider.WHOP && row.providerPaymentIntentId
        ? [row.providerPaymentIntentId]
        : [],
    );
    const [evidence, countries] = await Promise.all([
      loadWhopEvidence(whopIds),
      whopIds.length > 0 ? loadBillingCountries(userId, logger) : [],
    ]);
    const checkoutCountries = new Map(
      await Promise.all(
        [...evidence].map(
          async ([id, payment]) =>
            [id, await resolveCheckoutCountry(payment, logger)] as const,
        ),
      ),
    );
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      amount: Number(r.amount),
      currency: r.currency,
      amountUsd: roundMoney(r.amountUsd),
      status: r.status,
      provider: r.provider,
      mode: r.mode,
      refundEligible: canStartStripeRefund(r),
      cancelCryptoEligible:
        r.provider === PaymentProvider.NOWPAYMENTS &&
        r.status === PaymentStatus.PENDING &&
        Boolean(r.providerSessionId),
      cryptoRefundReview: r.failureCode === NOWPAYMENTS_REFUND_REVIEW_CODE,
      cardRisk:
        r.provider === PaymentProvider.WHOP && r.providerPaymentIntentId
          ? cardRisk(
              evidence.get(r.providerPaymentIntentId),
              countries,
              checkoutCountries.get(r.providerPaymentIntentId),
            )
          : undefined,
      riskAssessment:
        r.riskScore !== null && r.riskLevel !== null
          ? { score: r.riskScore, level: r.riskLevel }
          : undefined,
    }));
  }

  private static async getPurchaseRisk(
    userId: string,
    signedUpAt: Date,
  ): Promise<UserViewResponseOutput["purchaseRisk"]> {
    return loadPurchaseRisk({
      userId,
      signedUpAt,
      asOf: new Date(),
      upgradeAt: await loadLatestUpgradeAt(userId),
    });
  }

  private static async getSubscriptions(
    userId: string,
  ): Promise<UserViewResponseOutput["subscriptions"]> {
    return db
      .select({
        id: subscriptions.id,
        status: subscriptions.status,
        planId: subscriptions.planId,
        billingInterval: subscriptions.billingInterval,
        provider: subscriptions.provider,
        createdAt: subscriptions.createdAt,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
        cancelAt: subscriptions.cancelAt,
        canceledAt: subscriptions.canceledAt,
        cancellationReason: subscriptions.cancellationReason,
      })
      .from(subscriptions)
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.createdAt))
      .limit(20);
  }

  /**
   * Referral performance as a referrer: signups through their links, how many
   * of those pay, and earnings per currency (amounts are minor units).
   */
  private static async getReferralStats(userId: string): Promise<{
    totalReferrals: number;
    payingReferrals: number;
    activeReferralCodes: number;
    earnings: Array<{ currency: string; amountCents: number; count: number }>;
  }> {
    const [[codes], [signups], earnings] = await Promise.all([
      db
        .select({ count: count() })
        .from(referralCodes)
        .where(
          and(
            eq(referralCodes.ownerUserId, userId),
            eq(referralCodes.isActive, true),
          ),
        ),
      db
        .select({
          total: sql<number>`count(*)::int`,
          paying: sql<number>`count(*) filter (where exists (select 1 from ${paymentTransactions} where ${paymentTransactions.userId} = ${userReferrals.referredUserId} and ${paymentTransactions.status} = ${PaymentStatus.SUCCEEDED}))::int`,
        })
        .from(userReferrals)
        .where(eq(userReferrals.referrerUserId, userId)),
      db
        .select({
          currency: referralEarnings.currency,
          amountCents: sql<number>`coalesce(sum(${referralEarnings.amountCents}), 0)::int`,
          count: sql<number>`count(*)::int`,
        })
        .from(referralEarnings)
        .where(
          and(
            eq(referralEarnings.earnerUserId, userId),
            inArray(referralEarnings.status, [
              ReferralEarningStatus.CONFIRMED,
              ReferralEarningStatus.PENDING,
            ]),
          ),
        )
        .groupBy(referralEarnings.currency),
    ]);

    return {
      totalReferrals: signups?.total ?? 0,
      payingReferrals: signups?.paying ?? 0,
      activeReferralCodes: codes?.count ?? 0,
      earnings: earnings.map((e) => ({
        currency: e.currency,
        amountCents: e.amountCents,
        count: e.count,
      })),
    };
  }

  /** Who referred this user, if anyone. */
  private static async getReferredBy(userId: string): Promise<{
    userId: string;
    email: string;
    code: string | null;
    referredAt: Date;
  } | null> {
    const [row] = await db
      .select({
        userId: userReferrals.referrerUserId,
        email: users.email,
        code: referralCodes.code,
        referredAt: userReferrals.createdAt,
      })
      .from(userReferrals)
      .innerJoin(users, eq(users.id, userReferrals.referrerUserId))
      .leftJoin(
        referralCodes,
        eq(referralCodes.id, userReferrals.referralCodeId),
      )
      .where(eq(userReferrals.referredUserId, userId))
      .limit(1);
    return row ?? null;
  }

  /** Users who signed up through this user's links, newest first. */
  private static async getReferredUsers(
    userId: string,
  ): Promise<
    Array<{ id: string; email: string; createdAt: Date; totalPaidUsd: number }>
  > {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        createdAt: users.createdAt,
        totalPaidUsd: sql<number>`coalesce((select sum(${usdAmountSql(paymentTransactions.amount, paymentTransactions.currency)}) from ${paymentTransactions} where ${paymentTransactions.userId} = ${users.id} and ${paymentTransactions.status} = ${PaymentStatus.SUCCEEDED}), 0)::float8`,
      })
      .from(userReferrals)
      .innerJoin(users, eq(users.id, userReferrals.referredUserId))
      .where(eq(userReferrals.referrerUserId, userId))
      .orderBy(desc(users.createdAt))
      .limit(50);
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      createdAt: r.createdAt,
      totalPaidUsd: roundMoney(r.totalPaidUsd),
    }));
  }

  /** First/last touch attribution from the growth journey. */
  private static async getAttribution(userId: string): Promise<{
    firstChannel: string;
    firstSource: string | null;
    firstMedium: string | null;
    firstCampaign: string | null;
    firstRefCode: string | null;
    firstReferrerHost: string | null;
    firstLandingPath: string | null;
    firstTouchAt: Date;
    lastChannel: string;
    lastTouchAt: Date;
    firstChatAt: Date | null;
    signedUpAt: Date | null;
    firstPaidAt: Date | null;
  } | null> {
    const [row] = await db
      .select({
        firstChannel: growthJourneys.firstChannel,
        firstSource: growthJourneys.firstSource,
        firstMedium: growthJourneys.firstMedium,
        firstCampaign: growthJourneys.firstCampaign,
        firstRefCode: growthJourneys.firstRefCode,
        firstReferrerHost: growthJourneys.firstReferrerHost,
        firstLandingPath: growthJourneys.firstLandingPath,
        firstTouchAt: growthJourneys.firstTouchAt,
        lastChannel: growthJourneys.lastChannel,
        lastTouchAt: growthJourneys.lastTouchAt,
        firstChatAt: growthJourneys.firstChatAt,
        signedUpAt: growthJourneys.signedUpAt,
        firstPaidAt: growthJourneys.firstPaidAt,
      })
      .from(growthJourneys)
      .where(eq(growthJourneys.userId, userId))
      .limit(1);
    return row ?? null;
  }

  private static async getEngagement(userId: string): Promise<{
    favoritesCount: number;
    customSkillsCount: number;
  }> {
    const [[favorites], [skills]] = await Promise.all([
      db
        .select({ count: count() })
        .from(chatFavorites)
        .where(eq(chatFavorites.userId, userId)),
      db
        .select({ count: count() })
        .from(customSkills)
        .where(eq(customSkills.userId, userId)),
    ]);
    return {
      favoritesCount: favorites?.count ?? 0,
      customSkillsCount: skills?.count ?? 0,
    };
  }

  /**
   * Error log rows whose logger metadata mentions this user id.
   * error_logs has no user column; the id lands in metadata via logger context.
   */
  private static async getErrorLogs(userId: string): Promise<
    Array<{
      id: string;
      message: string;
      level: string;
      occurrences: number;
      lastSeenAt: Date;
      resolved: boolean;
    }>
  > {
    return db
      .select({
        id: errorLogs.id,
        message: errorLogs.message,
        level: errorLogs.level,
        occurrences: errorLogs.occurrences,
        lastSeenAt: errorLogs.createdAt,
        resolved: errorLogs.resolved,
      })
      .from(errorLogs)
      .where(sql`${errorLogs.metadata}::text like ${`%${userId}%`}`)
      .orderBy(desc(errorLogs.createdAt))
      .limit(15);
  }

  /**
   * Activity timestamps. lastLogin = newest session; lastCreditUsage covers
   * own and linked lead wallets.
   */
  private static async getRecentActivity(
    userId: string,
    walletIds: string[],
  ): Promise<{
    lastLogin: Date | null;
    lastThreadCreated: Date | null;
    lastMessageSent: Date | null;
    lastPayment: Date | null;
    lastCreditUsage: Date | null;
    activeSessions: number;
  }> {
    const [[sessionRow], [threadRow], [messageRow], [paymentRow], usageRows] =
      await Promise.all([
        db
          .select({
            lastAt: sql<Date | null>`max(${sessions.createdAt})`.mapWith(
              sessions.createdAt,
            ),
            active: sql<number>`count(*) filter (where ${sessions.expiresAt} > now())::int`,
          })
          .from(sessions)
          .where(eq(sessions.userId, userId)),
        db
          .select({
            lastAt: sql<Date | null>`max(${chatThreads.createdAt})`.mapWith(
              chatThreads.createdAt,
            ),
          })
          .from(chatThreads)
          .where(eq(chatThreads.userId, userId)),
        db
          .select({
            lastAt: sql<Date | null>`max(${chatMessages.createdAt})`.mapWith(
              chatMessages.createdAt,
            ),
          })
          .from(chatMessages)
          .innerJoin(chatThreads, eq(chatThreads.id, chatMessages.threadId))
          .where(
            and(
              eq(chatThreads.userId, userId),
              eq(chatMessages.role, ChatMessageRole.USER),
            ),
          ),
        db
          .select({
            lastAt:
              sql<Date | null>`max(${paymentTransactions.createdAt})`.mapWith(
                paymentTransactions.createdAt,
              ),
          })
          .from(paymentTransactions)
          .where(
            and(
              eq(paymentTransactions.userId, userId),
              eq(paymentTransactions.status, PaymentStatus.SUCCEEDED),
            ),
          ),
        walletIds.length > 0
          ? db
              .select({
                lastAt:
                  sql<Date | null>`max(${creditTransactions.createdAt})`.mapWith(
                    creditTransactions.createdAt,
                  ),
              })
              .from(creditTransactions)
              .where(
                and(
                  inArray(creditTransactions.walletId, walletIds),
                  eq(creditTransactions.type, CreditTransactionType.USAGE),
                ),
              )
          : Promise.resolve([{ lastAt: null }]),
      ]);

    return {
      lastLogin: sessionRow?.lastAt ?? null,
      lastThreadCreated: threadRow?.lastAt ?? null,
      lastMessageSent: messageRow?.lastAt ?? null,
      lastPayment: paymentRow?.lastAt ?? null,
      lastCreditUsage: usageRows[0]?.lastAt ?? null,
      activeSessions: sessionRow?.active ?? 0,
    };
  }

  /**
   * Get newsletter information for user
   */
  private static async getNewsletterInfo(email: string): Promise<{
    isSubscribed: boolean;
    subscribedAt: Date | null;
    confirmedAt: Date | null;
    lastEmailSentAt: Date | null;
  }> {
    const [newsletter] = await db
      .select()
      .from(newsletterSubscriptions)
      .where(eq(newsletterSubscriptions.email, email))
      .limit(1);

    if (!newsletter) {
      return {
        isSubscribed: false,
        subscribedAt: null,
        confirmedAt: null,
        lastEmailSentAt: null,
      };
    }

    return {
      isSubscribed:
        newsletter.status === NewsletterSubscriptionStatus.SUBSCRIBED,
      subscribedAt: newsletter.subscriptionDate,
      confirmedAt: newsletter.confirmedAt,
      lastEmailSentAt: newsletter.lastEmailSentDate,
    };
  }

  /**
   * Get user roles
   */
  private static async getUserRoles(
    userId: string,
  ): Promise<Array<{ role: string; assignedAt: Date }>> {
    const roles = await db
      .select({
        role: userRoles.role,
        assignedAt: userRoles.createdAt,
      })
      .from(userRoles)
      .where(eq(userRoles.userId, userId))
      .orderBy(userRoles.createdAt);

    return roles.map((r) => ({
      role: r.role,
      assignedAt: r.assignedAt,
    }));
  }

  /**
   * Every lead connected to the user: leads linked to the account plus the
   * whole lead-lead link component around them, in one recursive query.
   */
  private static async connectedLeadIds(userId: string): Promise<string[]> {
    const result = await db.execute<{ id: string }>(sql`
      WITH RECURSIVE component(id) AS (
        SELECT ul.lead_id FROM user_lead_links ul WHERE ul.user_id = ${userId}
        UNION
        SELECT CASE WHEN l.lead_id_1 = c.id THEN l.lead_id_2 ELSE l.lead_id_1 END
        FROM lead_lead_links l
        JOIN component c ON l.lead_id_1 = c.id OR l.lead_id_2 = c.id
      )
      SELECT id FROM component`);
    return result.rows.map((row) => row.id);
  }

  /**
   * Get model usage statistics for user - includes all connected lead wallets
   */
  private static async getModelUsageStats(
    userId: string,
  ): Promise<
    Array<{ modelId: string; totalCreditsSpent: number; messageCount: number }>
  > {
    const [wallet] = await db
      .select()
      .from(creditWallets)
      .where(eq(creditWallets.userId, userId))
      .limit(1);

    if (!wallet) {
      return [];
    }

    // All leads connected to this user (user links + lead-lead link graph)
    const allLeadIds = await UserViewRepository.connectedLeadIds(userId);

    // Get all wallets: user wallet + all connected lead wallets
    const leadWallets =
      allLeadIds.length > 0
        ? await db
            .select({ id: creditWallets.id })
            .from(creditWallets)
            .where(inArray(creditWallets.leadId, allLeadIds))
        : [];

    const allWalletIds = [wallet.id, ...leadWallets.map((w) => w.id)];

    const results = await db
      .select({
        modelId: creditTransactions.modelId,
        totalCreditsSpent: sql<number>`COALESCE(ABS(SUM(${creditTransactions.amount})), 0)::float8`,
        messageCount: count(),
      })
      .from(creditTransactions)
      .where(
        and(
          inArray(creditTransactions.walletId, allWalletIds),
          eq(creditTransactions.type, CreditTransactionType.USAGE),
          sql`${creditTransactions.modelId} IS NOT NULL`,
        ),
      )
      .groupBy(creditTransactions.modelId)
      .orderBy(sql`ABS(SUM(${creditTransactions.amount})) DESC`);

    return results.map((r) => ({
      modelId: r.modelId ?? "unknown",
      totalCreditsSpent: r.totalCreditsSpent || 0,
      messageCount: r.messageCount,
    }));
  }

  private static async getUsageByChannel(
    walletIds: string[],
  ): Promise<NonNullable<UserViewResponseOutput["usageByChannel"]>> {
    if (!walletIds.length) {
      return [];
    }
    const rawChannel = sql`${creditTransactions.metadata}->>'channel'`;
    const channel = sql<string>`case when ${rawChannel} in (
      ${sql.join(
        CreditUsageChannelDB.map((value) => sql`${value}`),
        sql`, `,
      )}
    ) then ${rawChannel} else ${CreditUsageChannel.UNKNOWN} end`;
    const rows = await db
      .select({
        channel,
        credits: sql<number>`coalesce(sum(-${creditTransactions.amount}), 0)::float8`,
        deductions: sql<number>`count(distinct coalesce(
          ${creditTransactions.messageId}, ${creditTransactions.id}
        ))::int`,
      })
      .from(creditTransactions)
      .where(
        and(
          inArray(creditTransactions.walletId, walletIds),
          eq(creditTransactions.type, CreditTransactionType.USAGE),
          sql`${creditTransactions.metadata}->>'signupCarryover' is distinct from 'true'`,
        ),
      )
      .groupBy(sql`1`)
      .orderBy(sql`2 desc`);
    return rows.map((row) => ({
      ...row,
      channel:
        CreditUsageChannelDB.find((value) => value === row.channel) ??
        CreditUsageChannel.UNKNOWN,
    }));
  }

  private static async getConnections(userId: string): Promise<{
    connectedLeads: Array<{
      id: string;
      email: string | null;
      businessName: string;
      status: string;
      ipAddress: string | null;
      deviceType: string | null;
      browser: string | null;
      os: string | null;
      linkReason: string | null;
      linkedAt: Date;
    }>;
    connectedUsers: Array<{
      id: string;
      email: string;
      publicName: string;
      linkReason: string | null;
      linkedAt: Date;
    }>;
    connectedLeadsTotal: number;
  }> {
    let connectedLeadsTotal = 0;
    // Get all directly linked leads
    const directLinks = await db
      .select({
        leadId: userLeadLinks.leadId,
        linkReason: userLeadLinks.linkReason,
        linkedAt: userLeadLinks.linkedAt,
      })
      .from(userLeadLinks)
      .where(eq(userLeadLinks.userId, userId));

    if (directLinks.length === 0) {
      return { connectedLeads: [], connectedUsers: [], connectedLeadsTotal: 0 };
    }

    const directLeadIds = directLinks.map((l) => l.leadId);
    const linkInfoByLeadId = new Map<
      string,
      { linkReason: string | null; linkedAt: Date }
    >(
      directLinks.map((l) => [
        l.leadId,
        { linkReason: l.linkReason, linkedAt: l.linkedAt },
      ]),
    );

    // Whole connected component in one recursive query (ip-match chains can
    // reach thousands of leads; a per-lead loop took minutes).
    const allLeadIds = await UserViewRepository.connectedLeadIds(userId);
    connectedLeadsTotal = allLeadIds.length;
    const indirectIds = allLeadIds.filter((id) => !linkInfoByLeadId.has(id));
    const indirectLinks =
      indirectIds.length > 0
        ? await db
            .select({
              leadId1: leadLeadLinks.leadId1,
              leadId2: leadLeadLinks.leadId2,
              linkReason: leadLeadLinks.linkReason,
              linkedAt: leadLeadLinks.linkedAt,
            })
            .from(leadLeadLinks)
            .where(
              or(
                inArray(
                  leadLeadLinks.leadId1,
                  indirectIds.slice(0, MAX_CONNECTED_LEADS),
                ),
                inArray(
                  leadLeadLinks.leadId2,
                  indirectIds.slice(0, MAX_CONNECTED_LEADS),
                ),
              ),
            )
            .orderBy(desc(leadLeadLinks.linkedAt))
        : [];
    for (const link of indirectLinks) {
      for (const id of [link.leadId1, link.leadId2]) {
        if (!linkInfoByLeadId.has(id)) {
          linkInfoByLeadId.set(id, {
            linkReason: link.linkReason,
            linkedAt: link.linkedAt,
          });
        }
      }
    }

    // Fetch lead details: direct links first, then the most recent indirect
    // ones, capped so a huge component never floods the response.
    const allLeadIdsArr = [
      ...directLeadIds,
      ...indirectIds.filter((id) => linkInfoByLeadId.has(id)),
    ].slice(0, MAX_CONNECTED_LEADS);
    const leadDetails = await db
      .select({
        id: leads.id,
        email: leads.email,
        businessName: leads.businessName,
        status: leads.status,
        ipAddress: leads.ipAddress,
        deviceType: leads.deviceType,
        browser: leads.browser,
        os: leads.os,
      })
      .from(leads)
      .where(inArray(leads.id, allLeadIdsArr));

    const connectedLeads = leadDetails.map((lead) => {
      const info = linkInfoByLeadId.get(lead.id);
      return {
        id: lead.id,
        email: lead.email,
        businessName: lead.businessName,
        status: lead.status,
        ipAddress: lead.ipAddress,
        deviceType: lead.deviceType,
        browser: lead.browser,
        os: lead.os,
        linkReason: info?.linkReason ?? null,
        linkedAt: info?.linkedAt ?? new Date(),
      };
    });

    // Find all users connected through these leads (excluding the current user)
    const connectedUserLinks = await db
      .select({
        userId: userLeadLinks.userId,
        leadId: userLeadLinks.leadId,
        linkReason: userLeadLinks.linkReason,
        linkedAt: userLeadLinks.linkedAt,
      })
      .from(userLeadLinks)
      .where(
        and(
          inArray(userLeadLinks.leadId, allLeadIds),
          sql`${userLeadLinks.userId} != ${userId}`,
        ),
      );

    if (connectedUserLinks.length === 0) {
      return { connectedLeads, connectedUsers: [], connectedLeadsTotal };
    }

    const connectedUserIds = [
      ...new Set(connectedUserLinks.map((l) => l.userId)),
    ];
    const userDetails = await db
      .select({
        id: users.id,
        email: users.email,
        publicName: users.publicName,
      })
      .from(users)
      .where(inArray(users.id, connectedUserIds));

    // Pick earliest link for each user
    const userLinkMap = new Map<
      string,
      { linkReason: string | null; linkedAt: Date }
    >();
    for (const link of connectedUserLinks) {
      const existing = userLinkMap.get(link.userId);
      if (!existing || link.linkedAt < existing.linkedAt) {
        userLinkMap.set(link.userId, {
          linkReason: link.linkReason,
          linkedAt: link.linkedAt,
        });
      }
    }

    const connectedUsers = userDetails.map((u) => {
      const info = userLinkMap.get(u.id);
      return {
        id: u.id,
        email: u.email,
        publicName: u.publicName,
        linkReason: info?.linkReason ?? null,
        linkedAt: info?.linkedAt ?? new Date(),
      };
    });

    return { connectedLeads, connectedUsers, connectedLeadsTotal };
  }
}
