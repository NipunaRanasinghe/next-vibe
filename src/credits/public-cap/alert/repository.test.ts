import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import {
  afterAll,
  beforeAll,
  beforeEach,
  expect,
  it,
  mock,
  spyOn,
} from "bun:test";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { createEndpointLogger } from "next-vibe/logger/server";

import type { PlatformMailInput } from "@/messenger/system-mailbox/platform-send";
import {
  CREDIT_VALUE_USD,
  STANDARD_MARKUP_PERCENTAGE,
} from "@/products/constants";

import { CreditTransactionType } from "../../enum";
import { scopedTranslation as capScopedTranslation } from "../i18n";
import * as environment from "./environment";
import { scopedTranslation } from "./i18n";

const pg = new PGlite();
const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);
const { t: capT } = capScopedTranslation.scopedT(defaultLocale);
const send = mock(async (_mail: PlatformMailInput) => ({
  ok: true,
  detail: "sent",
}));
void mock.module("next-vibe/database", () => ({ db: drizzle(pg) }));
void mock.module("@/messenger/system-mailbox/platform-send", () => ({
  PLATFORM_SENDER: "hi@unbottled.ai",
  sendViaPlatformMailer: send,
}));

let PublicCapAlertRepository: (typeof import("./repository"))["PublicCapAlertRepository"];
let PublicCapRepository: (typeof import("../repository"))["PublicCapRepository"];
let tasks: (typeof import("./task"))["tasks"];
const enabled = spyOn(environment, "isTheaQuotaAlertEnabled");
const now = new Date("2026-12-02T18:25:00.000Z");
const nextDay = new Date("2026-12-03T00:05:00.000Z");

const initialAlertStateSql = readFileSync(
  resolve(process.cwd(), "drizzle/20261202223509_public_cap_alert_state.sql"),
  "utf8",
);
const migrateAlertStateSql = readFileSync(
  resolve(process.cwd(), "drizzle/20261213210524_large_tenebrous.sql"),
  "utf8",
);

beforeAll(async () => {
  ({ PublicCapAlertRepository } = await import("./repository"));
  ({ PublicCapRepository } = await import("../repository"));
  ({ tasks } = await import("./task"));
  await pg.exec(`
  CREATE TABLE public_free_tier_daily_cap (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cap_amount numeric(16, 6) NOT NULL,
    spend_today numeric(16, 6) NOT NULL,
    per_lead_cap numeric(16, 6) NOT NULL DEFAULT 70,
    per_ip_cap numeric(16, 6) NOT NULL DEFAULT 130,
    last_reset_at timestamp NOT NULL,
    created_at timestamp NOT NULL DEFAULT now(),
    updated_at timestamp NOT NULL DEFAULT now()
  );
  ${initialAlertStateSql}
  INSERT INTO public_cap_alert_state (threshold, utc_day) VALUES (80, '2026-12-01');
  ${migrateAlertStateSql.replaceAll("--> statement-breakpoint", "")}
  CREATE TABLE credit_transactions (
    amount numeric, created_at timestamp, metadata jsonb,
    type text DEFAULT '${CreditTransactionType.USAGE}'
  );
  CREATE TABLE public_cap_spenders (
    day text NOT NULL,
    kind text NOT NULL,
    key text NOT NULL,
    spend numeric(16, 6) NOT NULL DEFAULT 0,
    updated_at timestamp NOT NULL DEFAULT now(),
    PRIMARY KEY (day, kind, key)
  );
  CREATE TABLE public_cap_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL,
    lead_id text,
    ip_hash text,
    model text,
    cost numeric(16, 6) NOT NULL DEFAULT 0,
    spend_today numeric(16, 6) NOT NULL DEFAULT 0,
    cap_amount numeric(16, 6) NOT NULL DEFAULT 0,
    hits integer NOT NULL DEFAULT 1,
    created_at timestamp NOT NULL DEFAULT now()
  );
`);
});

beforeEach(async () => {
  enabled.mockReturnValue(true);
  send.mockClear();
  await pg.exec(`
    TRUNCATE public_free_tier_daily_cap, public_cap_alert_state,
      credit_transactions, public_cap_spenders, public_cap_events;
    INSERT INTO public_free_tier_daily_cap (cap_amount, spend_today, last_reset_at)
      VALUES (5000, 0, '2026-12-02 00:01');
  `);
});

afterAll(async () => {
  enabled.mockRestore();
  await pg.close();
});

async function spend(credits: number, resetAt = "2026-12-02 00:01") {
  await pg.query(
    "UPDATE public_free_tier_daily_cap SET spend_today = $1, last_reset_at = $2",
    [credits, resetAt],
  );
}

async function setCap(capAmount: number) {
  await pg.query("UPDATE public_free_tier_daily_cap SET cap_amount = $1", [
    capAmount,
  ]);
}

it("runs every five minutes and skips sends outside Thea", async () => {
  expect(tasks[0]).toMatchObject({
    type: "cron",
    id: "free-tier-quota-alert",
    name: "quotaAlertTitle",
    schedule: "3/5 * * * *",
    enabled: false,
  });
  enabled.mockReturnValue(false);
  await spend(5001);
  expect(await PublicCapAlertRepository.check(logger, t, now)).toMatchObject({
    success: true,
    data: { alertsSent: 0 },
  });
  expect(send).toHaveBeenCalledTimes(0);
});

