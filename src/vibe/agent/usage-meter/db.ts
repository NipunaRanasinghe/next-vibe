import {
  doublePrecision,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import type { z } from "zod";

import type { UsageMeterEntry } from "./schema";

/** Retained independently of chat history so deleting a thread cannot erase spend. */
export const agentUsageLedger = pgTable(
  "agent_usage_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull(),
    chargeKey: text("charge_key").notNull(),
    actorId: uuid("actor_id").notNull(),
    threadId: uuid("thread_id"),
    messageId: uuid("message_id"),
    feature: text("feature").notNull(),
    modelId: text("model_id"),
    source: text("source").notNull(),
    reportedCostUsd: doublePrecision("reported_cost_usd"),
    estimatedCostUsd: doublePrecision("estimated_cost_usd"),
    remoteCredits: doublePrecision("remote_credits"),
    listValueUsd: doublePrecision("list_value_usd"),
    entry: jsonb("entry").$type<UsageMeterEntry>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("agent_usage_ledger_run_charge_unique").on(
      table.runId,
      table.chargeKey,
    ),
    index("agent_usage_ledger_source_created_at_idx").on(
      table.source,
      table.createdAt,
    ),
    index("agent_usage_ledger_actor_source_created_at_idx").on(
      table.actorId,
      table.source,
      table.createdAt,
    ),
  ],
);

export const selectAgentUsageLedgerSchema =
  createSelectSchema(agentUsageLedger);
export const insertAgentUsageLedgerSchema =
  createInsertSchema(agentUsageLedger);
export type SelectAgentUsageLedger = z.infer<
  typeof selectAgentUsageLedgerSchema
>;
export type InsertAgentUsageLedger = z.infer<
  typeof insertAgentUsageLedgerSchema
>;
