import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "next-vibe/identity/user/db";

export const cardPaymentBlockReasons = {
  protectiveRefund: "protective_refund",
  identityApproval: "identity_approval",
  refundAppealApproval: "refund_appeal_approval",
};

export const cardPaymentBlockDecisions = pgTable(
  "card_payment_block_decisions",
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
    blocked: boolean("blocked").notNull(),
    reason: text("reason").notNull(),
    sourceId: uuid("source_id").unique(),
    decidedAt: timestamp("decided_at", { withTimezone: true })
      .default(sql`clock_timestamp()`)
      .notNull(),
  },
  (table) => [
    index("card_payment_block_decisions_user_idx").on(
      table.userId,
      table.decidedAt.desc(),
      table.blocked.desc(),
      table.id.desc(),
    ),
    index("card_payment_block_decisions_deleted_user_idx").on(
      table.deletedUserRef,
      table.decidedAt.desc(),
      table.blocked.desc(),
      table.id.desc(),
    ),
    index("card_payment_block_decisions_actor_idx").on(table.actorUserId),
  ],
);
