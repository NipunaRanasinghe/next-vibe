import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, mock } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";

import { PaymentProvider } from "../../enum";
import { cardholderTokenKeys } from "./name-tokens";
import { whopCardFingerprint } from "./whop";

const pg = new PGlite();
const db = drizzle(pg);
void mock.module("next-vibe/database", () => ({ db }));

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE payment_transactions (provider text, metadata jsonb);
    CREATE TABLE payment_webhooks (
      provider_event_id text, event_type text, data jsonb, created_at timestamp DEFAULT now()
    );
  `);
});

afterAll(() => pg.close());

it("counts distinct names across Whop accounts and failed attempts using only an exact card and evidence known at the time", async () => {
  const { loadWhopEvidence } = await import("../provider-evidence");
  const { loadWhopCardholderNameCount } = await import("./global-names");
  const card = {
    brand: "visa",
    issuer_identification_number: "42424200",
    last4: "6842",
    exp_month: 8,
    exp_year: 2030,
  };
  const fingerprint = whopCardFingerprint(card);
  const recent = "2026-12-10T12:00:00.000Z";
  const future = "2026-12-12T12:00:00.000Z";
  const current = "2026-12-11T12:00:00.000Z";
  for (const [id, name, paidAt, expiry] of [
    ["fixture_current", "Áda Sample Name", current, card.exp_year],
    ["fixture_same", "Ada", recent, card.exp_year],
    ["fixture_expiry", "Ignored Other Name", recent, card.exp_year + 1],
    ["fixture_future", "Future Other Name", future, card.exp_year],
  ] as const) {
    await pg.query(
      "INSERT INTO payment_webhooks (provider_event_id, event_type, data) VALUES ($1,'checkout.session.completed',$2)",
      [
        `whop_payment_${id}`,
        {
          data: {
            id,
            user: { id: `profile_${id}` },
            paid_at: paidAt,
            payment_instrument: { card: { ...card, exp_year: expiry } },
            billing_address: { name },
          },
        },
      ],
    );
  }
  await pg.query("INSERT INTO payment_transactions VALUES ($1,$2)", [
    PaymentProvider.WHOP,
    {
      whopAttempt: {
        attemptedAt: recent,
        cardFingerprint: fingerprint,
        cardholderTokens: cardholderTokenKeys("Different Fixture"),
      },
    },
  ]);
  await pg.query(
    "INSERT INTO payment_webhooks (provider_event_id, event_type, data) VALUES ($1,'payment_intent.payment_failed',$2)",
    [
      "whop_fixture_failed",
      {
        data: {
          whopAttempt: {
            attemptedAt: recent,
            cardFingerprint: fingerprint,
            cardholderTokens: cardholderTokenKeys("Third Fixture"),
          },
        },
      },
    ],
  );
  const evidence = (await loadWhopEvidence(["fixture_current"])).get(
    "fixture_current",
  );
  expect(evidence?.cardIdentity).toBe(fingerprint);
  expect(await loadWhopCardholderNameCount(evidence, new Date(current))).toBe(
    3,
  );
  expect(await loadWhopCardholderNameCount(evidence, new Date(future))).toBe(4);
});
