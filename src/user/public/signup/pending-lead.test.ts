import { createHash, randomUUID } from "node:crypto";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, expect, it, mock, spyOn } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  type ResponseType,
} from "next-vibe/core/route/response.schema";
import * as database from "next-vibe/database";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { hasReportedHttpRefusal } from "next-vibe/logger/security-event";
import { createEndpointLogger } from "next-vibe/logger/server";
import type { LoggerMetadata } from "next-vibe/logger/types";
import { Platform } from "next-vibe/platforms/platforms";
import { NextRequest } from "next-vibe/ui/lib/request";

import type { PendingSignup } from "./db";
import type {
  SignupPatchRequestOutput,
  SignupPatchResponseOutput,
} from "./definition";
import { SignupEventType } from "./event-type";
import { scopedTranslation } from "./i18n";

const pg = new PGlite();
const databaseExports = { ...database };
const sendSignupReminder = mock(async () => ({
  messageId: "reminder-fixture",
}));
mock.module("next-vibe/database", () => ({
  ...databaseExports,
  db: drizzle(pg),
  isPglite: true,
}));
mock.module("./env", () => ({
  signupEnv: {
    SIGNUP_EMAIL_VERIFICATION_DEFERRED_DOMAINS: "outlook.com,hotmail.co.uk",
  },
}));
mock.module("./confirmation-mail", () => ({
  sendSignupChallenge: (): null => null,
  sendSignupReminder,
}));

