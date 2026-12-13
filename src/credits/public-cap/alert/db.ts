import { date, integer, pgTable, primaryKey } from "drizzle-orm/pg-core";

import { publicCapNumeric } from "../db";

/** Claimed quota alerts per (threshold, UTC day, cap amount). */
export const publicCapAlertState = pgTable(
  "public_cap_alert_state",
  {
    threshold: integer("threshold").notNull(),
    utcDay: date("utc_day").notNull(),
    capAmount: publicCapNumeric("cap_amount").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.threshold, t.utcDay, t.capAmount] })],
);
