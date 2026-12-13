/**
 * Payment Checkout Repository
 * Delegates to payment provider abstraction for checkout session creation
 */

import "server-only";

import { coreClientEnv as envClient } from "next-vibe/core/env-client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { getCountryFromLocale } from "next-vibe/core/i18n/core/language-utils";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserDetailLevel } from "next-vibe/identity/user/enum";
import { UserRepository } from "next-vibe/identity/user/repository";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { NextRequest } from "next-vibe/ui/lib/request";

import { GrowthJourneyRepository } from "@/leads/growth/repository";

import {
  getTierProductForPlan,
  ProductIds,
  productsRepository,
  SUBSCRIPTION_TIER_PRODUCT_IDS,
} from "../../products/repository-client";
import { BillingInterval } from "../../subscription/enum";
import { PaymentProvider, type PaymentProviderValue } from "../enum";
import { getPaymentProvider } from "../providers";
import {
  checkBuyerCheckoutAvailable,
  getCheckoutProviders,
} from "../providers/availability";
import type { CheckoutSessionResult } from "../providers/types";
import type {
  CheckoutRequestOutput,
  CheckoutResponseOutput,
} from "./definition";
import type { PaymentCheckoutT } from "./i18n";
import { openCheckoutWithFallback } from "./open";
import { recordCheckoutOpened } from "./opened-event";

/**
 * Subscription Checkout Repository
 */
