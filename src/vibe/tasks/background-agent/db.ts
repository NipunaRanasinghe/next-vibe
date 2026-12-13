import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { ChatModelId } from "next-vibe/agent/ai-stream/models";
import { chatThreads } from "next-vibe/agent/chat/db";
import { users } from "next-vibe/identity/user/db";

import { cronTasks } from "../cron/db";
import { CronTaskStatus } from "../enum";
import { BACKGROUND_AGENT_JOB } from "./constants";

export const backgroundAgentMains = pgTable(
  "background_agent_mains",
  {
    instanceId: text("instance_id").notNull(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => chatThreads.id, { onDelete: "cascade" }),
    model: text("model").$type<ChatModelId>().notNull(),
    skill: text("skill").notNull(),
    instructions: text("instructions"),
  },
  (table) => [
    primaryKey({ columns: [table.instanceId, table.ownerId] }),
    uniqueIndex("background_agent_mains_scope_thread_idx").on(
      table.instanceId,
      table.ownerId,
      table.threadId,
    ),
  ],
);

export const backgroundAgentJobs = pgTable(
  "background_agent_jobs",
  {
    id: uuid("id").primaryKey(),
    instanceId: text("instance_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    threadId: uuid("thread_id").notNull(),
    kind: text("kind", { enum: [BACKGROUND_AGENT_JOB] }).notNull(),
    status: text("status", {
      enum: [
        CronTaskStatus.PENDING,
        CronTaskStatus.RUNNING,
        CronTaskStatus.COMPLETED,
        CronTaskStatus.FAILED,
      ],
    })
      .notNull()
      .default(CronTaskStatus.PENDING),
    claimId: uuid("claim_id"),
    heartbeatAt: timestamp("heartbeat_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
  },
  (table) => [
    foreignKey({
      columns: [table.instanceId, table.ownerId, table.threadId],
      foreignColumns: [
        backgroundAgentMains.instanceId,
        backgroundAgentMains.ownerId,
        backgroundAgentMains.threadId,
      ],
    }).onDelete("cascade"),
    index("background_agent_jobs_poll_idx").on(
      table.instanceId,
      table.status,
      table.createdAt,
    ),
  ],
);

export const backgroundAgentDeliveries = pgTable(
  "background_agent_deliveries",
  {
    // The occurrence ID also becomes the single transcript message ID.
    id: uuid("id").primaryKey().defaultRandom(),
    instanceId: text("instance_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    threadId: uuid("thread_id").notNull(),
    scheduleId: text("schedule_id").references(() => cronTasks.id, {
      onDelete: "cascade",
    }),
    jobId: uuid("job_id").references(() => backgroundAgentJobs.id, {
      onDelete: "cascade",
    }),
    content: text("content").notNull(),
    attemptId: uuid("attempt_id"),
    lastAttemptedAt: timestamp("last_attempted_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    consumedAt: timestamp("consumed_at"),
  },
  (table) => [
    foreignKey({
      columns: [table.instanceId, table.ownerId, table.threadId],
      foreignColumns: [
        backgroundAgentMains.instanceId,
        backgroundAgentMains.ownerId,
        backgroundAgentMains.threadId,
      ],
    }).onDelete("cascade"),
    uniqueIndex("background_agent_deliveries_pending_schedule_idx")
      .on(table.instanceId, table.ownerId, table.threadId, table.scheduleId)
      .where(
        sql`${table.consumedAt} IS NULL AND ${table.scheduleId} IS NOT NULL`,
      ),
    uniqueIndex("background_agent_deliveries_job_idx").on(table.jobId),
    index("background_agent_deliveries_poll_idx")
      .on(table.instanceId, table.createdAt)
      .where(sql`${table.consumedAt} IS NULL`),
  ],
);