it("claims exact 80% and 100% once each, including overlapping runners", async () => {
  await spend(3999.999999);
  await PublicCapAlertRepository.check(logger, t, now);
  expect(send).toHaveBeenCalledTimes(0);

  await spend(4000);
  await Promise.all([
    PublicCapAlertRepository.check(logger, t, now),
    PublicCapAlertRepository.check(logger, t, now),
  ]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]?.[0]).toMatchObject({
    to: "hi@unbottled.ai",
    ccEmail: "thea@unbottled.ai",
    subject: "[unbottled] Daily free-tier cap reached 80% (5,000 credits)",
  });

  await spend(4999.999999);
  await PublicCapAlertRepository.check(logger, t, now);
  expect(send).toHaveBeenCalledTimes(1);

  await spend(5000);
  await PublicCapAlertRepository.check(logger, t, now);
  await PublicCapAlertRepository.check(logger, t, now);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]?.[0].subject).toContain("100%");
  expect(send.mock.calls[1]?.[0].subject).toContain("5,000 credits");
  expect(
    (
      await pg.query(
        "SELECT threshold, utc_day::text, cap_amount::float8 AS cap_amount FROM public_cap_alert_state ORDER BY threshold, cap_amount",
      )
    ).rows,
  ).toEqual([
    { threshold: 80, utc_day: "2026-12-02", cap_amount: 5000 },
    { threshold: 100, utc_day: "2026-12-02", cap_amount: 5000 },
  ]);
});

it("mails again on a second 80% and 100% crossing after raising the cap mid-day, and only once per cap", async () => {
  await setCap(6000);
  await spend(4800);
  expect(await PublicCapAlertRepository.check(logger, t, now)).toMatchObject({
    success: true,
    data: { alertsSent: 1 },
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]?.[0].subject).toBe(
    "[unbottled] Daily free-tier cap reached 80% (6,000 credits)",
  );

  // Same cap: further spend and repeated checks produce no extra mail.
  await spend(5200);
  expect(await PublicCapAlertRepository.check(logger, t, now)).toMatchObject({
    success: true,
    data: { alertsSent: 0 },
  });
  expect(send).toHaveBeenCalledTimes(1);

  // Raise cap mid-day 6000 -> 9500: below 80% does not mail.
  await setCap(9500);
  await spend(7599.999999);
  await PublicCapAlertRepository.check(logger, t, now);
  expect(send).toHaveBeenCalledTimes(1);

  // Second 80% crossing at cap 9500 mails again, exactly once.
  await spend(7600);
  await Promise.all([
    PublicCapAlertRepository.check(logger, t, now),
    PublicCapAlertRepository.check(logger, t, now),
  ]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1]?.[0].subject).toBe(
    "[unbottled] Daily free-tier cap reached 80% (9,500 credits)",
  );
  await spend(8500);
  await PublicCapAlertRepository.check(logger, t, now);
  expect(send).toHaveBeenCalledTimes(2);

  // Raise cap again 9500 -> 12000: crossing 80% and 100% each mail once.
  await setCap(12000);
  await spend(9600);
  await PublicCapAlertRepository.check(logger, t, now);
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls[2]?.[0].subject).toBe(
    "[unbottled] Daily free-tier cap reached 80% (12,000 credits)",
  );

  await spend(12000);
  await PublicCapAlertRepository.check(logger, t, now);
  await PublicCapAlertRepository.check(logger, t, now);
  expect(send).toHaveBeenCalledTimes(4);
  expect(send.mock.calls[3]?.[0].subject).toBe(
    "[unbottled] Daily free-tier cap reached 100% (12,000 credits)",
  );
});

it("triggers mail and keeps the warning log on incrementSpend crossings across a mid-day cap raise", async () => {
  const todayReset = new Date().toISOString();
  await setCap(6000);
  await spend(4700, todayReset);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  try {
    // First 80% crossing at cap 6000.
    await PublicCapRepository.incrementSpend(100, logger, {
      leadId: "lead-cross-1",
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe(
      "[PublicCap] threshold-80: shared free-tier pool spend crossed",
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toMatchObject({
      to: "hi@unbottled.ai",
      ccEmail: "thea@unbottled.ai",
      subject: "[unbottled] Daily free-tier cap reached 80% (6,000 credits)",
    });

    // Same cap: more spend and a cron check do not send a second mail.
    await PublicCapRepository.incrementSpend(200, logger, {
      leadId: "lead-cross-1",
    });
    await PublicCapAlertRepository.check(logger, t);
    expect(send).toHaveBeenCalledTimes(1);

    // Raise cap mid-day 6000 -> 9500 and cross 80% (7600).
    const updated = await PublicCapRepository.updateCap(9500, logger, capT);
    expect(updated.success).toBe(true);
    await PublicCapRepository.incrementSpend(2600, logger, {
      leadId: "lead-cross-2",
    });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[1]?.[0]).toBe(
      "[PublicCap] threshold-80: shared free-tier pool spend crossed",
    );
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]?.[0]).toMatchObject({
      to: "hi@unbottled.ai",
      ccEmail: "thea@unbottled.ai",
      subject: "[unbottled] Daily free-tier cap reached 80% (9,500 credits)",
    });

    // Subsequent cron check for cap 9500 does not duplicate.
    await PublicCapAlertRepository.check(logger, t);
    expect(send).toHaveBeenCalledTimes(2);

    const events = await pg.query<{ kind: string; cap_amount: number }>(
      "SELECT kind, cap_amount::float8 AS cap_amount FROM public_cap_events ORDER BY created_at, cap_amount",
    );
    expect(events.rows).toEqual([
      { kind: "threshold-80", cap_amount: 6000 },
      { kind: "threshold-80", cap_amount: 9500 },
    ]);
  } finally {
    warn.mockRestore();
  }
});

