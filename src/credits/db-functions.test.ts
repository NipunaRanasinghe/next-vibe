import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, mock } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

import { CreditPackType, CreditTransactionType } from "./enum";

const pg = new PGlite();
const db = drizzle(pg);

beforeAll(async () => {
  const database = { ...(await import("next-vibe/database/index")) };
  const client = { ...(await import("next-vibe/database/client")) };
  void mock.module("next-vibe/database/index", () => ({
    ...database,
    db,
    isPglite: true,
    supportsAdvancedSql: false,
  }));
  void mock.module("next-vibe/database/client", () => ({ ...client, pool: pg }));

  await pg.exec(`
    CREATE TABLE leads (id uuid PRIMARY KEY, converted_user_id uuid, is_bot boolean DEFAULT false);
    CREATE TABLE lead_lead_links (lead_id_1 uuid, lead_id_2 uuid, link_reason text);
    CREATE TABLE user_lead_links (user_id uuid, lead_id uuid);
    CREATE TABLE credit_wallets (
      id uuid PRIMARY KEY, user_id uuid, lead_id uuid, balance numeric(16, 6),
      free_credits_remaining numeric(16, 6), free_period_start timestamp, free_period_id text
    );
    CREATE TABLE credit_packs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), wallet_id uuid, type text,
      remaining numeric(16, 6), original_amount numeric(16, 6), expires_at timestamp
    );
    CREATE TABLE credit_transactions (wallet_id uuid, free_period_id text, type text, metadata jsonb);
  `);
});

afterAll(async () => {
  await pg.close();
});

it("adds raw fractional wallet and pack numerics and counts legacy free usage", async () => {
  const user = crypto.randomUUID();
  const lead = crypto.randomUUID();
  const otherLead = crypto.randomUUID();
  const paidWallet = crypto.randomUUID();
  const leadWallet = crypto.randomUUID();
  const otherLeadWallet = crypto.randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1), ($2)", [lead, otherLead]);
  await pg.query("INSERT INTO user_lead_links VALUES ($1, $2), ($1, $3)", [
    user,
    lead,
    otherLead,
  ]);
  await pg.query(
    `INSERT INTO credit_wallets (id, user_id, lead_id, free_credits_remaining)
       VALUES ($1, $2, NULL, 0), ($3, NULL, $4, 5.25), ($5, NULL, $6, 6.5)`,
    [paidWallet, user, leadWallet, lead, otherLeadWallet, otherLead],
  );
  await pg.query(
    `INSERT INTO credit_packs (wallet_id, type, remaining, original_amount)
       VALUES ($1, $2, 1.25, 4), ($1, $3, 2.5, 5)`,
    [paidWallet, CreditPackType.PERMANENT, CreditPackType.EARNED],
  );
  const now = new Date();
  const period = `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  await pg.query(
    `INSERT INTO credit_transactions VALUES ($1, $3, $4, $5), ($2, $3, $4, $6)`,
    [
      leadWallet,
      otherLeadWallet,
      period,
      CreditTransactionType.USAGE,
      JSON.stringify({ freeCreditsUsed: "3.25" }),
      JSON.stringify({ freeCreditsUsed: 1.5 }),
    ],
  );

  const { getPoolBalance } = await import("./db-functions");
  const logger = createEndpointLogger(false, defaultLocale);
  const params = { p_user_id: user, p_lead_id: lead };
  const capped = await getPoolBalance.call({ ...params, p_free_cap: 10 }, logger);
  expect(capped).toMatchObject({
    total: 9,
    free: 5.25,
    permanent: 1.25,
    earned: 2.5,
    capacity: 19,
  });
  const uncapped = await getPoolBalance.call({ ...params, p_free_cap: 30 }, logger);
  expect(uncapped).toMatchObject({ total: 15.5, free: 11.75, capacity: 39 });
});
