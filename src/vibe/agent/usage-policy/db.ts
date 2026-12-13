import {
  boolean,
  doublePrecision,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "next-vibe/identity/user/db";

import type { PacingOverride, SourcePacing } from "./pacing";

/** Policies belong to the instance running the model. Storing them here separates local and preview databases. */
export const agentSourcePolicies = pgTable("agent_source_policies", {
  source: text("source").primaryKey(),
  pacing: jsonb("pacing").$type<SourcePacing>().notNull(),
  override: jsonb("override").$type<PacingOverride>(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const agentUserSourceGrants = pgTable(
  "agent_user_source_grants",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    allowed: boolean("allowed").notNull(),
    weeklyValueBudgetUsd: doublePrecision("weekly_value_budget_usd"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.source] })],
);
