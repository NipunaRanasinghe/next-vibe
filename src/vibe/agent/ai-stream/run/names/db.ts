import { pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import { users } from "next-vibe/identity/user/db";

import { chatThreads } from "../../../chat/db";

/** A name addresses one local thread for one account. Deleting the thread releases the name. */
export const aiRunNames = pgTable(
  "ai_run_names",
  {
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => chatThreads.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.name] }),
    unique("ai_run_name_thread_unique").on(table.threadId),
  ],
);
