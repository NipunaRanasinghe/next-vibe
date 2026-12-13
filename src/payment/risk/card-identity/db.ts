import {
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { paymentTransactions } from "../../db";

export const paymentCardIdentities = pgTable(
  "payment_card_identities",
  {
    paymentId: uuid("payment_transaction_id")
      .notNull()
      .references(() => paymentTransactions.id, { onDelete: "cascade" }),
    identityKey: text("identity_key").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.paymentId, table.identityKey] }),
    index("payment_card_identities_key_idx").on(table.identityKey),
  ],
);