export class SubscriptionCheckoutRepository {
  /**
   * Create a subscription checkout session
   */
  static async createCheckoutSession(
    data: CheckoutRequestOutput,
    user: JwtPrivatePayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: PaymentCheckoutT,
    request?: NextRequest,
  ): Promise<ResponseType<CheckoutResponseOutput>> {
    logger.debug("Function called - before try block", {
      userId: user?.id,
      locale,
    });
    try {
      logger.debug("Step 2: Creating subscription checkout session", {
        userId: user.id,
        planId: data.planId,
        billingInterval: data.billingInterval,
        provider: data.provider,
        locale,
      });

      const unavailable = await checkBuyerCheckoutAvailable(
        user.id,
        data.provider,
        locale,
        logger,
      );
      if (unavailable) {
        return unavailable;
      }

      // Check if user already has an active subscription
      logger.debug("Step 5: Checking for existing subscription");
      const { SubscriptionRepository } =
        await import("../../subscription/repository");
      const existingSubscription = await SubscriptionRepository.getSubscription(
        user.id,
        logger,
        locale,
      );

      if (existingSubscription.success && existingSubscription.data) {
        const { SubscriptionStatus } = await import("../../subscription/enum");
        if (existingSubscription.data.status === SubscriptionStatus.ACTIVE) {
          logger.warn("User already has active subscription", {
            userId: user.id,
            subscriptionId: existingSubscription.data.id,
            currentPlan: existingSubscription.data.plan,
            currentInterval: existingSubscription.data.billingInterval,
            currentProvider: existingSubscription.data.provider,
            requestedPlan: data.planId,
            requestedInterval: data.billingInterval,
            requestedProvider: data.provider,
            repeatCheckout:
              existingSubscription.data.plan === data.planId &&
              existingSubscription.data.billingInterval ===
                data.billingInterval &&
              existingSubscription.data.provider === data.provider,
          });
          return fail({
            message: t("post.errors.alreadySubscribed.detail", {
              userId: user.id,
            }),
            errorType: ErrorResponseTypes.BAD_REQUEST,
          });
        }
      }

      // Get user details from database for customer creation
      logger.debug("Step 6: Importing user repository");

      logger.debug("Step 7: Getting user by ID");
      const userResult = await UserRepository.getUserById(
        user.id,
        UserDetailLevel.STANDARD,
        locale,
        logger,
      );
      logger.debug("Step 8: User result received", {
        success: userResult.success,
      });

      if (!userResult.success || !userResult.data) {
        return fail({
          message: t("post.errors.notFound.detail", { userId: user.id }),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const country = getCountryFromLocale(locale);

      // Map billing interval to payment interval
      const interval =
        data.billingInterval === BillingInterval.MONTHLY ? "month" : "year";

      // The plan picks the tier product (price + monthly credits).
      const tierProductId = getTierProductForPlan(data.planId);
      if (!tierProductId || !productsRepository.canPurchase(tierProductId)) {
        return fail({
          message: t("post.errors.validation.description"),
          errorType: ErrorResponseTypes.BAD_REQUEST,
        });
      }
      const tierProduct = productsRepository.getProduct(
        tierProductId,
        locale,
        interval,
      );
      if (!tierProduct.allowedIntervals.includes(interval)) {
        const { scopedTranslation: productsScopedTranslation } =
          await import("../../products/i18n");
        const definitions = productsRepository.getProductDefinitions();
        const yearlyTier =
          SUBSCRIPTION_TIER_PRODUCT_IDS.find((id) =>
            definitions[id].allowedIntervals.includes("year"),
          ) ?? ProductIds.SUBSCRIPTION;
        return fail({
          message: t("post.errors.validation.reason.yearlyNotAvailable", {
            plan: productsScopedTranslation
              .scopedT(locale)
              .t(definitions[yearlyTier].name),
          }),
          errorType: ErrorResponseTypes.BAD_REQUEST,
        });
      }

      // Generate callback token for webhook verification
      const callbackToken = crypto.randomUUID();
      const userData = userResult.data;

      // One provider attempt: customer + session. A card provider that
      // refuses falls back to the other enabled one (openCheckoutWithFallback).
      const openWith = async (
        providerName: typeof PaymentProviderValue,
      ): Promise<ResponseType<CheckoutSessionResult>> => {
        const provider = getPaymentProvider(providerName);
        const customerResult = await provider.ensureCustomer(
          user.id,
          userData.email || "",
          userData.publicName || "",
          logger,
          locale,
        );
        if (!customerResult.success) {
          return customerResult;
        }
        return provider.createCheckoutSession(
          {
            userId: user.id,
            productId: tierProductId,
            interval,
            country,
            locale,
            successUrl: `${envClient.NEXT_PUBLIC_APP_URL}/${locale}/subscription/overview?cbtoken=${callbackToken}&payment=success&type=subscription&session_id={CHECKOUT_SESSION_ID}`,
            cancelUrl: `${envClient.NEXT_PUBLIC_APP_URL}/${locale}/subscription/overview?payment=canceled&type=subscription`,
            metadata: {
              type: "subscription",
              userId: user.id,
              planId: data.planId,
              billingInterval: data.billingInterval,
              productId: tierProductId,
              interval,
              provider: providerName,
            },
          },
          customerResult.data.customerId,
          logger,
          callbackToken,
          locale,
        );
      };

      const requestedProvider = data.provider || PaymentProvider.STRIPE;
      const opened = await openCheckoutWithFallback({
        requested: requestedProvider,
        available: await getCheckoutProviders(logger),
        open: openWith,
        locale,
        logger,
      });
      if (!opened.success) {
        return opened;
      }
      const session = opened.data;

      await recordCheckoutOpened(
        {
          leadId: user.leadId,
          userId: user.id,
          kind: "subscription",
          provider: session.provider,
          requestedProvider,
          productId: tierProductId,
          planId: data.planId,
          interval,
          sessionId: session.data.sessionId,
        },
        logger,
      );
      // Growth funnel: the page this checkout started from (last touch)
      await GrowthJourneyRepository.recordCheckoutPage(
        { userId: user.id, leadId: user.leadId },
        GrowthJourneyRepository.pageOfRequest(request),
        logger,
      );

      logger.debug("Subscription checkout session created successfully", {
        sessionId: session.data.sessionId,
        provider: session.provider,
        userId: user.id,
      });

      return success({
        success: true,
        sessionId: session.data.sessionId,
        checkoutUrl: session.data.checkoutUrl,
        message: t("post.success.description"),
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      const errorStack = error instanceof Error ? error.stack : undefined;
      logger.error("Failed to create checkout session", {
        errorMessage,
        errorStack,
        errorType: typeof error,
        errorConstructor: error?.constructor?.name,
      });
      return fail({
        message: t("post.errors.server.detail", { error: errorMessage }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  static checkout(
    data: CheckoutRequestOutput,
    user: JwtPrivatePayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: PaymentCheckoutT,
    request?: NextRequest,
  ): Promise<ResponseType<CheckoutResponseOutput>> {
    const requestData = {
      ...data,
      billingInterval: data.billingInterval ?? BillingInterval.MONTHLY,
    };
    return SubscriptionCheckoutRepository.createCheckoutSession(
      requestData,
      user,
      locale,
      logger,
      t,
      request,
    );
  }
}
