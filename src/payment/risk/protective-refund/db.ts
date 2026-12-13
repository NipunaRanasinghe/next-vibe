import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "next-vibe/identity/user/db";

import { paymentTransactions } from "../../db";
import { PaymentProviderDB } from "../../enum";

export const protectiveRefundPaymentStatuses = [
  "pending",
  "dispatching",
  "ambiguous",
  "confirmed",
  "refunded",
  "failed",
  "unsupported",
] as const;

export const protectiveRefundMembershipStatuses = [
  "pending",
  "dispatching",
  "ambiguous",
  "canceled",
  "failed",
] as const;

export interface ProtectiveRefundReceipt {
  refundId: string;
  amountMinor: number;
  currency: string;
  refundedAt: string;
}

export const protectiveRefundCases = pgTable(
  "payment_protective_refund_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    deletedUserRef: text("deleted_user_ref"),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    deletedActorUserRef: text("deleted_actor_user_ref"),
    scope: text("scope", { enum: ["payment", "user"] }).notNull(),
    trigger: text("trigger", { enum: ["manual", "blocked_card"] })
      .notNull()
      .default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    mailClaimedAt: timestamp("mail_claimed_at", { withTimezone: true }),
    mailSentAt: timestamp("mail_sent_at", { withTimezone: true }),
  },
  (table) => [
    index("payment_protective_refund_cases_owner_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("payment_protective_refund_cases_actor_idx").on(table.actorUserId),
    index("payment_protective_refund_cases_deleted_idx").on(
      table.deletedUserRef,
    ),
  ],
);

export const protectiveRefundPayments = pgTable(
  "payment_protective_refund_payments",
  {
    paymentId: uuid("payment_transaction_id")
      .primaryKey()
      .references(() => paymentTransactions.id, { onDelete: "restrict" }),
    caseId: uuid("case_id")
      .notNull()
      .references(() => protectiveRefundCases.id, {
        onDelete: "restrict",
      }),
    status: text("status", { enum: protectiveRefundPaymentStatuses })
      .notNull()
      .default("pending"),
    idempotencyKey: uuid("idempotency_key").notNull().defaultRandom(),
    providerSubscriptionId: text("provider_subscription_id"),
    dispatchStartedAt: timestamp("dispatch_started_at", { withTimezone: true }),
    confirmedAmountMinor: bigint("confirmed_amount_minor", { mode: "number" }),
    confirmedCurrency: text("confirmed_currency"),
    receipts: jsonb("receipts").$type<ProtectiveRefundReceipt[]>(),
  },
  (table) => [
    index("payment_protective_refund_payments_case_idx").on(table.caseId),
  ],
);

export const protectiveRefundMemberships = pgTable(
  "payment_protective_refund_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    caseId: uuid("case_id")
      .notNull()
      .references(() => protectiveRefundCases.id, {
        onDelete: "restrict",
      }),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    deletedUserRef: text("deleted_user_ref"),
    provider: text("provider", { enum: PaymentProviderDB }).notNull(),
    providerSubscriptionId: text("provider_subscription_id"),
    localSubscriptionId: uuid("local_subscription_id"),
    currentPeriodStart: timestamp("current_period_start", {
      withTimezone: true,
    }),
    membershipKey: text("membership_key").notNull(),
    status: text("status", { enum: protectiveRefundMembershipStatuses })
      .notNull()
      .default("pending"),
    idempotencyKey: uuid("idempotency_key").notNull().defaultRandom(),
  },
  (table) => [
    unique("payment_protective_refund_memberships_case_key").on(
      table.caseId,
      table.membershipKey,
    ),
    index("payment_protective_refund_memberships_provider_idx").on(
      table.userId,
      table.provider,
      table.providerSubscriptionId,
    ),
    index("payment_protective_refund_memberships_local_idx").on(
      table.userId,
      table.localSubscriptionId,
      table.currentPeriodStart,
    ),
    check(
      "payment_protective_refund_memberships_identity_check",
      sql`${table.providerSubscriptionId} IS NOT NULL OR (${table.localSubscriptionId} IS NOT NULL AND ${table.currentPeriodStart} IS NOT NULL)`,
    ),
  ],
);
