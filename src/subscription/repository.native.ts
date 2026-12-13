/**
 * Native Subscription Repository
 * Implements SubscriptionRepository static interface for React Native
 */

import { type CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { nativeEndpoint } from "next-vibe/platforms/react-native/native-endpoint";

import type { WebhookData } from "@/payment/providers/types";

import type { SubscriptionCancelDeleteRequestOutput } from "./cancel/definition";
import type {
  SubscriptionCreatePostRequestOutput,
  SubscriptionCreatePostResponseOutput,
} from "./create/definition";
import type { SubscriptionGetResponseOutput } from "./definition";
import subscriptionEndpoints from "./definition";
import type { SubscriptionRepositoryType } from "./repository";
import type {
  SubscriptionUpdatePutRequestOutput,
  SubscriptionUpdatePutResponseOutput,
} from "./update/definition";

/**
 * Native Subscription Repository - Static class pattern
 */
export class SubscriptionRepository {
  private static readonly STRIPE_STATUS_MAP = {};

  // oxlint-disable-next-line no-unused-vars
  private static isSubscriptionPlan(_planId: string): boolean {
    return false;
  }

  private static renewalSessionKey(
    // oxlint-disable-next-line no-unused-vars
    _providerSubscriptionId: string,
    // oxlint-disable-next-line no-unused-vars
    _periodEndMs: number,
  ): string {
    return "";
  }

  private static calculateSubscriptionPeriod(
    // oxlint-disable-next-line no-unused-vars
    _subscription: never,
  ): {
    currentPeriodStart: number;
    currentPeriodEnd: number;
  } {
    return { currentPeriodStart: 0, currentPeriodEnd: 0 };
  }
  static async getSubscription(
    // oxlint-disable-next-line no-unused-vars
    _userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
    // oxlint-disable-next-line no-unused-vars
    _options: { syncWithProvider?: boolean } = {},
  ): Promise<ResponseType<SubscriptionGetResponseOutput>> {
    const response = await nativeEndpoint(
      subscriptionEndpoints.GET,
      {},
      logger,
      locale,
    );

    if (response.success) {
      return success(response.data);
    }

    // Upstream already interpolated its params into `message`, so forwarding the
    // message alone preserves the full detail.
    return fail({
      message: response.message,
      errorType: response.errorType ?? ErrorResponseTypes.INTERNAL_ERROR,
    });
  }

  static async createSubscription(
    // oxlint-disable-next-line no-unused-vars
    _data: SubscriptionCreatePostRequestOutput,
    // oxlint-disable-next-line no-unused-vars
    _user: JwtPayloadType,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
  ): Promise<ResponseType<SubscriptionCreatePostResponseOutput>> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error("createSubscription is not implemented on native");
  }

  static async updateSubscription(
    // oxlint-disable-next-line no-unused-vars
    _data: SubscriptionUpdatePutRequestOutput,
    // oxlint-disable-next-line no-unused-vars
    _userId: string,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
  ): Promise<ResponseType<SubscriptionUpdatePutResponseOutput>> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error("updateSubscription is not implemented on native");
  }

  static async cancelSubscription(
    // oxlint-disable-next-line no-unused-vars
    _data: SubscriptionCancelDeleteRequestOutput,
    // oxlint-disable-next-line no-unused-vars
    _userId: string,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
  ): Promise<ResponseType<{ success: boolean; message: string }>> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error("cancelSubscription is not implemented on native");
  }

  static async handleSubscriptionCheckout(
    // oxlint-disable-next-line no-unused-vars
    _session: WebhookData,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
  ): Promise<{ startMs: number; endMs: number } | undefined> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error("handleSubscriptionCheckout is not implemented on native");
  }

  static async handleInvoicePaymentSucceeded(
    // oxlint-disable-next-line no-unused-vars
    _invoice: WebhookData,
    // oxlint-disable-next-line no-unused-vars
    _subscriptionId: string,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
  ): Promise<ResponseType<void>> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error(
      "handleInvoicePaymentSucceeded is not implemented on native",
    );
  }

  static async handleSubscriptionCanceled(
    // oxlint-disable-next-line no-unused-vars
    _subscriptionId: string,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
  ): Promise<void> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error("handleSubscriptionCanceled is not implemented on native");
  }

  static async handleProviderSubscriptionState(
    // oxlint-disable-next-line no-unused-vars
    _state: WebhookData,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
  ): Promise<void> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error(
      "handleProviderSubscriptionState is not implemented on native",
    );
  }

  static async handleSubscriptionUpdated(
    // oxlint-disable-next-line no-unused-vars
    _subscriptionId: string,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
  ): Promise<void> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error("handleSubscriptionUpdated is not implemented on native");
  }

  static async syncSubscriptionWithStripe(
    // oxlint-disable-next-line no-unused-vars
    _userId: string,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
  ): Promise<ResponseType<{ message: string; changes: string[] }>> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error("syncSubscriptionWithStripe is not implemented on native");
  }

  static async handleInvoicePaymentFailed(
    // oxlint-disable-next-line no-unused-vars
    _invoice: WebhookData,
    // oxlint-disable-next-line no-unused-vars
    _subscriptionId: string,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
  ): Promise<void> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error("handleInvoicePaymentFailed is not implemented on native");
  }

  static async handleNowPaymentsSuccessRedirect(
    // oxlint-disable-next-line no-unused-vars
    _npId: string,
    // oxlint-disable-next-line no-unused-vars
    _userId: string,
    // oxlint-disable-next-line no-unused-vars
    _locale: CountryLanguage,
    // oxlint-disable-next-line no-unused-vars
    _logger: EndpointLogger,
  ): Promise<void> {
    // oxlint-disable-next-line restricted-syntax
    throw new Error(
      "handleNowPaymentsSuccessRedirect is not implemented on native",
    );
  }
}

// Compile-time type check
export type SubscriptionRepositoryTypeCheck =
  typeof SubscriptionRepository extends SubscriptionRepositoryType
    ? SubscriptionRepositoryType
    : never;
