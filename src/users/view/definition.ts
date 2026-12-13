/**
 * User View API Endpoint Definition
 * Comprehensive user details with statistics
 */

import { createEndpoint } from "next-vibe/core/definition/create-i18n";
import {
  EndpointErrorTypes,
  FieldDataType,
  Methods,
  WidgetType,
} from "next-vibe/core/definition/enums";
import { UserRole } from "next-vibe/identity/roles/enum";
import { lazyWidget } from "next-vibe/unified-ui/_shared/lazy-widget";
import { customWidgetObject } from "next-vibe/unified-ui/_shared/utils";
import {
  backButton,
  requestField,
  responseField,
  widgetField,
} from "next-vibe/unified-ui/_shared/utils-i18n";
import { z } from "zod";

import { CreditUsageChannel } from "@/credits/usage-channel";
import {
  cardRiskSchema,
  paymentRiskSummarySchema,
  purchaseRiskSchema,
} from "@/payment/risk/signals";
import { CancellationReason } from "@/subscription/enum";

import { USERS_VIEW_ALIAS } from "./constants";
import { scopedTranslation } from "./i18n";

const UserViewContainer = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.UserViewContainer })),
);

/**
 * GET endpoint for viewing detailed user information
 */
export const { GET } = createEndpoint({
  scopedTranslation,
  method: Methods.GET,
  path: ["users", "view"],
  aliases: [USERS_VIEW_ALIAS] as const,
  title: "get.title",
  titleShort: "get.titleShort",
  description: "get.description",
  category: "account",
  subCategory: "manageUsers",
  admin: { role: "record" },
  icon: "user" as const,
  tags: ["tags.user" as const, "tags.view" as const],
  allowedRoles: [UserRole.ADMIN] as const,

  fields: customWidgetObject({
    render: UserViewContainer,
    noFormElement: true,
    usage: { request: "data", response: true } as const,
    children: {
      // Request fields
      userId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        schema: z.guid(),
        label: "get.userId.label" as const,
        hidden: true,
        includeInCacheKey: true,
      }),

      tab: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        schema: z
          .enum([
            "overview",
            "billing",
            "credits",
            "referrals",
            "activity",
            "connections",
            "favorites",
            "skills",
          ])
          .optional(),
        label: "tabs.overview",
        hidden: true,
      }),

      // Top action buttons
      backButton: backButton(scopedTranslation, {
        usage: { response: true },
      }),

      title: widgetField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "get.title" as const,
        usage: { response: true },
      }),

      // Basic User Information
      basicInfo: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.object({
          id: z.string(),
          email: z.string(),
          privateName: z.string(),
          publicName: z.string(),
          avatarUrl: z.string().nullable(),
          locale: z.string(),
          isActive: z.boolean(),
          emailVerified: z.boolean(),
          marketingConsent: z.boolean(),
          isBanned: z.boolean(),
          bannedReason: z.string().nullable(),
          twoFactorEnabled: z.boolean(),
          createdAt: z.coerce.date(),
          updatedAt: z.coerce.date(),
        }),
      }),

      // Chat Activity Statistics
      chatStats: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.object({
          totalThreads: z.coerce.number(),
          activeThreads: z.coerce.number(),
          archivedThreads: z.coerce.number(),
          totalMessages: z.coerce.number(),
          userMessages: z.coerce.number(),
          aiMessages: z.coerce.number(),
          lastActivityAt: z.coerce.date().nullable(),
        }),
      }),

      // Credit Information
      creditInfo: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.object({
          currentBalance: z.coerce.number(),
          freeCreditsRemaining: z.coerce.number(),
          totalCreditsEarned: z.coerce.number(),
          totalCreditsSpent: z.coerce.number(),
          totalCreditsPurchased: z.coerce.number(),
          freePeriodStart: z.coerce.date().nullable(),
          freePeriodId: z.string().nullable(),
          subscriptionCredits: z.coerce.number(),
          permanentCredits: z.coerce.number(),
          bonusCredits: z.coerce.number(),
          earnedCredits: z.coerce.number(),
          nextExpiry: z.coerce.date().nullable(),
        }),
      }),

      // Payment & Revenue Statistics (USD via static FX)
      paymentStats: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.object({
          totalPaidUsd: z.coerce.number(),
          totalRefundedUsd: z.coerce.number(),
          totalPayments: z.coerce.number(),
          successfulPayments: z.coerce.number(),
          failedPayments: z.coerce.number(),
          pendingPayments: z.coerce.number(),
          firstPaymentAt: z.coerce.date().nullable(),
          lastPaymentAt: z.coerce.date().nullable(),
          stripeCustomerId: z.string().nullable(),
          hasActiveSubscription: z.boolean(),
          subscriptionPlan: z.string().nullable(),
          subscriptionInterval: z.string().nullable(),
          subscriptionNextBilling: z.coerce.date().nullable(),
          subscriptionStatus: z.string().nullable(),
          cancelAtPeriodEnd: z.boolean(),
        }),
      }),

      purchaseRisk: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: purchaseRiskSchema.optional(),
      }),

      // Recent payment attempts (any status)
      payments: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.array(
          z.object({
            id: z.string(),
            createdAt: z.coerce.date(),
            amount: z.coerce.number(),
            currency: z.string(),
            amountUsd: z.coerce.number(),
            status: z.string(),
            provider: z.string(),
            mode: z.string(),
            refundEligible: z.boolean().optional(),
            cancelCryptoEligible: z.boolean().optional(),
            cryptoRefundReview: z.boolean().optional(),
            cardRisk: cardRiskSchema.optional(),
            riskAssessment: paymentRiskSummarySchema.optional(),
          }),
        ),
      }),

      // Subscription history
      subscriptions: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.array(
          z.object({
            id: z.string(),
            status: z.string(),
            planId: z.string(),
            billingInterval: z.string(),
            provider: z.string(),
            createdAt: z.coerce.date(),
            currentPeriodEnd: z.coerce.date().nullable(),
            cancelAtPeriodEnd: z.boolean(),
            cancelAt: z.coerce.date().nullish(),
            canceledAt: z.coerce.date().nullable(),
            cancellationReason: z.enum(CancellationReason).nullish(),
          }),
        ),
      }),

      // Newsletter Status
      newsletterInfo: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.object({
          isSubscribed: z.boolean(),
          subscribedAt: z.coerce.date().nullable(),
          confirmedAt: z.coerce.date().nullable(),
          lastEmailSentAt: z.coerce.date().nullable(),
        }),
      }),

      // Referral performance as a referrer
      referralStats: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.object({
          totalReferrals: z.coerce.number(),
          payingReferrals: z.coerce.number(),
          activeReferralCodes: z.coerce.number(),
          earnings: z.array(
            z.object({
              currency: z.string(),
              amountCents: z.coerce.number(),
              count: z.coerce.number(),
            }),
          ),
        }),
      }),

      // Who referred this user
      referredBy: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z
          .object({
            userId: z.string(),
            email: z.string(),
            code: z.string().nullable(),
            referredAt: z.coerce.date(),
          })
          .nullable(),
      }),

      // Users this user referred
      referredUsers: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.array(
          z.object({
            id: z.string(),
            email: z.string(),
            createdAt: z.coerce.date(),
            totalPaidUsd: z.coerce.number(),
          }),
        ),
      }),

      // First/last touch attribution
      attribution: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z
          .object({
            firstChannel: z.string(),
            firstSource: z.string().nullable(),
            firstMedium: z.string().nullable(),
            firstCampaign: z.string().nullable(),
            firstRefCode: z.string().nullable(),
            firstReferrerHost: z.string().nullable(),
            firstLandingPath: z.string().nullable(),
            firstTouchAt: z.coerce.date(),
            lastChannel: z.string(),
            lastTouchAt: z.coerce.date(),
            firstChatAt: z.coerce.date().nullable(),
            signedUpAt: z.coerce.date().nullable(),
            firstPaidAt: z.coerce.date().nullable(),
          })
          .nullable(),
      }),

      // User Roles
      roles: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.array(
          z.object({
            role: z.string(),
            assignedAt: z.coerce.date(),
          }),
        ),
      }),

      // Recent Activity Summary
      recentActivity: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.object({
          lastLogin: z.coerce.date().nullable(),
          lastThreadCreated: z.coerce.date().nullable(),
          lastMessageSent: z.coerce.date().nullable(),
          lastPayment: z.coerce.date().nullable(),
          lastCreditUsage: z.coerce.date().nullable(),
          activeSessions: z.coerce.number(),
        }),
      }),

      // Favorites and custom skills
      engagement: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.object({
          favoritesCount: z.coerce.number(),
          customSkillsCount: z.coerce.number(),
        }),
      }),

      // Error log rows mentioning this user
      errorLogs: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.array(
          z.object({
            id: z.string(),
            message: z.string(),
            level: z.string(),
            occurrences: z.coerce.number(),
            lastSeenAt: z.coerce.date(),
            resolved: z.boolean(),
          }),
        ),
      }),

      usageByChannel: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z
          .array(
            z.object({
              channel: z.enum(CreditUsageChannel),
              credits: z.number(),
              deductions: z.number(),
            }),
          )
          .optional(),
      }),

      // Model Usage Statistics
      modelUsageStats: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.array(
          z.object({
            modelId: z.string(),
            totalCreditsSpent: z.coerce.number(),
            messageCount: z.coerce.number(),
          }),
        ),
      }),

      // Connected Leads (via userLeadLinks + leadLeadLinks traversal)
      connectedLeads: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.array(
          z.object({
            id: z.string(),
            email: z.string().nullable(),
            businessName: z.string(),
            status: z.string(),
            ipAddress: z.string().nullable(),
            deviceType: z.string().nullable(),
            browser: z.string().nullable(),
            os: z.string().nullable(),
            linkReason: z.string().nullable(),
            linkedAt: z.coerce.date(),
          }),
        ),
      }),

      // Size of the whole connected lead component (connectedLeads is capped)
      connectedLeadsTotal: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.coerce.number(),
      }),

      // Connected Users (user -> lead -> lead -> user)
      connectedUsers: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.array(
          z.object({
            id: z.string(),
            email: z.string(),
            publicName: z.string(),
            linkReason: z.string().nullable(),
            linkedAt: z.coerce.date(),
          }),
        ),
      }),
    },
  }),

  examples: {
    requests: {
      default: {
        userId: "123e4567-e89b-12d3-a456-426614174000",
      },
    },
    responses: {
      default: {
        basicInfo: {
          id: "123e4567-e89b-12d3-a456-426614174000",
          email: "user@example.com",
          privateName: "John Doe",
          publicName: "JohnD",
          avatarUrl: null,
          locale: "en-US",
          isActive: true,
          emailVerified: true,
          marketingConsent: true,
          isBanned: false,
          bannedReason: null,
          twoFactorEnabled: false,
          createdAt: "2024-01-15T10:00:00.000Z",
          updatedAt: "2024-01-15T10:00:00.000Z",
        },
        chatStats: {
          totalThreads: 25,
          activeThreads: 10,
          archivedThreads: 15,
          totalMessages: 500,
          userMessages: 250,
          aiMessages: 250,
          lastActivityAt: "2024-01-15T10:00:00.000Z",
        },
        creditInfo: {
          currentBalance: 1000,
          freeCreditsRemaining: 5,
          totalCreditsEarned: 200,
          totalCreditsSpent: 1500,
          totalCreditsPurchased: 2300,
          freePeriodStart: "2024-01-15T10:00:00.000Z",
          freePeriodId: "2026-02",
          subscriptionCredits: 800,
          permanentCredits: 500,
          bonusCredits: 200,
          earnedCredits: 100,
          nextExpiry: "2026-03-15T00:00:00.000Z",
        },
        paymentStats: {
          totalPaidUsd: 17.28,
          totalRefundedUsd: 0,
          totalPayments: 3,
          successfulPayments: 2,
          failedPayments: 1,
          pendingPayments: 0,
          firstPaymentAt: "2026-10-15T10:00:00.000Z",
          lastPaymentAt: "2026-11-15T10:00:00.000Z",
          stripeCustomerId: "cus_123",
          hasActiveSubscription: true,
          subscriptionPlan: "enums.plan.subscription",
          subscriptionInterval: "enums.billing.monthly",
          subscriptionNextBilling: "2026-12-15T00:00:00.000Z",
          subscriptionStatus: "enums.status.active",
          cancelAtPeriodEnd: false,
        },
        payments: [
          {
            id: "323e4567-e89b-12d3-a456-426614174002",
            createdAt: "2026-11-15T10:00:00.000Z",
            amount: 8,
            currency: "EUR",
            amountUsd: 8.64,
            status: "enums.paymentStatus.succeeded",
            provider: "enums.paymentProvider.stripe",
            mode: "enums.checkoutMode.subscription",
            refundEligible: true,
          },
          {
            id: "723e4567-e89b-12d3-a456-426614174002",
            createdAt: "2026-11-14T10:00:00.000Z",
            amount: 8,
            currency: "EUR",
            amountUsd: 8.64,
            status: "enums.paymentStatus.failed",
            provider: "enums.paymentProvider.stripe",
            mode: "enums.checkoutMode.subscription",
            refundEligible: false,
          },
          {
            id: "823e4567-e89b-12d3-a456-426614174002",
            createdAt: "2026-10-15T10:00:00.000Z",
            amount: 8,
            currency: "EUR",
            amountUsd: 8.64,
            status: "enums.paymentStatus.succeeded",
            provider: "enums.paymentProvider.nowpayments",
            mode: "enums.checkoutMode.subscription",
            refundEligible: false,
          },
        ],
        subscriptions: [
          {
            id: "423e4567-e89b-12d3-a456-426614174003",
            status: "enums.status.active",
            planId: "enums.plan.subscription",
            billingInterval: "enums.billing.monthly",
            provider: "enums.paymentProvider.stripe",
            createdAt: "2026-10-15T10:00:00.000Z",
            currentPeriodEnd: "2026-12-15T00:00:00.000Z",
            cancelAtPeriodEnd: false,
            cancelAt: null,
            canceledAt: null,
            cancellationReason: null,
          },
        ],
        newsletterInfo: {
          isSubscribed: true,
          subscribedAt: "2024-01-15T10:00:00.000Z",
          confirmedAt: "2024-01-15T10:00:00.000Z",
          lastEmailSentAt: "2024-01-15T10:00:00.000Z",
        },
        referralStats: {
          totalReferrals: 3,
          payingReferrals: 1,
          activeReferralCodes: 2,
          earnings: [{ currency: "USD", amountCents: 300, count: 2 }],
        },
        referredBy: null,
        referredUsers: [
          {
            id: "523e4567-e89b-12d3-a456-426614174004",
            email: "friend@example.com",
            createdAt: "2026-11-01T10:00:00.000Z",
            totalPaidUsd: 8,
          },
        ],
        attribution: {
          firstChannel: "google.com",
          firstSource: null,
          firstMedium: null,
          firstCampaign: null,
          firstRefCode: null,
          firstReferrerHost: "google.com",
          firstLandingPath: "/en-US",
          firstTouchAt: "2026-10-14T10:00:00.000Z",
          lastChannel: "direct",
          lastTouchAt: "2026-11-14T10:00:00.000Z",
          firstChatAt: "2026-10-14T10:05:00.000Z",
          signedUpAt: "2026-10-15T10:00:00.000Z",
          firstPaidAt: "2026-10-15T10:10:00.000Z",
        },
        roles: [
          {
            role: "enums.userRole.customer",
            assignedAt: "2024-01-15T10:00:00.000Z",
          },
        ],
        recentActivity: {
          lastLogin: "2024-01-15T10:00:00.000Z",
          lastThreadCreated: "2024-01-15T10:00:00.000Z",
          lastMessageSent: "2024-01-15T10:00:00.000Z",
          lastPayment: "2024-01-15T10:00:00.000Z",
          lastCreditUsage: "2024-01-15T10:00:00.000Z",
          activeSessions: 1,
        },
        engagement: {
          favoritesCount: 3,
          customSkillsCount: 0,
        },
        errorLogs: [],
        modelUsageStats: [
          {
            modelId: "gpt-5-mini",
            totalCreditsSpent: 150.5,
            messageCount: 42,
          },
          {
            modelId: "claude-sonnet-4-5",
            totalCreditsSpent: 85.2,
            messageCount: 18,
          },
        ],
        connectedLeads: [
          {
            id: "223e4567-e89b-12d3-a456-426614174001",
            email: "lead@example.com",
            businessName: "Example Corp",
            status: "enums.leadStatus.signedUp",
            ipAddress: "203.0.113.42",
            deviceType: "DESKTOP",
            browser: "Chrome",
            os: "Windows",
            linkReason: "signup",
            linkedAt: "2024-01-15T10:00:00.000Z",
          },
        ],
        connectedUsers: [],
        connectedLeadsTotal: 1,
      },
    },
  },

  errorTypes: {
    [EndpointErrorTypes.VALIDATION_FAILED]: {
      title: "errors.validation.title",
      description: "errors.validation.description",
    },
    [EndpointErrorTypes.NOT_FOUND]: {
      title: "errors.notFound.title",
      description: "errors.notFound.description",
    },
    [EndpointErrorTypes.SERVER_ERROR]: {
      title: "errors.serverError.title",
      description: "errors.serverError.description",
    },
    [EndpointErrorTypes.NETWORK_ERROR]: {
      title: "errors.network.title",
      description: "errors.network.description",
    },
    [EndpointErrorTypes.UNAUTHORIZED]: {
      title: "errors.unauthorized.title",
      description: "errors.unauthorized.description",
    },
    [EndpointErrorTypes.FORBIDDEN]: {
      title: "errors.forbidden.title",
      description: "errors.forbidden.description",
    },
    [EndpointErrorTypes.CONFLICT]: {
      title: "errors.conflict.title",
      description: "errors.conflict.description",
    },
    [EndpointErrorTypes.UNKNOWN_ERROR]: {
      title: "errors.unknown.title",
      description: "errors.unknown.description",
    },
    [EndpointErrorTypes.UNSAVED_CHANGES]: {
      title: "errors.unsavedChanges.title",
      description: "errors.unsavedChanges.description",
    },
  },

  successTypes: {
    title: "success.title",
    description: "success.description",
  },
});

export type UserViewRequestOutput = typeof GET.types.RequestOutput;
export type UserViewResponseOutput = typeof GET.types.ResponseOutput;

export default { GET };

export type UserViewTab = NonNullable<(typeof GET.types.RequestOutput)["tab"]>;