function hashFixtureValue(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

afterAll(async () => {
  await pg.close();
});

it("claims an unowned visitor lead and creates a distinct lead when another signup reuses it", async () => {
  await pg.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY, email text UNIQUE, password text, private_name text,
      public_name text, locale text, email_verified bool,
      email_verification_deferred_for text, marketing_consent bool
    );
    CREATE TABLE leads (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_name text, country text,
      language text, status text, source text, converted_user_id uuid REFERENCES users,
      converted_at timestamp, signed_up_at timestamp, updated_at timestamp,
      ip_address text, metadata jsonb
    );
    CREATE TABLE user_roles (user_id uuid REFERENCES users, role text);
    CREATE TABLE user_lead_links (
      user_id uuid REFERENCES users, lead_id uuid REFERENCES leads, link_reason text,
      created_at timestamp NOT NULL DEFAULT now(),
      UNIQUE (user_id, lead_id)
    );
    CREATE TABLE growth_journeys (lead_id uuid REFERENCES leads, user_id uuid REFERENCES users);
    CREATE TABLE chat_threads (lead_id uuid REFERENCES leads, user_id uuid REFERENCES users);
    CREATE TABLE chat_folders (lead_id uuid REFERENCES leads, user_id uuid REFERENCES users);
    CREATE TABLE signup_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid REFERENCES leads, pending_id uuid, type text, occurred_at timestamp,
      dedupe_key text UNIQUE
    );
    CREATE TABLE signup_mail_attempts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scope text NOT NULL, sent_at timestamp NOT NULL
    );
    CREATE TABLE pending_signups (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid REFERENCES leads, email text,
      password_hash text, private_name text, public_name text, subscribe_to_newsletter bool,
      referral_code text, supported_skill_id uuid, local_favorites jsonb, callback_url text,
      locale text, signup_ip text, code_hash text, token_hash text, attempts int DEFAULT 0,
      expires_at timestamp, sent_at timestamp, message_id text, delivery_failed bool,
      bounced bool, bounce_reason text
    );
  `);
  const { consumeSignupChallenge, pendingStatus } = await import("./pending");
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const shared = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1)", [shared]);
  await pg.query("INSERT INTO chat_threads (lead_id) VALUES ($1)", [shared]);
  const confirm = async (
    email: string,
  ): Promise<{
    pending: PendingSignup;
    userId: string;
    visitorLeadId: string;
  }> => {
    const token = randomUUID();
    await pg.query(
      `
      INSERT INTO pending_signups
        (lead_id, email, password_hash, locale, signup_ip, token_hash, sent_at, expires_at)
      VALUES ($1, $2, 'fixture', $3, '127.0.0.1', $4, now(), now() + interval '1 minute')
    `,
      [shared, email, defaultLocale, hashFixtureValue(token)],
    );
    const claimed = await consumeSignupChallenge(
      { token },
      randomUUID(),
      t,
      createEndpointLogger(false, defaultLocale),
    );
    if (!claimed.success) {
      return expect.unreachable(claimed.message);
    }
    return claimed.data;
  };

  const first = await confirm("first@example.test");
  expect(pendingStatus(first.pending, t, "link").message).toBe(
    t("confirmation.linkSent"),
  );
  expect(pendingStatus(first.pending, t).message).toBe(
    t("confirmation.sent", { email: first.pending.email }),
  );
  expect(
    pendingStatus({ ...first.pending, deliveryFailed: true }, t, "link")
      .message,
  ).toBe(t("confirmation.sendFailed", { email: first.pending.email }));
  expect(first.pending.leadId).toBe(shared);
  await pg.query("INSERT INTO growth_journeys VALUES ($1, $2)", [
    shared,
    first.userId,
  ]);
  await pg.query("INSERT INTO chat_threads (lead_id) VALUES ($1)", [shared]);

  const second = await confirm("second@example.test");
  expect(second.pending.leadId).not.toBe(shared);
  expect(second.visitorLeadId).toBe(shared);
  expect(
    (
      await pg.query(`
    SELECT l.id, l.converted_user_id, l.ip_address, ll.link_reason
    FROM leads l JOIN user_lead_links ll ON ll.lead_id = l.id AND ll.user_id = l.converted_user_id
    ORDER BY l.ip_address NULLS FIRST
  `)
    ).rows,
  ).toEqual([
    {
      id: shared,
      converted_user_id: first.userId,
      ip_address: null,
      link_reason: "signup",
    },
    {
      id: second.pending.leadId,
      converted_user_id: second.userId,
      ip_address: "127.0.0.1",
      link_reason: "signup",
    },
  ]);
  expect(
    (
      await pg.query(
        "SELECT user_id FROM chat_threads ORDER BY user_id NULLS LAST",
      )
    ).rows,
  ).toEqual([{ user_id: first.userId }, { user_id: null }]);
  expect((await pg.query("SELECT user_id FROM growth_journeys")).rows).toEqual([
    { user_id: first.userId },
  ]);
});

it("admits a configured mailbox only on its owning lead and retains the unverified address", async () => {
  const { consumeSignupChallenge } = await import("./pending");
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const logger = createEndpointLogger(false, defaultLocale);
  const leadId = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1)", [leadId]);
  for (const address of [
    "deferred-signup@outlook.com",
    "deferred-signup@outlook.example",
  ]) {
    const pendingId = randomUUID();
    const tokenHash = hashFixtureValue(randomUUID());
    await pg.query(
      `INSERT INTO pending_signups
        (id, lead_id, email, password_hash, locale, token_hash, sent_at, expires_at)
       VALUES ($1, $2, $3, 'fixture', $4, $5, now(), now() + interval '1 minute')`,
      [pendingId, leadId, address, defaultLocale, tokenHash],
    );
    const options = { deferredTokenHash: tokenHash };
    expect(
      (
        await consumeSignupChallenge(
          { pendingId },
          randomUUID(),
          t,
          logger,
          options,
        )
      ).success,
    ).toBe(false);
    expect(
      (await consumeSignupChallenge({ pendingId }, leadId, t, logger)).success,
    ).toBe(false);
    const signup = await consumeSignupChallenge(
      { pendingId },
      leadId,
      t,
      logger,
      options,
    );
    expect(signup.success).toBe(address.endsWith("@outlook.com"));
  }
  expect(
    (
      await pg.query(
        "SELECT email_verified, email_verification_deferred_for FROM users WHERE email = $1",
        ["deferred-signup@outlook.com"],
      )
    ).rows,
  ).toEqual([
    {
      email_verified: false,
      email_verification_deferred_for: "deferred-signup@outlook.com",
    },
  ]);
});

it("answers a confirmed link replayed from another browser with already confirmed", async () => {
  // Runs after the first test: the tables exist.
  const { consumeSignupChallenge } = await import("./pending");
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const signupLead = randomUUID();
  const otherBrowserLead = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1), ($2)", [
    signupLead,
    otherBrowserLead,
  ]);
  const token = randomUUID();
  await pg.query(
    `INSERT INTO pending_signups
      (lead_id, email, password_hash, locale, signup_ip, token_hash, sent_at, expires_at)
     VALUES ($1, 'replayed-link@example.test', 'fixture', $2, '127.0.0.1', $3, now(), now() + interval '1 minute')`,
    [signupLead, defaultLocale, hashFixtureValue(token)],
  );
  const confirmed = await consumeSignupChallenge(
    { token },
    signupLead,
    t,
    createEndpointLogger(false, defaultLocale),
  );
  expect(confirmed.success).toBe(true);

  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn");
  const info = spyOn(logger, "info");
  const replayed = await consumeSignupChallenge(
    { token },
    otherBrowserLead,
    t,
    logger,
  );
  expect(replayed.success).toBe(false);
  if (replayed.success) {
    return;
  }
  expect(replayed.errorType.errorKey).toBe(
    ErrorResponseTypes.CONFLICT.errorKey,
  );
  expect(replayed.message).toBe(t("confirmation.alreadyConfirmed"));
  expect(hasReportedHttpRefusal(replayed)).toBe(true);
  expect(warn).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith(
    OperationalOutcome.SIGNUP_LINK_ALREADY_CONFIRMED,
    expect.objectContaining({ linkState: "link-confirmed" }),
  );

  // An unknown link from the same browser still gets the generic answer.
  const unknown = await consumeSignupChallenge(
    { token: randomUUID() },
    otherBrowserLead,
    t,
    logger,
  );
  expect(unknown.success).toBe(false);
  if (!unknown.success) {
    expect(unknown.message).toBe(t("confirmation.invalid"));
    // The counted outcome is the record; the HTTP layer adds no second row.
    expect(hasReportedHttpRefusal(unknown)).toBe(true);
  }
  expect(warn).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith(
    OperationalOutcome.SIGNUP_LINK_STALE,
    expect.objectContaining({ reason: "missing", linkState: "none" }),
  );
});

it("logs why a confirmation proof was refused, never what was sent", async () => {
  // Runs after the test above: the tables exist.
  const { consumeSignupChallenge, SignupChallengeRejectReason } =
    await import("./pending");
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const logger = createEndpointLogger(false, defaultLocale);
  const warnings: Array<Record<string, string | boolean | number>> = [];
  // Links that expired or match no challenge are counted outcomes, typed
  // codes stay warnings; both carry the same evidence.
  const levels: string[] = [];
  const record = (
    level: string,
    message: string,
    rest: readonly LoggerMetadata[],
  ): void => {
    const [context] = rest;
    if (
      (message === "Signup confirmation challenge rejected" ||
        message === OperationalOutcome.SIGNUP_LINK_STALE ||
        message === OperationalOutcome.SIGNUP_LINK_EXPIRED) &&
      context &&
      typeof context === "object" &&
      !Array.isArray(context) &&
      !(context instanceof Error)
    ) {
      const flat: Record<string, string | boolean | number> = {};
      for (const [key, value] of Object.entries(context)) {
        if (
          typeof value === "string" ||
          typeof value === "boolean" ||
          typeof value === "number"
        ) {
          flat[key] = value;
        }
      }
      warnings.push(flat);
      levels.push(level);
    }
  };
  logger.warn = (message, ...rest): void => record("warn", message, rest);
  logger.info = (message, ...rest): void => record("info", message, rest);
  const leadId = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1)", [leadId]);
  const insert = async (params: {
    token: string;
    expiresIn: string;
    attempts: number;
  }): Promise<string> => {
    const { rows } = await pg.query<{ id: string }>(
      `INSERT INTO pending_signups
        (lead_id, email, password_hash, locale, signup_ip, token_hash, code_hash,
         attempts, sent_at, expires_at, delivery_failed)
       VALUES ($1, 'reason@example.test', 'fixture', $2, '127.0.0.1', $3, $4,
         $5, now() - interval '2 hours', now() + $6::interval, false)
       RETURNING id`,
      [
        leadId,
        defaultLocale,
        hashFixtureValue(params.token),
        hashFixtureValue("not-the-code"),
        params.attempts,
        params.expiresIn,
      ],
    );
    return rows[0]?.id ?? "";
  };
  const refuse = async (proof: {
    token?: string;
    pendingId?: string;
    code?: string;
  }): Promise<string> => {
    const result = await consumeSignupChallenge(proof, leadId, t, logger);
    expect(result.success).toBe(false);
    if (result.success) {
      return "";
    }
    const reason = String(warnings.at(-1)?.reason ?? "");
    // One generic answer, except a wrong code with guesses left: that one
    // points at the newest email (a resend replaces earlier codes).
    expect(result.message).toBe(
      reason === SignupChallengeRejectReason.MISMATCH
        ? t("confirmation.wrongCode")
        : t("confirmation.invalid"),
    );
    return reason;
  };

  expect(await refuse({ token: randomUUID() })).toBe(
    SignupChallengeRejectReason.MISSING,
  );
  expect(warnings.at(-1)).toMatchObject({ linkState: "none" });
  expect(warnings.at(-1)).not.toHaveProperty("latestSignupEvent");
  await pg.query(
    "INSERT INTO signup_events (lead_id, pending_id, type, occurred_at) VALUES ($1, $2, $3, now() - interval '1 minute')",
    [leadId, randomUUID(), SignupEventType.EXPIRED],
  );
  expect(await refuse({ token: randomUUID() })).toBe(
    SignupChallengeRejectReason.MISSING,
  );
  const missingLinkWarning = warnings.at(-1);
  expect(missingLinkWarning).toMatchObject({
    linkState: "none",
    latestSignupEvent: SignupEventType.EXPIRED,
  });
  expect(missingLinkWarning?.latestSignupEventAgeMs).toBeGreaterThanOrEqual(
    60_000,
  );
  const expired = await insert({
    token: randomUUID(),
    expiresIn: "-1 minute",
    attempts: 0,
  });
  expect(await refuse({ pendingId: expired, code: "123456" })).toBe(
    SignupChallengeRejectReason.EXPIRED,
  );
  expect(warnings.at(-1)).toEqual(
    expect.objectContaining({
      challengeType: "code",
      enteredCodeShape: "six-digits",
      attemptNumber: 1,
      codeAgeMs: expect.any(Number),
      codeDeliveryFailed: false,
      expiredForMs: expect.any(Number),
    }),
  );
  expect(warnings.at(-1)?.expiredForMs).toBeGreaterThanOrEqual(60_000);
  const exhausted = await insert({
    token: randomUUID(),
    expiresIn: "10 minutes",
    attempts: 5,
  });
  expect(await refuse({ pendingId: exhausted, code: "123456" })).toBe(
    SignupChallengeRejectReason.EXHAUSTED,
  );
  const guessed = await insert({
    token: randomUUID(),
    expiresIn: "10 minutes",
    attempts: 0,
  });
  expect(await refuse({ pendingId: guessed, code: "123456" })).toBe(
    SignupChallengeRejectReason.MISMATCH,
  );
  expect(
    (
      await pg.query<{ attempts: number }>(
        "SELECT attempts FROM pending_signups WHERE id = $1",
        [guessed],
      )
    ).rows[0]?.attempts,
  ).toBe(1);

  expect(warnings).toHaveLength(5);
  const allowed = new Set([
    "signupForm",
    "challengeType",
    "hasPendingId",
    "hasMatchingPendingRow",
    "reason",
    // Shape of a typed code, never the code itself.
    "enteredCodeShape",
    "submittedProof",
    "enteredCodeLength",
    "attemptNumber",
    "attemptRecorded",
    "codeAgeMs",
    "expiredForMs",
    "codeDeliveryFailed",
    // What the browser's lead has when a link matches nothing.
    "linkState",
    "latestSignupEvent",
    "latestSignupEventAgeMs",
  ]);
  for (const warning of warnings) {
    for (const key of Object.keys(warning)) {
      expect(allowed.has(key)).toBe(true);
    }
    expect(Object.values(warning)).not.toContain("123456");
  }
  expect(warnings.at(-1)?.enteredCodeShape).toBe("six-digits");
  expect(warnings.at(-1)?.attemptRecorded).toBe(true);
  expect(warnings[0]?.linkState).toBe("none");
  expect(warnings[0]?.hasMatchingPendingRow).toBe(false);
  // The two unknown links are counted; expired, exhausted and wrong codes warn.
  expect(levels).toEqual(["info", "info", "warn", "warn", "warn"]);
  expect(warnings.at(-1)?.hasMatchingPendingRow).toBe(true);
});

it("sends a signup form with a missing code challenge back to the start", async () => {
  const { consumeSignupChallenge } = await import("./pending");
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const logger = createEndpointLogger(false, defaultLocale);
  const leadId = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1)", [leadId]);

  for (const proof of [
    { code: "123456" },
    { code: "123456", pendingId: randomUUID() },
  ]) {
    const browser = await consumeSignupChallenge(proof, leadId, t, logger, {
      signupForm: true,
    });
    expect(browser).toMatchObject({
      success: false,
      message: t("confirmation.expired"),
      errorType: ErrorResponseTypes.NOT_FOUND,
    });
    const direct = await consumeSignupChallenge(proof, leadId, t, logger);
    expect(direct).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.INVALID_TOKEN_ERROR,
    });
  }
});

it("distinguishes resend cooldown from hourly budgets without consuming more sends", async () => {
  const { issueSignupChallenge } = await import("./pending");
  const leadId = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1)", [leadId]);
  const input = {
    leadId,
    email: "fixture@example.invalid",
    passwordHash: "fixture",
    privateName: "Fixture",
    publicName: "Fixture",
    subscribeToNewsletter: false,
    locale: defaultLocale,
  };
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation((): void => undefined);
  const deliver = mock(async () => "fixture");
  const issue = (): Promise<ResponseType<PendingSignup>> =>
    issueSignupChallenge(
      input,
      null,
      null,
      logger,
      scopedTranslation.scopedT(defaultLocale).t,
      deliver,
    );
  const first = await issue();
  expect(first.success).toBe(true);
  expect((await issue()).success).toBe(false);
  expect(warn).toHaveBeenLastCalledWith(
    "Signup confirmation send rate limited",
    {
      limits: ["email-cooldown"],
      retryAfterMs: expect.any(Number),
      replacingChallenge: false,
    },
  );
  if (first.success) {
    const reminder = await issueSignupChallenge(
      input,
      first.data,
      null,
      logger,
      scopedTranslation.scopedT(defaultLocale).t,
      deliver,
    );
    expect(reminder.success).toBe(false);
    expect(warn).toHaveBeenLastCalledWith(
      "Signup confirmation send rate limited",
      {
        limits: ["email-cooldown"],
        retryAfterMs: expect.any(Number),
        replacingChallenge: true,
        pendingId: first.data.id,
      },
    );
  }
  await pg.query(
    `INSERT INTO signup_mail_attempts (scope, sent_at)
     SELECT $1, now() - interval '30 minutes' + n * interval '1 minute'
     FROM generate_series(1, 5) AS n`,
    [`lead:${leadId}`],
  );
  expect((await issue()).success).toBe(false);
  expect(warn).toHaveBeenLastCalledWith(
    "Signup confirmation send rate limited",
    {
      limits: ["email-cooldown", "lead-hourly"],
      retryAfterMs: expect.any(Number),
      replacingChallenge: false,
    },
  );
  const hourlyEvidence = warn.mock.calls.at(-1)?.[1];
  expect(
    hourlyEvidence &&
      typeof hourlyEvidence === "object" &&
      "retryAfterMs" in hourlyEvidence
      ? hourlyEvidence.retryAfterMs
      : null,
  ).toBeWithin(1_900_000, 1_930_000);
  expect(deliver).toHaveBeenCalledTimes(1);
  expect(
    (
      await pg.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM signup_mail_attempts",
      )
    ).rows[0]?.count,
  ).toBe(7);
});

it("counts a browser resend inside the cooldown after an accepted mail", async () => {
  // Prod 2026-12-08 i_KEJX + 5LWqJ6: the code mail was accepted, the person
  // asked for another one 56 s later and got "wait before asking for another
  // code". The cooldown is the designed answer, not a fault.
  const { issueSignupChallenge } = await import("./pending");
  const { setHttpSecurityContext } =
    await import("next-vibe/logger/security-event");
  const leadId = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1)", [leadId]);
  const input = {
    leadId,
    email: `cooldown-${leadId}@example.invalid`,
    passwordHash: "fixture",
    privateName: "Fixture",
    publicName: "Fixture",
    subscribeToNewsletter: false,
    locale: defaultLocale,
  };
  const deliver = mock(async () => "fixture");
  const t = scopedTranslation.scopedT(defaultLocale).t;
  const first = await issueSignupChallenge(
    input,
    null,
    null,
    createEndpointLogger(false, defaultLocale),
    t,
    deliver,
  );
  expect(first.success).toBe(true);
  if (!first.success) {
    return;
  }
  const browserLogger = (): ReturnType<typeof createEndpointLogger> => {
    const logger = createEndpointLogger(false, defaultLocale);
    const request = new NextRequest(
      "https://example.test/api/en-US/user/public/login",
      { method: "POST", headers: { "sec-fetch-site": "same-origin" } },
    );
    setHttpSecurityContext(logger, request.headers, undefined, request);
    return logger;
  };

  const accepted = browserLogger();
  const info = spyOn(accepted, "info").mockImplementation(() => undefined);
  const warn = spyOn(accepted, "warn").mockImplementation(() => undefined);
  const cooldown = await issueSignupChallenge(
    input,
    { ...first.data, messageId: "accepted-fixture" },
    null,
    accepted,
    t,
    deliver,
  );
  expect(cooldown.success).toBe(false);
  expect(!cooldown.success && hasReportedHttpRefusal(cooldown)).toBe(true);
  expect(info).toHaveBeenCalledWith(
    "Signup confirmation send rate limited",
    expect.objectContaining({ limits: ["email-cooldown"] }),
  );
  expect(warn).not.toHaveBeenCalled();

  // The last mail never arrived: the refusal stays visible.
  const undelivered = browserLogger();
  const undeliveredWarn = spyOn(undelivered, "warn").mockImplementation(
    () => undefined,
  );
  const failedMail = await issueSignupChallenge(
    input,
    { ...first.data, messageId: null, deliveryFailed: true },
    null,
    undelivered,
    t,
    deliver,
  );
  expect(failedMail.success).toBe(false);
  expect(!failedMail.success && hasReportedHttpRefusal(failedMail)).toBe(true);
  expect(undeliveredWarn).toHaveBeenCalledWith(
    "Signup confirmation send rate limited",
    expect.objectContaining({ limits: ["email-cooldown"] }),
  );
  expect(deliver).toHaveBeenCalledTimes(1);
});

it("counts an hourly refusal of another account after this browser confirmed one", async () => {
  // Prod 2026-12-08 BVR6c7 + k__nGB: one browser lead confirmed accounts at
  // 23:22 and 23:49; its next address was refused by the hourly budget.
  const { issueSignupChallenge } = await import("./pending");
  const { setHttpSecurityContext } =
    await import("next-vibe/logger/security-event");
  const t = scopedTranslation.scopedT(defaultLocale).t;
  const browserLogger = (): ReturnType<typeof createEndpointLogger> => {
    const logger = createEndpointLogger(false, defaultLocale);
    const request = new NextRequest(
      "https://example.test/api/en-US/user/public/signup",
      { method: "POST", headers: { "sec-fetch-site": "same-origin" } },
    );
    setHttpSecurityContext(logger, request.headers, undefined, request);
    return logger;
  };
  const refuse = async (
    confirmedAccount: boolean,
  ): Promise<{
    reported: boolean;
    counted: boolean;
    sendLimited: boolean;
    warned: boolean;
  }> => {
    const leadId = randomUUID();
    await pg.query("INSERT INTO leads (id) VALUES ($1)", [leadId]);
    if (confirmedAccount) {
      const userId = randomUUID();
      await pg.query("INSERT INTO users (id) VALUES ($1)", [userId]);
      await pg.query(
        `INSERT INTO user_lead_links (user_id, lead_id, link_reason, created_at)
         VALUES ($1, $2, 'signup', now() - interval '10 minutes')`,
        [userId, leadId],
      );
    }
    await pg.query(
      `INSERT INTO signup_mail_attempts (scope, sent_at)
       SELECT $1, now() - interval '40 minutes' + n * interval '1 minute'
       FROM generate_series(1, 5) AS n`,
      [`lead:${leadId}`],
    );
    const logger = browserLogger();
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    const refused = await issueSignupChallenge(
      {
        leadId,
        email: `repeat-${leadId}@example.invalid`,
        passwordHash: "fixture",
        privateName: "Fixture",
        publicName: "Fixture",
        subscribeToNewsletter: false,
        locale: defaultLocale,
      },
      null,
      null,
      logger,
      t,
      mock(async () => "fixture"),
    );
    expect(refused.success).toBe(false);
    return {
      reported: !refused.success && hasReportedHttpRefusal(refused),
      counted: info.mock.calls.some(
        ([message]) =>
          message === OperationalOutcome.SIGNUP_REPEAT_ACCOUNT_RATE_LIMITED,
      ),
      sendLimited: info.mock.calls.some(
        ([message]) => message === OperationalOutcome.SIGNUP_SEND_RATE_LIMITED,
      ),
      warned: warn.mock.calls.some(
        ([message]) => message === "Signup confirmation send rate limited",
      ),
    };
  };

  const repeat = await refuse(true);
  expect(repeat).toEqual({
    reported: true,
    counted: true,
    sendLimited: false,
    warned: false,
  });

  // No confirmed account and no failed delivery: the budget's designed
  // answer to a browser, counted as its own outcome (prod df640990).
  const first = await refuse(false);
  expect(first).toEqual({
    reported: true,
    counted: false,
    sendLimited: true,
    warned: false,
  });
});

it("counts a scripted signup refused by the hourly budget and keeps the browser warning", async () => {
  // Prod 2026-12-09 03:55 aZPkt5 + BVR6c7 + k__nGB: an HTTP tool user agent
  // scripted five throwaway signups in 13 s from one address and lead, then
  // its next POSTs were refused by ip-hourly and lead-hourly. No mail left,
  // no account was created: the budget gave the designed answer.
  const { issueSignupChallenge } = await import("./pending");
  const { setHttpSecurityContext } =
    await import("next-vibe/logger/security-event");
  const t = scopedTranslation.scopedT(defaultLocale).t;
  const refuse = async (
    headers: Record<string, string>,
  ): Promise<{ reported: boolean; counted: boolean; warned: boolean }> => {
    const leadId = randomUUID();
    await pg.query("INSERT INTO leads (id) VALUES ($1)", [leadId]);
    await pg.query(
      `INSERT INTO signup_mail_attempts (scope, sent_at)
       SELECT $1, now() - interval '40 minutes' + n * interval '1 minute'
       FROM generate_series(1, 5) AS n`,
      [`lead:${leadId}`],
    );
    const logger = createEndpointLogger(false, defaultLocale);
    const request = new NextRequest(
      "https://example.test/api/en-US/user/public/signup",
      { method: "POST", headers },
    );
    setHttpSecurityContext(logger, request.headers, undefined, request);
    const info = spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
    const deliver = mock(async () => "fixture");
    const refused = await issueSignupChallenge(
      {
        leadId,
        email: `script-${leadId}@example.invalid`,
        passwordHash: "fixture",
        privateName: "Fixture",
        publicName: "Fixture",
        subscribeToNewsletter: false,
        locale: defaultLocale,
      },
      null,
      null,
      logger,
      t,
      deliver,
    );
    expect(refused.success).toBe(false);
    expect(deliver).not.toHaveBeenCalled();
    return {
      reported: !refused.success && hasReportedHttpRefusal(refused),
      counted: info.mock.calls.some(
        ([message]) =>
          message === OperationalOutcome.HTTP_TOOL_REQUEST_REJECTED,
      ),
      warned: warn.mock.calls.some(
        ([message]) => message === "Signup confirmation send rate limited",
      ),
    };
  };

  expect(
    await refuse({ "user-agent": "python-requests/2.32.3", cookie: "a=b" }),
  ).toEqual({ reported: true, counted: true, warned: false });
  // A browser over the budget with no failed delivery behind it gets the
  // budget's answer, counted as SIGNUP_SEND_RATE_LIMITED, not a warning.
  expect(
    await refuse({
      "user-agent":
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
    }),
  ).toEqual({ reported: true, counted: false, warned: false });
});

it("defers a due reminder without charging the budget and sends once when it clears", async () => {
  const { SignupReminderRepository } =
    await import("../../signup-reminder/repository");
  const { scopedTranslation: reminderTranslation } =
    await import("../../signup-reminder/i18n");
  const { issueSignupChallenge } = await import("./pending");
  const leadId = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1)", [leadId]);
  const input = {
    leadId,
    email: "reminder-budget@example.invalid",
    passwordHash: "fixture",
    privateName: "Fixture",
    publicName: "Fixture",
    subscribeToNewsletter: false,
    locale: defaultLocale,
  };
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation((): void => undefined);
  const info = spyOn(logger, "info").mockImplementation((): void => undefined);
  const first = await issueSignupChallenge(
    input,
    null,
    null,
    logger,
    scopedTranslation.scopedT(defaultLocale).t,
    async () => "first-fixture",
  );
  if (!first.success) {
    return expect.unreachable(first.message);
  }
  await pg.query(
    "UPDATE pending_signups SET sent_at = now() - interval '53 minutes' WHERE id = $1",
    [first.data.id],
  );
  const scope = `lead:${leadId}`;
  await pg.query(
    `INSERT INTO signup_mail_attempts (scope, sent_at)
     SELECT $1, now() - interval '8 minutes' + n * interval '1 minute'
     FROM generate_series(1, 4) AS n`,
    [scope],
  );
  const run = () =>
    SignupReminderRepository.sendDueReminders(
      { batchSize: 50, dryRun: false },
      logger,
      reminderTranslation.scopedT(defaultLocale).t,
    );
  sendSignupReminder.mockClear();

  expect(await run()).toMatchObject({
    success: true,
    data: { candidates: 1, skipped: 1, sent: 0, failed: 0 },
  });
  expect(warn).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledWith(
    OperationalOutcome.SIGNUP_REMINDER_DEFERRED,
    {
      pendingId: first.data.id,
      retryAt: expect.any(String),
      retryEligibleUntil: expect.any(String),
    },
  );
  expect(sendSignupReminder).not.toHaveBeenCalled();
  const afterDeferral = await pg.query<{
    mail_attempts: number;
    reminder_claims: number;
  }>(
    `SELECT
       (SELECT count(*)::int FROM signup_mail_attempts WHERE scope = $1) AS mail_attempts,
       (SELECT count(*)::int FROM signup_events WHERE pending_id = $2 AND dedupe_key IS NOT NULL) AS reminder_claims`,
    [scope, first.data.id],
  );
  expect(afterDeferral.rows).toEqual([
    { mail_attempts: 5, reminder_claims: 0 },
  ]);

  await pg.query(
    "UPDATE signup_mail_attempts SET sent_at = now() - interval '61 minutes' WHERE scope IN ($1, $2)",
    [scope, `email:${input.email}`],
  );
  expect(await run()).toMatchObject({
    success: true,
    data: { candidates: 1, skipped: 0, sent: 1, failed: 0 },
  });
  expect(await run()).toMatchObject({
    success: true,
    data: { candidates: 0, sent: 0 },
  });
  expect(sendSignupReminder).toHaveBeenCalledTimes(1);
});

it("reopens a delivered code after the resend cooldown for the same lead and address", async () => {
  const { issueSignupChallenge, resumeSignupChallenge } =
    await import("./pending");
  const leadId = randomUUID();
  const otherLead = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1), ($2)", [
    leadId,
    otherLead,
  ]);
  const input = {
    leadId,
    email: "resumed-signup@example.invalid",
    passwordHash: "fixture",
    privateName: "Before resubmitting",
    publicName: "Fixture",
    subscribeToNewsletter: false,
    locale: defaultLocale,
  };
  const deliver = mock(async () => "delivered-fixture");
  const issued = await issueSignupChallenge(
    input,
    null,
    null,
    createEndpointLogger(false, defaultLocale),
    scopedTranslation.scopedT(defaultLocale).t,
    deliver,
  );
  if (!issued.success) {
    return expect.unreachable("fixture challenge was not issued");
  }
  const sentAt = new Date(Date.now() - 3 * 60_000);
  await pg.query("UPDATE pending_signups SET sent_at = $1 WHERE id = $2", [
    sentAt,
    issued.data.id,
  ]);
  expect(
    await resumeSignupChallenge({ ...input, leadId: otherLead }),
  ).toBeUndefined();
  expect(
    await resumeSignupChallenge({
      ...input,
      email: "different@example.invalid",
    }),
  ).toBeUndefined();
  const resumed = await resumeSignupChallenge({
    ...input,
    privateName: "After resubmitting",
  });
  expect(resumed).toMatchObject({
    id: issued.data.id,
    expiresAt: issued.data.expiresAt,
    codeHash: issued.data.codeHash,
    tokenHash: issued.data.tokenHash,
    privateName: "After resubmitting",
    sentAt,
  });
  for (const [field, value, restore] of [
    ["delivery_failed", true, false],
    ["bounced", true, false],
    ["attempts", 5, 0],
    ["message_id", null, issued.data.messageId],
    ["expires_at", sentAt, issued.data.expiresAt],
  ]) {
    await pg.query(`UPDATE pending_signups SET ${field} = $1 WHERE id = $2`, [
      value,
      issued.data.id,
    ]);
    expect(await resumeSignupChallenge(input)).toBeUndefined();
    await pg.query(`UPDATE pending_signups SET ${field} = $1 WHERE id = $2`, [
      restore,
      issued.data.id,
    ]);
  }
  expect(deliver).toHaveBeenCalledTimes(1);
});

it("reports completed signup status only to the original lead and sends no second confirmation", async () => {
  const { default: endpoints } = await import("./definition");
  const { SignupRepository } = await import("./repository");
  const pendingId = randomUUID();
  const originalLead = randomUUID();
  const otherLead = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1), ($2)", [
    originalLead,
    otherLead,
  ]);
  await pg.query(
    "INSERT INTO signup_events (lead_id, pending_id, type, occurred_at) VALUES ($1, $2, $3, now())",
    [originalLead, pendingId, SignupEventType.CONFIRMED],
  );
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const logger = createEndpointLogger(false, defaultLocale);
  const warn = spyOn(logger, "warn").mockImplementation((): void => undefined);
  const info = spyOn(logger, "info").mockImplementation((): void => undefined);
  const deliver = mock(async () => "fixture");
  const confirm = (
    data: SignupPatchRequestOutput,
    leadId: string = originalLead,
  ): Promise<ResponseType<SignupPatchResponseOutput>> =>
    SignupRepository.confirmation(
      endpoints.PATCH.requestSchema.parse({ pendingId, ...data }),
      { isPublic: true, roles: [UserPermissionRole.PUBLIC], leadId },
      defaultLocale,
      logger,
      Platform.NEXT_API,
      t,
      undefined,
      deliver,
    );
  const [status, resend, legacy, unrelated] = await Promise.all([
    confirm({ includeConfirmedStatus: true }),
    confirm({ includeConfirmedStatus: true, resend: true }),
    confirm({}),
    confirm({ includeConfirmedStatus: true }, otherLead),
  ]);
  expect(
    status.success && endpoints.PATCH.responseSchema.parse(status.data),
  ).toEqual({
    address: "",
    alreadyConfirmed: true,
    message: t("confirmation.alreadyConfirmed"),
  });
  expect(resend).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.CONFLICT,
  });
  expect(legacy).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.CONFLICT,
  });
  expect(unrelated).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.NOT_FOUND,
  });
  expect(info).toHaveBeenCalledWith(
    "Signup status reports confirmation completed elsewhere",
    expect.objectContaining({
      lastPendingEvent: SignupEventType.CONFIRMED,
      lastPendingEventAgeMs: expect.any(Number),
    }),
  );
  expect(warn).toHaveBeenCalledTimes(3);
  expect(warn).toHaveBeenCalledWith(
    "Signup confirmation has no pending signup for this lead",
    expect.objectContaining({
      lastPendingEvent: SignupEventType.CONFIRMED,
      pendingLookup: "missing-pending-row",
      resend: true,
    }),
  );
  expect(deliver).not.toHaveBeenCalled();
});

it("offers sign-in when the signup form submits a code for a consumed challenge", async () => {
  const { consumeSignupChallenge, issueSignupChallenge } =
    await import("./pending");
  const { SignupRepository } = await import("./repository");
  const { t } = scopedTranslation.scopedT(defaultLocale);
  const leadId = randomUUID();
  const otherLeadId = randomUUID();
  await pg.query("INSERT INTO leads (id) VALUES ($1), ($2)", [
    leadId,
    otherLeadId,
  ]);
  const logger = createEndpointLogger(false, defaultLocale);
  let code = "";
  const issued = await issueSignupChallenge(
    {
      leadId,
      email: "replayed-code@example.test",
      passwordHash: "fixture",
      privateName: "Fixture",
      publicName: "Fixture",
      subscribeToNewsletter: false,
      locale: defaultLocale,
    },
    null,
    null,
    logger,
    t,
    async (_pending, challenge) => {
      code = challenge.code;
      return "replayed-code-fixture";
    },
  );
  if (!issued.success) {
    return expect.unreachable(issued.message);
  }
  const proof = { pendingId: issued.data.id, code };
  expect((await consumeSignupChallenge(proof, leadId, t, logger)).success).toBe(
    true,
  );

  const info = spyOn(logger, "info").mockImplementation(() => undefined);
  const warn = spyOn(logger, "warn").mockImplementation(() => undefined);
  const origin = "http://localhost:3100";
  const request = new NextRequest(
    `${origin}/api/${defaultLocale}/user/public/signup`,
    {
      method: "PATCH",
      headers: {
        accept: "application/json",
        referer: `${origin}/${defaultLocale}/user/signup`,
        "sec-fetch-site": "same-origin",
      },
    },
  );
  const replay = (payload: typeof proof, actor: string, browser: boolean) =>
    SignupRepository.confirmation(
      payload,
      { isPublic: true, roles: [UserPermissionRole.PUBLIC], leadId: actor },
      defaultLocale,
      logger,
      Platform.NEXT_API,
      t,
      browser ? request : undefined,
    );
  const confirmed = await replay(proof, leadId, true);
  expect(confirmed).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.CONFLICT,
    message: t("confirmation.alreadyConfirmed"),
  });
  expect(!confirmed.success && hasReportedHttpRefusal(confirmed)).toBe(true);
  expect(info).toHaveBeenCalledWith(
    OperationalOutcome.SIGNUP_CODE_ALREADY_CONFIRMED,
  );
  expect(warn).not.toHaveBeenCalled();

  for (const result of [
    await replay(proof, otherLeadId, true),
    await replay({ ...proof, pendingId: randomUUID() }, leadId, true),
  ]) {
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.NOT_FOUND,
      message: t("confirmation.expired"),
    });
    expect(!result.success && hasReportedHttpRefusal(result)).toBe(true);
  }
  const direct = await replay(proof, leadId, false);
  expect(direct).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.INVALID_TOKEN_ERROR,
    message: t("confirmation.invalid"),
  });
  expect(!direct.success && hasReportedHttpRefusal(direct)).toBe(true);
  expect(info).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledTimes(3);
});

it("skips signup welcome and newsletter welcome mails on deferred delivery domains", async () => {
  const { resolveSignupWelcomeEmail } = await import("./email");
  const { SignupRepository } = await import("./repository");
  const { NewsletterCreditBonus } = await import("@/newsletter/enum");
  const { NewsletterSubscribeRepository } =
    await import("@/newsletter/subscribe/repository");
  const welcomeMailModule = await import("@/newsletter/subscribe/welcome-mail");
  const logger = createEndpointLogger(false, defaultLocale);
  const info = spyOn(logger, "info").mockImplementation(() => undefined);

  const deferredWelcome = await resolveSignupWelcomeEmail(
    {
      address: "deferred-welcome@outlook.com",
      redirectTo: `/${defaultLocale}`,
    },
    defaultLocale,
    logger,
  );
  expect(deferredWelcome).toMatchObject({
    success: true,
    data: { skip: true, reason: "Signup email delivery deferred for domain" },
  });

  const { scopedTranslation: subscribeScopedTranslation } =
    await import("@/newsletter/subscribe/i18n");
  const { t: subscribeT } = subscribeScopedTranslation.scopedT(defaultLocale);
  const account = {
    id: randomUUID(),
    leadId: randomUUID(),
    roles: [UserPermissionRole.CUSTOMER] as [typeof UserPermissionRole.CUSTOMER],
  };
  const subscribeSpy = spyOn(
    NewsletterSubscribeRepository,
    "subscribe",
  ).mockResolvedValue({
    success: true,
    data: {
      success: true,
      message: subscribeT("post.success.title"),
      leadId: account.leadId,
      subscriptionId: "sub-deferred-1",
      userId: account.id,
      creditBonus: NewsletterCreditBonus.PENDING_CONFIRMATION,
      bonusCredits: 0,
    },
  });
  const sendWelcomeSpy = spyOn(
    welcomeMailModule,
    "sendNewsletterWelcomeMail",
  ).mockResolvedValue(true);

  try {
    await SignupRepository.subscribeToNewsletterAtSignup(
      "deferred-welcome@outlook.com",
      account,
      defaultLocale,
      logger,
      true,
    );
    expect(subscribeSpy).toHaveBeenCalledTimes(1);
    expect(sendWelcomeSpy).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      "Signup: newsletter welcome email deferred for domain",
      expect.objectContaining({
        userId: account.id,
        subscriptionId: "sub-deferred-1",
      }),
    );

    await SignupRepository.subscribeToNewsletterAtSignup(
      "regular-user@example.com",
      account,
      defaultLocale,
      logger,
      false,
    );
    expect(subscribeSpy).toHaveBeenCalledTimes(2);
    expect(sendWelcomeSpy).toHaveBeenCalledTimes(1);
  } finally {
    subscribeSpy.mockRestore();
    sendWelcomeSpy.mockRestore();
    info.mockRestore();
  }
});
