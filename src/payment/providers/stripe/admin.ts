/**
 * Stripe Admin Tools
 * Stripe-specific admin operations: invoice, portal, refund
 * Separated from main payment repository for clean provider abstraction
 */

import "server-only";

import { eq } from "drizzle-orm";
import { coreEnv } from "next-vibe/core/env";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { paymentTransactions } from "../../db";
import { InvoiceStatus, PaymentProvider } from "../../enum";
import type {
  PaymentInvoiceRequestOutput,
  PaymentInvoiceResponseOutput,
} from "../../invoice/definition";
import { scopedTranslation as invoiceScopedTranslation } from "../../invoice/i18n";
import type {
  PaymentPortalRequestOutput,
  PaymentPortalResponseOutput,
} from "../../portal/definition";
import { scopedTranslation as portalScopedTranslation } from "../../portal/i18n";
import { PaymentClawbackRepository } from "../../refund/clawback";
import type {
  PaymentRefundRequestOutput,
  PaymentRefundResponseOutput,
} from "../../refund/definition";
import { canStartStripeRefund } from "../../refund/eligibility";
import { scopedTranslation as refundScopedTranslation } from "../../refund/i18n";
import { checkCardCheckout } from "../../risk/card-block/state";
import { scopedTranslation as stripeScopedTranslation } from "./i18n";
import { StripeProvider } from "./repository";

export interface StripeAdminTools {
  createInvoice(
    userId: string,
    data: PaymentInvoiceRequestOutput,
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): Promise<ResponseType<PaymentInvoiceResponseOutput>>;

  createCustomerPortal(
    userId: string,
    data: PaymentPortalRequestOutput,
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): Promise<ResponseType<PaymentPortalResponseOutput>>;

  createRefund(
    userId: string,
    data: PaymentRefundRequestOutput,
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): Promise<ResponseType<PaymentRefundResponseOutput>>;
}

