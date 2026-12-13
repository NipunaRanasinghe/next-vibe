import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { users } from "next-vibe/identity/user/db";

import { paymentTransactions } from "@/payment/db";

import { RefundAppealStatus, RefundAppealStatusDB } from "./enum";

export const paymentRiskAppeals = pgTable(
  "payment_risk_appeals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentTransactionId: uuid("payment_transaction_id")
      .notNull()
      .unique()
      .references(() => paymentTransactions.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    deletedUserRef: text("deleted_user_ref"),
    status: text("status", { enum: RefundAppealStatusDB })
      .notNull()
      .default(RefundAppealStatus.PENDING),
    message: text("message").notNull(),
    reviewNote: text("review_note"),
    decidedBy: uuid("decided_by").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("payment_risk_appeals_status_date_idx").on(
      table.status,
      table.createdAt,
    ),
    index("payment_risk_appeals_user_idx").on(table.userId),
    check(
      "payment_risk_appeals_distinct_reviewer_check",
      sql`${table.decidedBy} <> ${table.userId}`,
    ),
  ],
);

export const insertPaymentRiskAppealSchema =
  createInsertSchema(paymentRiskAppeals);
export const selectPaymentRiskAppealSchema =
  createSelectSchema(paymentRiskAppeals);
