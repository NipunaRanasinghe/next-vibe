import "server-only";

import { and, eq, ne, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { paymentTransactions } from "../../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../../enum";
import { scopedTranslation } from "../card-block/i18n";
import { checkCardCheckout } from "../card-block/state";
import {
  blockedCardQuarantine,
  runBlockedCardProtectiveRefund,
} from "../protective-refund/engine";
import { maybeSendCompletedProtectiveRefund } from "../protective-refund/send-mail";
import { stripeCardLinkKeys } from "./keys";
import {
  cardLinkKeysForPayment,
  recordCardPaymentIdentity,
  resolveRelatedCardPaymentAnchors,
} from "./resolver";

type Payment = typeof paymentTransactions.$inferSelect;
const quarantine = z.object({ cardPaymentQuarantined: z.literal(true) });

async function presentedKeys(
  provider: Payment["provider"],
  id: string,
): Promise<readonly string[]> {
  const stored = await cardLinkKeysForPayment(provider, id);
  if (stored.length || provider !== PaymentProvider.STRIPE) {
    return stored;
  }
  // Checkout can arrive before Stripe's charge event. Read this verified intent only.
  const { StripeProvider } = await import("../../providers/stripe/repository");
  const stripe = StripeProvider.getStripe();
  const intent = await stripe?.paymentIntents.retrieve(id, {
    expand: ["latest_charge"],
  });
  const charge = intent?.latest_charge;
  const parsed = z.json().safeParse(charge);
  return parsed.success ? stripeCardLinkKeys(parsed.data) : [];
}

/** A verified, collected card checkout must pass before any credits are granted. */
export async function admitVerifiedCardPurchase({
  payment,
  userId,
  providerPaymentId,
  providerMembershipId,
  settlement,
  locale,
  logger,
}: {
  payment: Payment;
  userId: string;
  providerPaymentId: string | null | undefined;
  providerMembershipId?: string | null;
  settlement?: Pick<Payment, "amount" | "currency">;
  locale: CountryLanguage;
  logger: EndpointLogger;
}): Promise<ResponseType<{ blocked: boolean }>> {
  const { provider } = payment;
  if (
    (provider !== PaymentProvider.WHOP &&
      provider !== PaymentProvider.STRIPE) ||
    payment.mode === CheckoutMode.SETUP
  ) {
    return success({ blocked: false });
  }
  const existingQuarantine = quarantine.safeParse(payment.metadata).success;
  if (existingQuarantine && payment.status === PaymentStatus.REFUNDED) {
    return success({ blocked: true });
  }
  const keys = providerPaymentId
    ? await presentedKeys(provider, providerPaymentId)
    : [];
  await recordCardPaymentIdentity(payment.id, keys);
  const denied =
    existingQuarantine ||
    (await checkCardCheckout(userId, provider, locale, logger, (id, log) =>
      resolveRelatedCardPaymentAnchors(id, log, keys),
    ));
  if (!denied) {
    return success({ blocked: false });
  }
  if (!providerPaymentId) {
    // The verified provider payment ID is required before requesting a refund.
    // Leave this event retryable while the invoice is linked to its charge.
    return fail({
      message: scopedTranslation.scopedT(locale).t("errors.checkoutBlocked"),
      errorType: ErrorResponseTypes.CONFLICT,
    });
  }
  await db
    .update(paymentTransactions)
    .set({
      ...settlement,
      status: PaymentStatus.SUCCEEDED,
      providerPaymentIntentId: providerPaymentId,
      metadata: sql`coalesce(${paymentTransactions.metadata}, '{}'::jsonb) || ${JSON.stringify(
        {
          ...blockedCardQuarantine,
          ...(providerMembershipId && { subscriptionId: providerMembershipId }),
        },
      )}::jsonb`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(paymentTransactions.id, payment.id),
        eq(paymentTransactions.userId, userId),
        ne(paymentTransactions.status, PaymentStatus.REFUNDED),
      ),
    );
  const result = await runBlockedCardProtectiveRefund(
    { paymentId: payment.id, userId, provider, providerPaymentId },
    logger,
  );
  if (!result.success) {
    return result;
  }
  await maybeSendCompletedProtectiveRefund(result.data, logger);
  logger.warn("Verified card payment held before fulfillment", {
    caseId: result.data.caseId,
    paymentId: payment.id,
    provider,
  });
  return success({ blocked: true });
}

const stripeInvoicePaymentSchema = z.object({
  payments: z
    .object({
      data: z.array(
        z.object({
          status: z.string(),
          payment: z.object({
            payment_intent: z
              .union([z.string(), z.object({ id: z.string() })])
              .nullish(),
          }),
        }),
      ),
    })
    .nullish(),
});

/** Stripe's invoice event may arrive ahead of its invoice-payment event. */
export async function stripePaymentIntentForInvoice(
  invoiceId: string,
): Promise<string | null> {
  const { StripeProvider } = await import("../../providers/stripe/repository");
  const stripe = StripeProvider.getStripe();
  const invoice = await stripe?.invoices.retrieve(invoiceId, {
    expand: ["payments.data.payment.payment_intent"],
  });
  const parsed = stripeInvoicePaymentSchema.safeParse(invoice);
  if (!parsed.success) {
    return null;
  }
  const paid =
    parsed.data.payments?.data.filter((entry) => entry.status === "paid") ?? [];
  const [sole] = paid.length === 1 ? paid : [];
  const intent = sole?.payment.payment_intent;
  return typeof intent === "string" ? intent : (intent?.id ?? null);
}
