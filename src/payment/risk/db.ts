import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";

import { paymentTransactions } from "../db";
import type { PaymentAttemptActivity } from "./attempt-rules";
import { PaymentRiskActionDB, PaymentRiskLevelDB } from "./enum";
import type { PaymentRiskSignal } from "./rules";

export const paymentRiskAssessments = pgTable(
  "payment_risk_assessments",
  {
    paymentTransactionId: uuid("payment_transaction_id")
      .primaryKey()
      .references(() => paymentTransactions.id, { onDelete: "cascade" }),
    score: integer("score").notNull(),
    level: text("level", { enum: PaymentRiskLevelDB }).notNull(),
    signals: jsonb("signals").$type<PaymentRiskSignal[]>().notNull(),
    attemptActivity: jsonb("attempt_activity").$type<PaymentAttemptActivity>(),
    action: text("action", { enum: PaymentRiskActionDB }).notNull(),
    rulesVersion: integer("rules_version").notNull(),
    assessedAt: timestamp("assessed_at").defaultNow().notNull(),
  },
  (table) => [
    index("payment_risk_assessments_level_date_idx").on(
      table.level,
      table.assessedAt,
    ),
  ],
);

export const insertPaymentRiskAssessmentSchema = createInsertSchema(
  paymentRiskAssessments,
);
export const selectPaymentRiskAssessmentSchema = createSelectSchema(
  paymentRiskAssessments,
);
