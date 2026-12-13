import { sql } from "drizzle-orm";
import {
  boolean,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/** Durable terminal accounting and hold ownership for a stored native chat run. */
export const creditNativeWalletRuns = pgTable("credit_native_wallet_runs", {
  runId: uuid("run_id").primaryKey(),
  threadId: uuid("thread_id").notNull(),
  actorId: text("actor_id").notNull(),
  modelId: text("model_id").notNull(),
  holdIds: uuid("hold_ids")
    .array()
    .notNull()
    .default(sql`'{}'::uuid[]`),
  requested: numeric("requested", { precision: 16, scale: 6 }),
  deducted: numeric("deducted", { precision: 16, scale: 6 }),
  partial: boolean("partial"),
  settledAt: timestamp("settled_at", { withTimezone: true }),
});