it("sends both thresholds after a jump, then rearms only after the cap resets UTC", async () => {
  await spend(5000.01);
  expect(await PublicCapAlertRepository.check(logger, t, now)).toMatchObject({
    success: true,
    data: { alertsSent: 2 },
  });
  await PublicCapAlertRepository.check(logger, t, nextDay);
  expect(send).toHaveBeenCalledTimes(2);

  await spend(5000, "2026-12-03 00:00:01");
  await PublicCapAlertRepository.check(logger, t, nextDay);
  expect(send.mock.calls.map(([mail]) => mail.subject.match(/(80|100)%/)?.[1])).toEqual([
    "80", "100", "80", "100",
  ]);
});

it("keeps the DB claim after an ambiguous SMTP result", async () => {
  await spend(4000);
  send.mockResolvedValueOnce({ ok: false, detail: "fixture disconnect" });
  const log = spyOn(logger, "error").mockImplementation(() => undefined);
  try {
    expect(await PublicCapAlertRepository.check(logger, t, now)).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.EMAIL_ERROR,
    });
    await PublicCapAlertRepository.check(logger, t, now);
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});

it("reports provider prices and ranks cap spenders without including IP or paid activity", async () => {
  await spend(4000);
  await pg.exec(`
    INSERT INTO credit_transactions (amount, created_at, metadata) VALUES
      (-400, '2026-12-02 07:00', '{"publicCapPoolKey":"user:pool-1","publicCapUserId":"user-1","freeCreditsUsed":400,"upstreamCostUsd":2.1,"fallbackCostUsd":0.4}'),
      (-50, '2026-12-02 07:30', '{"publicCapPoolKey":"user:pool-1","publicCapUserId":"user-2","freeCreditsUsed":50}'),
      (-100, '2026-12-02 08:00', '{"publicCapPoolKey":"lead:pool-2","freeCreditsUsed":100}'),
      (-100, '2026-12-02 08:15', '{"freeCreditsUsed":100,"upstreamCostUsd":0.5}'),
      (-900, '2026-12-01 22:00', '{"publicCapPoolKey":"prior-pool","freeCreditsUsed":900}'),
      (-500, '2026-12-02 08:30', '{"freeCreditsUsed":500,"signupCarryover":true,"upstreamCostUsd":100}'),
      (-500, '2026-12-02 09:00', '{"packCreditsUsed":500,"upstreamCostUsd":200}');
    INSERT INTO public_cap_spenders (day, kind, key, spend) VALUES
      ('2026-12-02', 'lead', 'lead-1', 400),
      ('2026-12-02', 'lead', 'lead-2', 100),
      ('2026-12-02', 'ip', 'private-ip-hash', 500);
  `);
  await PublicCapAlertRepository.check(logger, t, now);
  const body = send.mock.calls[0]?.[0].text;
  expect(body).toContain("2026-12-02T18:25:00.000Z");
  expect(body).toContain("4,000 of 5,000 shared daily credits used (80%).");
  expect(body).toContain("Time left until 00:00 UTC reset: 5h 35m (2026-12-03T00:00:00.000Z).");
  expect(body).toContain("credits_public-cap_POST");
  expect(body).toContain("--capAmount=7500");
  const usdPerCredit = CREDIT_VALUE_USD / (1 + STANDARD_MARKUP_PERCENTAGE);
  const formatUsd = (value: number): string =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(value);
  const expectedUsedUsd = formatUsd(3 + 3500 * usdPerCredit);
  const expectedCapUsd = formatUsd(5000 * usdPerCredit);
  expect(body).toContain(`${expectedUsedUsd} used / ${expectedCapUsd} at the cap`);
  expect(body).toContain("Pools with recorded spend (2)");
  expect(body).toContain("user:pool-1: 450 credits");
  expect(body).toContain("Signed-in accounts with recorded spend (2)");
  expect(body).toContain("user-1: 400 credits");
  expect(body).toContain("Leads with recorded spend (2)");
  expect(body).toContain("lead-1: 400 credits");
  expect(body).toContain("Free limit for today reached");
  expect(body).not.toMatch(/prior-pool|private-ip-hash/);
});