export class StripeAdminToolsImpl implements StripeAdminTools {
  private async findStripeCustomerByUserId(
    userId: string,
    logger: EndpointLogger,
  ): Promise<string | null> {
    try {
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user?.stripeCustomerId) {
        logger.debug("No Stripe customer ID found for user", { userId });
        return null;
      }

      // Verify the customer exists in Stripe (handles test->prod migration)
      const stripe = StripeProvider.getStripe();
      if (!stripe) {
        return null;
      }
      try {
        await stripe.customers.retrieve(user.stripeCustomerId);
        return user.stripeCustomerId;
      } catch (retrieveError) {
        const error = parseError(retrieveError);
        // If customer doesn't exist (e.g., test ID in production), clear it
        if (
          error.message.includes("No such customer") ||
          error.message.includes("resource_missing")
        ) {
          logger.warn("Invalid Stripe customer ID detected, clearing it", {
            userId,
            oldCustomerId: user.stripeCustomerId,
            error: error.message,
          });

          // Clear invalid customer ID
          await db
            .update(users)
            .set({ stripeCustomerId: null })
            .where(eq(users.id, userId));

          return null;
        }
        // Other errors will be caught by outer catch
        logger.error("Error retrieving Stripe customer", {
          userId,
          error: error.message,
        });
        return null;
      }
    } catch (error) {
      logger.error("Error finding Stripe customer", {
        error: parseError(error),
        userId,
      });
      return null;
    }
  }

  async createInvoice(
    userId: string,
    data: PaymentInvoiceRequestOutput,
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): Promise<ResponseType<PaymentInvoiceResponseOutput>> {
    const { t: tInvoice } = invoiceScopedTranslation.scopedT(locale);
    const { t: tStripe } = stripeScopedTranslation.scopedT(locale);
    try {
      logger.debug("Creating invoice", {
        userId,
        amount: data.amount,
        currency: data.currency,
      });

      let invoiceUserId = data.customerId ?? userId;
      if (data.customerId?.startsWith("cus_")) {
        const [customer] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.stripeCustomerId, data.customerId))
          .limit(1);
        invoiceUserId = customer?.id ?? "";
      }
      if (invoiceUserId) {
        const denied = await checkCardCheckout(
          invoiceUserId,
          PaymentProvider.STRIPE,
          locale,
          logger,
        );
        if (denied) {
          return denied;
        }
      }
      const stripeClient = StripeProvider.getStripe();
      if (!stripeClient) {
        return fail({
          message: tStripe("errors.notConfigured.title"),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }
      const stripeCustomerId = invoiceUserId
        ? await this.findStripeCustomerByUserId(invoiceUserId, logger)
        : null;
      if (!stripeCustomerId) {
        logger.error("payment.invoice.error.customerNotFound", { userId });
        return fail({
          message: tInvoice("post.errors.notFound.noStripeCustomer"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const invoice = await stripeClient.invoices.create({
        customer: stripeCustomerId,
        collection_method: "send_invoice",
        ...(data.dueDate
          ? { due_date: Math.floor(data.dueDate.getTime() / 1000) }
          : { days_until_due: 30 }),
        description: data.description,
        metadata: {
          ...data.metadata,
          userId: invoiceUserId,
        },
      });

      await stripeClient.invoiceItems.create({
        customer: stripeCustomerId,
        invoice: invoice.id,
        amount: Math.round(data.amount * 100),
        currency: data.currency.toLowerCase(),
        description: data.description || tInvoice("defaultItem"),
      });

      const finalizedInvoice = await stripeClient.invoices.finalizeInvoice(
        invoice.id,
        {
          auto_advance: true,
        },
      );

      logger.debug("Invoice created successfully", {
        invoiceId: finalizedInvoice.id,
        userId,
      });

      return success({
        success: true,
        message: tInvoice("success.created"),
        invoice: {
          id: finalizedInvoice.id,
          userId: invoiceUserId,
          stripeInvoiceId: finalizedInvoice.id,
          invoiceNumber: finalizedInvoice.number || "N/A",
          amount: data.amount,
          currency: data.currency,
          status:
            finalizedInvoice.status === "open"
              ? InvoiceStatus.OPEN
              : finalizedInvoice.status === "paid"
                ? InvoiceStatus.PAID
                : finalizedInvoice.status === "void"
                  ? InvoiceStatus.VOID
                  : finalizedInvoice.status === "uncollectible"
                    ? InvoiceStatus.UNCOLLECTIBLE
                    : InvoiceStatus.DRAFT,
          invoiceUrl: finalizedInvoice.hosted_invoice_url || "",
          invoicePdf: finalizedInvoice.invoice_pdf || "",
          dueDate: finalizedInvoice.due_date
            ? new Date(finalizedInvoice.due_date * 1000)
            : (data.dueDate ?? new Date(finalizedInvoice.created * 1000)),
          paidAt: finalizedInvoice.status_transitions?.paid_at
            ? new Date(finalizedInvoice.status_transitions.paid_at * 1000)
            : undefined,
          createdAt: new Date(finalizedInvoice.created * 1000),
          updatedAt: new Date(),
        },
      });
    } catch (error) {
      const parsedError = parseError(error);
      logger.error("payment.invoice.error.failed", {
        error: parsedError.message,
        userId,
      });

      return fail({
        message: tInvoice("post.errors.server.detail", {
          error: parsedError.message,
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  async createCustomerPortal(
    userId: string,
    data: PaymentPortalRequestOutput,
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): Promise<ResponseType<PaymentPortalResponseOutput>> {
    const { t: tPortal } = portalScopedTranslation.scopedT(locale);
    const { t: tStripe } = stripeScopedTranslation.scopedT(locale);
    const stripeClient = StripeProvider.getStripe();
    if (!stripeClient) {
      return fail({
        message: tStripe("errors.notConfigured.title"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    try {
      logger.debug("Creating customer portal session", { userId });

      const stripeCustomerId = await this.findStripeCustomerByUserId(
        userId,
        logger,
      );
      if (!stripeCustomerId) {
        logger.error("payment.portal.error.customerNotFound", { userId });
        return fail({
          message: tPortal("post.errors.notFound.noStripeCustomer"),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const session = await stripeClient.billingPortal.sessions.create({
        customer: stripeCustomerId,
        return_url:
          data.returnUrl || `${coreEnv.NEXT_PUBLIC_APP_URL}/dashboard`,
      });

      logger.debug("Customer portal session created", {
        sessionId: session.id,
        userId,
      });

      return success({
        success: true,
        message: tPortal("success.created"),
        customerPortalUrl: session.url,
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      // Check for Stripe portal configuration error
      if (
        errorMessage.includes("No configuration provided") ||
        errorMessage.includes("default configuration has not been created")
      ) {
        logger.warn("payment.portal.error.notConfigured", {
          errorMessage,
          userId,
        });

        return fail({
          message: tPortal("post.errors.server.portalNotConfigured"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }

      logger.error("payment.portal.error.failed", {
        errorMessage,
        errorStack: error instanceof Error ? error.stack : undefined,
        userId,
      });

      return fail({
        message: tPortal("post.errors.server.detail", { error: errorMessage }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  async createRefund(
    userId: string,
    data: PaymentRefundRequestOutput,
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): Promise<ResponseType<PaymentRefundResponseOutput>> {
    const { t: tRefund } = refundScopedTranslation.scopedT(locale);
    const { t: tStripe } = stripeScopedTranslation.scopedT(locale);
    const stripeClient = StripeProvider.getStripe();
    if (!stripeClient) {
      return fail({
        message: tStripe("errors.notConfigured.title"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
    try {
      logger.debug("Creating refund", {
        userId,
        transactionId: data.transactionId,
        amount: data.amount,
      });

      // Admin-only endpoint (payment/refund allowedRoles = ADMIN): look the
      // transaction up by id alone — it belongs to the customer, not the admin.
      const [transaction] = await db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, data.transactionId))
        .limit(1);

      if (!transaction) {
        logger.error("payment.refund.error.transactionNotFound", {
          transactionId: data.transactionId,
          userId,
        });
        return fail({
          message: tRefund("post.errors.notFound.detail", {
            transactionId: data.transactionId,
          }),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      if (!canStartStripeRefund(transaction)) {
        return fail({
          message: tRefund("post.errors.validation.ineligible"),
          errorType: ErrorResponseTypes.BAD_REQUEST,
        });
      }

      // Legacy rows only stored the checkout session ID.
      let paymentIntentId = transaction.providerPaymentIntentId?.startsWith(
        "pi_",
      )
        ? transaction.providerPaymentIntentId
        : null;
      if (
        !paymentIntentId &&
        transaction.providerSessionId?.startsWith("cs_")
      ) {
        const session = await stripeClient.checkout.sessions.retrieve(
          transaction.providerSessionId,
        );
        paymentIntentId =
          typeof session.payment_intent === "string"
            ? session.payment_intent
            : (session.payment_intent?.id ?? null);
        if (paymentIntentId) {
          await db
            .update(paymentTransactions)
            .set({ providerPaymentIntentId: paymentIntentId })
            .where(eq(paymentTransactions.id, transaction.id));
        }
      }
      if (!paymentIntentId) {
        logger.error("payment.refund.error.noPaymentIntent", {
          transactionId: data.transactionId,
        });
        return fail({
          message: tRefund("post.errors.server.noPaymentIntent"),
          errorType: ErrorResponseTypes.BAD_REQUEST,
        });
      }

      const refund = await stripeClient.refunds.create({
        payment_intent: paymentIntentId,
        amount: data.amount ? Math.round(data.amount * 100) : undefined,
        reason:
          data.reason === "duplicate" || data.reason === "fraudulent"
            ? data.reason
            : "requested_by_customer",
        metadata: {
          ...(transaction.userId ? { userId: transaction.userId } : {}),
          adminId: userId,
          transactionId: data.transactionId,
        },
      });

      // Claw back right away (the charge.refunded webhook does the same and is
      // idempotent against this — cumulative fraction, never double-revoked).
      const chargeId =
        typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
      if (chargeId) {
        const charge = await stripeClient.charges.retrieve(chargeId);
        const clawback = await PaymentClawbackRepository.reverseCharge(
          {
            kind: "refund",
            paymentIntentId,
            providerSessionId: transaction.providerSessionId,
            customerId:
              typeof charge.customer === "string"
                ? charge.customer
                : (charge.customer?.id ?? null),
            chargeCreatedAt: new Date(charge.created * 1000),
            reversedFraction:
              charge.amount > 0 ? charge.amount_refunded / charge.amount : 1,
            sourceRef: refund.id,
          },
          logger,
        );
        if (!clawback.success) {
          logger.error(
            "Refund issued but credit clawback failed — webhook retry will reapply",
            {
              refundId: refund.id,
              transactionId: data.transactionId,
            },
          );
        }
      }

      logger.debug("Refund created successfully", {
        refundId: refund.id,
        transactionId: data.transactionId,
        userId,
      });

      return success({
        success: true,
        message: tRefund("success.created"),
        refund: {
          id: refund.id,
          userId: transaction.userId,
          transactionId: data.transactionId,
          stripeRefundId: refund.id,
          amount: (refund.amount || 0) / 100,
          currency: refund.currency.toUpperCase(),
          status: refund.status || "pending",
          reason: data.reason || tRefund("reason.requestedByCustomer"),
          createdAt: new Date(refund.created * 1000),
          updatedAt: new Date(),
        },
      });
    } catch (error) {
      const parsedError = parseError(error);
      logger.error("payment.refund.error.failed", {
        error: parsedError.message,
        userId,
        transactionId: data.transactionId,
      });

      return fail({
        message: tRefund("post.errors.server.detail", {
          error: parsedError.message,
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}

export const stripeAdminTools = new StripeAdminToolsImpl();
