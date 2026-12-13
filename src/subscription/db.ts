/**
 * Subscription Database Schema
 * Subscription management and billing
 */

import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { users } from "next-vibe/identity/user/db";
import type { z } from "zod";

import { PaymentProvider, PaymentProviderDB } from "../payment/enum";
import { catalogProducts } from "../products/db";
import {
  BillingInterval,
  BillingIntervalDB,
  CancellationReasonDB,
  CancellationSourceDB,
  CancellationTriggerDB,
  SubscriptionPlanDB,
  SubscriptionStatus,
  SubscriptionStatusDB,
} from "./enum";

/**
 * NOTE: Using text() with enum constraint instead of pgEnum() because translation keys
 * exceed PostgreSQL's 63-byte enum label limit. Type safety is maintained through
 * Drizzle's enum constraint and Zod validation.
 */

/**
 * Subscriptions Table
 * Stores subscription information for users
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .unique()
      .references(() => users.id, { onDelete: "set null" }),
    deletedUserRef: text("deleted_user_ref"),
    status: text("status", { enum: SubscriptionStatusDB })
      .notNull()
      .default(SubscriptionStatus.INCOMPLETE),
    planId: text("plan_id", { enum: SubscriptionPlanDB }).notNull(),
    billingInterval: text("billing_interval", { enum: BillingIntervalDB })
      .notNull()
      .default(BillingInterval.MONTHLY),

    // Subscription period information
    currentPeriodStart: timestamp("current_period_start", {
      withTimezone: true,
    }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),

    // Cancellation information
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    cancelAt: timestamp("cancel_at", { withTimezone: true }), // When subscription will be canceled (Stripe cancel_at)
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    // Why it was canceled: normalized category (Stripe feedback, Whop
    // cancel_option or the in-app picker), the provider's raw value or own
    // label, the customer's free text, and what ended it (Stripe reason).
    cancellationReason: text("cancellation_reason", {
      enum: CancellationReasonDB,
    }),
    cancellationFeedback: text("cancellation_feedback"),
    cancellationComment: text("cancellation_comment"),
    cancellationTrigger: text("cancellation_trigger", {
      enum: CancellationTriggerDB,
    }),
    cancellationSource: text("cancellation_source", {
      enum: CancellationSourceDB,
    }),
    // Set once the ops churn alert for the current cancellation went out;
    // cleared when the subscription is reactivated.
    cancellationAlertedAt: timestamp("cancellation_alerted_at", {
      withTimezone: true,
    }),

    // Grace period for failed payments
    paymentFailedAt: timestamp("payment_failed_at", { withTimezone: true }), // When the last payment failed
    gracePeriodEndsAt: timestamp("grace_period_ends_at", {
      withTimezone: true,
    }), // When grace period ends (user loses access)

    // Trial information
    trialStart: timestamp("trial_start", { withTimezone: true }),
    trialEnd: timestamp("trial_end", { withTimezone: true }),

    // Product reference (code-defined)
    productId: text("product_id").notNull().default("subscription"),

    // Subscription interval
    interval: text("interval").notNull().default("month"),

    // Payment provider info
    provider: text("provider", { enum: PaymentProviderDB })
      .notNull()
      .default(PaymentProvider.STRIPE),
    providerSubscriptionId: text("provider_subscription_id").unique(),

    // Provider-specific IDs (for managing recurring subscriptions)
    providerPriceId: text("provider_price_id"),
    providerProductId: text("provider_product_id"),

    // Catalog product reference (soft ref — no FK constraint)
    catalogProductId: uuid("catalog_product_id"),

    // Metadata
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("subscriptions_deleted_user_idx").on(table.deletedUserRef)],
);

/**
 * Subscription Relations
 */
export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(users, {
    fields: [subscriptions.userId],
    references: [users.id],
  }),
  catalogProduct: one(catalogProducts, {
    fields: [subscriptions.catalogProductId],
    references: [catalogProducts.id],
  }),
}));

/**
 * Zod schemas for subscription table
 */
export const insertSubscriptionSchema = createInsertSchema(subscriptions);
export const selectSubscriptionSchema = createSelectSchema(subscriptions);

/**
 * Type Exports
 */
export type Subscription = z.infer<typeof selectSubscriptionSchema>;
export type NewSubscription = z.infer<typeof insertSubscriptionSchema>;
