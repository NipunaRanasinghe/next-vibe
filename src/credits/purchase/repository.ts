/**
 * Credit Purchase Repository
 * Handles payment provider checkout session creation for credit packs.
 * Packs top up a live plan (Max, 2026-11-17): no plan, no pack.
 */

import "server-only";

import { randomBytes } from "node:crypto";

import { coreClientEnv as envClient } from "next-vibe/core/env-client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { getCountryFromLocale } from "next-vibe/core/i18n/core/language-utils";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { UserDetailLevel } from "next-vibe/identity/user/enum";
import { UserRepository } from "next-vibe/identity/user/repository";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { NextRequest } from "next-vibe/ui/lib/request";

import { GrowthJourneyRepository } from "@/leads/growth/repository";

import { openCheckoutWithFallback } from "../../payment/checkout/open";
import { recordCheckoutOpened } from "../../payment/checkout/opened-event";
import type { PaymentProviderValue } from "../../payment/enum";
import { getPaymentProvider } from "../../payment/providers";
import {
  checkCheckoutProviderAvailable,
  getCheckoutProviders,
} from "../../payment/providers/availability";
import type { CheckoutSessionResult } from "../../payment/providers/types";
import { checkCardCheckout } from "../../payment/risk/card-block/state";
import type {
  CreditsPurchasePostRequestOutput,
  CreditsPurchasePostResponseOutput,
} from "./definition";
import type { CreditsPurchaseT } from "./i18n";

/**
 * Credit Purchase Repository
 */
export class CreditPurchaseRepository {
  /**
   * Generate a secure callback token for payment redirects
   */
  private static generateCallbackToken(): string {
    // Generate a secure random token (32 bytes = 64 hex characters)
    return randomBytes(32).toString("hex");
  }

  /**
   * Create a payment provider checkout session for credit pack purchase
   */
  static async createCheckoutSession(
    data: CreditsPurchasePostRequestOutput,
    userId: string,
    leadId: string,
    locale: CountryLanguage,
    logger: EndpointLogger,
    t: CreditsPurchaseT,
    request?: NextRequest,
  ): Promise<ResponseType<CreditsPurchasePostResponseOutput>> {
    try {
      logger.debug("createCheckoutSession START", {
        userId,
        quantity: data.quantity,
        locale,
      });

      const denied = await checkCardCheckout(
        userId,
        data.provider,
        locale,
        logger,
      );
      if (denied) {
        return denied;
      }

      logger.debug("About to get user by ID");

      const userResult = await UserRepository.getUserById(
        userId,
        UserDetailLevel.STANDARD,
        locale,
        logger,
      );

      logger.debug("User result", {
        success: userResult.success,
      });

      if (!userResult.success) {
        return userResult;
      }

      const user = userResult.data;

      // Packs are a top-up for subscribers only, card and crypto alike.
      const { hasLivePlan } = await import("../../subscription/active-plan");
      if (!(await hasLivePlan(userId))) {
        return fail({
          message: t("post.errors.planRequired.description"),
          errorType: ErrorResponseTypes.FORBIDDEN,
        });
      }

      const unavailable = await checkCheckoutProviderAvailable(
        data.provider,
        locale,
        logger,
      );
      if (unavailable) {
        return unavailable;
      }

      const country = getCountryFromLocale(locale);

      // Get product and calculate totals based on quantity
      const { productsRepository } =
        await import("../../products/repository-client");
      const packProductId = data.productId;
      if (!productsRepository.canPurchase(packProductId)) {
        return fail({
          message: t("post.errors.notFound.title"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }
      const product = productsRepository.getProduct(
        packProductId,
        locale,
        "one_time",
      );
      const totalAmount = product.price * data.quantity;
      const totalCredits = product.credits * data.quantity;

      // Generate secure callback token for redirect verification
      const callbackToken = this.generateCallbackToken();

      // One provider attempt: customer + session. A card provider that
      // refuses falls back to the other enabled one (openCheckoutWithFallback).
      const openWith = async (
        providerName: typeof PaymentProviderValue,
      ): Promise<ResponseType<CheckoutSessionResult>> => {
        const provider = getPaymentProvider(providerName);
        const customerResult = await provider.ensureCustomer(
          userId,
          user.email,
          user.publicName,
          logger,
          locale,
        );
        if (!customerResult.success) {
          return customerResult;
        }
        logger.debug("About to create checkout session", {
          userId,
          provider: providerName,
          productId: packProductId,
          country,
          quantity: data.quantity,
          totalAmount,
          totalCredits,
        });
        // We calculate the total on our side and send it as one line item.
        return provider.createCheckoutSession(
          {
            userId,
            productId: packProductId,
            interval: "one_time",
            country,
            locale,
            successUrl: `${envClient.NEXT_PUBLIC_APP_URL}/${locale}/subscription/overview?cbtoken=${callbackToken}&payment=success&type=credits`,
            cancelUrl: `${envClient.NEXT_PUBLIC_APP_URL}/${locale}/subscription/overview?payment=canceled&type=credits`,
            metadata: {
              userId,
              type: "credit_pack",
              productId: packProductId,
              quantity: data.quantity.toString(),
              totalAmount: totalAmount.toString(),
              totalCredits: totalCredits.toString(),
            },
          },
          customerResult.data.customerId,
          logger,
          callbackToken,
          locale,
        );
      };

      const opened = await openCheckoutWithFallback({
        requested: data.provider,
        available: await getCheckoutProviders(logger),
        open: openWith,
        locale,
        logger,
      });
      if (!opened.success) {
        return opened;
      }

      await recordCheckoutOpened(
        {
          leadId,
          userId,
          kind: "credit_pack",
          provider: opened.data.provider,
          requestedProvider: data.provider,
          productId: packProductId,
          interval: "one_time",
          quantity: data.quantity,
          sessionId: opened.data.data.sessionId,
        },
        logger,
      );
      // Growth funnel: the page this checkout started from (last touch)
      await GrowthJourneyRepository.recordCheckoutPage(
        { userId, leadId },
        GrowthJourneyRepository.pageOfRequest(request),
        logger,
      );

      const sessionData = opened.data.data;

      return success({
        checkoutUrl: sessionData.checkoutUrl,
        sessionId: sessionData.sessionId,
        totalAmount,
        totalCredits,
      });
    } catch (error) {
      logger.error("Failed to create credit pack checkout session", {
        error: parseError(error),
        userId,
        quantity: data.quantity,
      });
      return fail({
        message: t("post.errors.server.detail", {
          error: parseError(error).message,
        }),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
  }
}
