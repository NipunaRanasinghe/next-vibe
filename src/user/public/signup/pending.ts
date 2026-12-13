import "server-only";

import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import { and, desc, eq, gt, isNotNull, lt, or, sql } from "drizzle-orm";
import { chatFolders, chatThreads } from "next-vibe/agent/chat/db";
import { getLanguageAndCountryFromLocale } from "next-vibe/core/i18n/core/language-utils";
import type {
  ErrorResponseType,
  ResponseType,
} from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { db, isPglite } from "next-vibe/database";
import { identityEnv } from "next-vibe/identity/env";
import { leads, userLeadLinks } from "next-vibe/identity/lead/db";
import { LeadSource, LeadStatus } from "next-vibe/identity/lead/enum";
import { ipPoolKey } from "next-vibe/identity/lead/ip-key";
import { UserRole } from "next-vibe/identity/roles/enum";
import { userRoles, users } from "next-vibe/identity/user/db";
import { foreignScriptRejectionOutcome } from "next-vibe/logger/http-refusal";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import {
  httpCallerForLogger,
  markHttpRefusalReported,
  withHttpFailureSource,
} from "next-vibe/logger/security-event";
import type { EndpointLogger } from "next-vibe/logger/types";

import { growthJourneys } from "@/leads/growth/db";

import { SignupBounceReason } from "./bounce-reason";
import { sendSignupChallenge } from "./confirmation-mail";
import {
  type PendingSignup,
  pendingSignups,
  signupEvents,
  signupMailAttempts,
} from "./db";
import type { SignupPatchResponseOutput } from "./definition";
import { normalizedEmailSql } from "./email-guard";
import { normalizeEmailForUniqueness } from "./email-identity";
import { SignupEventType } from "./event-type";
import { recordExpiredSignups, recordSignupEvents } from "./events";
import type { SignupT } from "./i18n";
import { isSignupVerificationDeferred } from "./verification-deferred";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const CONFIRMATION_TTL = 30 * MINUTE;
/** A reminder link stays valid longer: it is read later, from the inbox. */
export const REMINDER_CONFIRMATION_TTL = 24 * HOUR;
const MAX_SENDS = 5;

/** Accounts this lead confirmed since `since` (signup links only). */
async function confirmedSignupsSince(
  tx: Pick<typeof db, "execute">,
  leadId: string,
  since: Date,
): Promise<number> {
  const result = await tx.execute<{ confirmed: number }>(sql`
    SELECT count(*)::integer AS confirmed FROM ${userLeadLinks}
    WHERE ${userLeadLinks.leadId} = ${leadId}
      AND ${userLeadLinks.linkReason} = 'signup'
      AND ${userLeadLinks.createdAt} >= ${since.toISOString()}::timestamp`);
  return result.rows[0]?.confirmed ?? 0;
}
const MAX_GUESSES = 5;
type PendingInput = Omit<
  typeof pendingSignups.$inferInsert,
  "codeHash" | "tokenHash" | "expiresAt" | "sentAt"
>;

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function codeDigest(tokenHash: string, code: string): string {
  return createHmac("sha256", identityEnv.JWT_SECRET_KEY)
    .update(`signup:v1:${tokenHash}:${code}`)
    .digest("hex");
}

export function pendingStatus(
  row: PendingSignup,
  t: SignupT,
  sentAction: "code" | "link" = "code",
): SignupPatchResponseOutput & { message: ReturnType<SignupT> } {
  return {
    address: row.email,
    bounced: row.bounced,
    resendAt: row.sentAt.getTime() + MINUTE,
    message: row.bounced
      ? t(row.bounceReason ?? SignupBounceReason.OTHER, { email: row.email })
      : row.deliveryFailed
        ? t("confirmation.sendFailed", { email: row.email })
        : sentAction === "link"
          ? t("confirmation.linkSent")
          : t("confirmation.sent", { email: row.email }),
  };
}

/** A repeat registration can continue with the same lead's live code. Until
 * the first delivery settles, only coalesce attempts inside the send cooldown. */
export async function resumeSignupChallenge(
  input: PendingInput,
): Promise<PendingSignup | undefined> {
  const now = new Date();
  const [pending] = await db
    .update(pendingSignups)
    .set({
      passwordHash: input.passwordHash,
      privateName: input.privateName,
      publicName: input.publicName,
      subscribeToNewsletter: input.subscribeToNewsletter,
      referralCode: input.referralCode ?? null,
      supportedSkillId: input.supportedSkillId ?? null,
      localFavorites: input.localFavorites ?? null,
      locale: input.locale,
      callbackUrl: input.callbackUrl ?? null,
    })
    .where(
      and(
        eq(pendingSignups.leadId, input.leadId),
        eq(pendingSignups.email, input.email),
        gt(pendingSignups.expiresAt, now),
        lt(pendingSignups.attempts, MAX_GUESSES),
        eq(pendingSignups.bounced, false),
        eq(pendingSignups.deliveryFailed, false),
        or(
          gt(pendingSignups.sentAt, new Date(now.getTime() - MINUTE)),
          isNotNull(pendingSignups.messageId),
        ),
      ),
    )
    .returning();
  return pending;
}

type SignupChallengeResponse =
  | ResponseType<PendingSignup>
  | (ErrorResponseType & { reminderRetryAt: Date });

/** A rotation uses the observed hash as a version. A stale resend or correction
 * cannot resurrect a consumed row or replace a newer address. */
export async function issueSignupChallenge(
  input: PendingInput,
  previous: PendingSignup | null,
  ip: string | null,
  logger: EndpointLogger,
  t: SignupT,
  deliver = sendSignupChallenge,
  ttlMs = CONFIRMATION_TTL,
  retryReminderBefore?: Date,
  deferDelivery = false,
): Promise<SignupChallengeResponse> {
  const addressKey = `email:${normalizeEmailForUniqueness(input.email)}`;
  const network = ipPoolKey(ip);
  const keys = [
    `lead:${input.leadId}`,
    addressKey,
    ...(network ? [`ip:${network}`] : []),
  ].toSorted();
  const token = randomBytes(32).toString("base64url");
  let code = randomInt(1_000_000).toString().padStart(6, "0");
  if (previous && codeDigest(previous.tokenHash, code) === previous.codeHash) {
    code = ((Number(code) + randomInt(1, 1_000_000)) % 1_000_000)
      .toString()
      .padStart(6, "0");
  }
  const tokenHash = digest(token);
  const issue = async (
    tx: Pick<typeof db, "delete" | "$with" | "with" | "update" | "execute">,
  ): Promise<SignupChallengeResponse> => {
    for (const key of isPglite ? [] : keys) {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`signup:${key}`}, 0))`,
      );
    }
    const now = new Date();
    const cutoff = new Date(now.getTime() - HOUR);
    await tx
      .delete(signupMailAttempts)
      .where(lt(signupMailAttempts.sentAt, cutoff));
    await tx
      .delete(pendingSignups)
      .where(
        lt(pendingSignups.expiresAt, new Date(now.getTime() - 7 * 24 * HOUR)),
      );
    // Reserve all three budgets together. On the shared PGlite session this
    // single statement also serializes simultaneous requests for the last send.
    const scopes = sql.join(
      keys.map((key) => sql`${key}::text`),
      sql`, `,
    );
    // The fifth newest send sets the hourly boundary even when a scope
    // already has more than five sends.
    const reservation = await tx.execute<{
      reserved: boolean;
      limits: string[];
      retry_after_ms: number | null;
    }>(sql`
      WITH scopes(scope) AS (SELECT unnest(ARRAY[${scopes}])),
      attempts_by_scope AS (
        SELECT scope, max(sent_at) AS latest_send,
          (array_agg(sent_at ORDER BY sent_at DESC))[${MAX_SENDS}] AS hourly_threshold_send
        FROM ${signupMailAttempts} JOIN scopes USING (scope)
        WHERE sent_at >= ${cutoff.toISOString()}::timestamp
        GROUP BY scope
      ), limited AS (
        SELECT CASE
          WHEN hourly_threshold_send IS NOT NULL THEN split_part(scope, ':', 1) || '-hourly'
          ELSE 'email-cooldown'
        END AS reason,
        greatest(
          hourly_threshold_send + ${HOUR} * interval '1 millisecond',
          CASE WHEN scope = ${addressKey} THEN latest_send + ${MINUTE} * interval '1 millisecond' END
        ) AS retry_at
        FROM attempts_by_scope
        WHERE hourly_threshold_send IS NOT NULL
          OR (scope = ${addressKey} AND latest_send >= ${new Date(now.getTime() - MINUTE).toISOString()}::timestamp)
      ), reserved AS (
        INSERT INTO ${signupMailAttempts} (scope, sent_at)
        SELECT scope, ${now.toISOString()}::timestamp FROM scopes
        WHERE NOT EXISTS (SELECT 1 FROM limited) RETURNING id
      )
      SELECT EXISTS(SELECT 1 FROM reserved) AS reserved,
        ARRAY(SELECT reason FROM limited ORDER BY reason) AS limits,
        (SELECT ceil(extract(epoch FROM max(retry_at) - ${now.toISOString()}::timestamp) * 1000)::integer FROM limited)
          AS retry_after_ms`);
    const decision = reservation.rows[0];
    if (!decision?.reserved) {
      const rateLimitEvidence = {
        limits: decision?.limits ?? [],
        retryAfterMs: decision?.retry_after_ms ?? null,
        replacingChallenge: previous !== null,
      };
      const rejected = fail({
        message: t("confirmation.cooldown"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
      if (
        retryReminderBefore &&
        rateLimitEvidence.retryAfterMs !== null &&
        rateLimitEvidence.retryAfterMs >= 0
      ) {
        // The reservation queries include attempts exactly at the boundary.
        const reminderRetryAt = new Date(
          now.getTime() + rateLimitEvidence.retryAfterMs + 1,
        );
        if (reminderRetryAt < retryReminderBefore) {
          return { ...rejected, reminderRetryAt };
        }
      }
      // A person in the browser asked for another code less than a minute
      // after the last one, which the mail server accepted: the per-address
      // cooldown answers "wait before asking for another code" and the code
      // already sent stays valid (prod 2026-12-08 i_KEJX + 5LWqJ6: mail
      // accepted 09:42:04, resend 56 s later). That is the designed answer,
      // not a fault. Hourly budgets, scripts and undelivered mail stay
      // warnings: those can mean abuse or blocked mail.
      const browserResendInCooldown =
        rateLimitEvidence.limits.length === 1 &&
        rateLimitEvidence.limits[0] === "email-cooldown" &&
        previous !== null &&
        previous.messageId !== null &&
        !previous.bounced &&
        !previous.deliveryFailed &&
        httpCallerForLogger(logger)?.requestContext?.fetchSite ===
          "same-origin";
      // An hourly budget refusing a browser whose lead already confirmed an
      // account within that hour stopped the next account of a repeat signup
      // run, which is what the budget is for: the person holds working
      // accounts (prod 2026-12-08 BVR6c7 + k__nGB: one network confirmed
      // three accounts in 54 min, two from this browser's lead, and the next
      // address was refused by ip-hourly).
      // Counted, not warned. An hourly refusal without a confirmed account
      // (shared network, blocked mail, scripts) stays a warning.
      const hourlyLimits = rateLimitEvidence.limits.filter(
        (limit) => limit !== "email-cooldown",
      );
      const repeatSignupLimited =
        !browserResendInCooldown &&
        hourlyLimits.length > 0 &&
        httpCallerForLogger(logger)?.requestContext?.fetchSite ===
          "same-origin" &&
        (await confirmedSignupsSince(tx, input.leadId, cutoff)) > 0;
      // A script (curl, python-requests, ... or a client posing as Chrome
      // without any fetch metadata) refused by a send budget got the
      // designed answer: no mail left, no account was created, and no person
      // waits on a page for the code (prod 2026-12-09 03:55 aZPkt5 + BVR6c7
      // + k__nGB: one address scripted five throwaway signups in 13 s, then
      // 22 more POSTs were refused by ip-hourly and lead-hourly). Counted
      // with the caller, like a scripted login refusal. Browsers keep the
      // warning: there a refusal can mean a shared network or blocked mail.
      const caller = repeatSignupLimited
        ? undefined
        : httpCallerForLogger(logger);
      const scriptedOutcome = browserResendInCooldown
        ? null
        : foreignScriptRejectionOutcome(caller);
      if (repeatSignupLimited) {
        logger.info(OperationalOutcome.SIGNUP_REPEAT_ACCOUNT_RATE_LIMITED, {
          ...rateLimitEvidence,
          ...(previous ? { pendingId: previous.id } : {}),
        });
      } else if (scriptedOutcome !== null && caller !== undefined) {
        logger.info(scriptedOutcome, {
          endpoint: "user/public/signup",
          reason: "signup-challenge-cooldown",
          ...rateLimitEvidence,
          ...(previous ? { pendingId: previous.id } : {}),
          httpCaller: caller,
        });
      } else if (
        !browserResendInCooldown &&
        hourlyLimits.length > 0 &&
        httpCallerForLogger(logger)?.requestContext?.fetchSite ===
          "same-origin" &&
        previous?.bounced !== true &&
        previous?.deliveryFailed !== true
      ) {
        // A browser refused by an hourly send budget (address, lead or
        // network) with no failed delivery behind it: the form shows
        // "wait before asking for another code" with the retry time; that
        // is the budget's designed answer. Bounced or undelivered mail
        // stays a warning below because that person never gets a code.
        logger.info(OperationalOutcome.SIGNUP_SEND_RATE_LIMITED, {
          ...rateLimitEvidence,
          ...(previous ? { pendingId: previous.id } : {}),
        });
      } else {
        const evidence = {
          ...rateLimitEvidence,
          ...(previous ? { pendingId: previous.id } : {}),
        };
        if (browserResendInCooldown) {
          logger.info("Signup confirmation send rate limited", evidence);
        } else {
          logger.warn("Signup confirmation send rate limited", evidence);
        }
      }
      const refusal = withHttpFailureSource(
        logger,
        rejected,
        "handler-result",
        "signup-challenge-cooldown",
        rateLimitEvidence,
      );
      // Every branch above logged this refusal with its limits; without the
      // mark the HTTP layer logged the same request again as "API Error:
      // request refused [validation_error / 400]" (prod BVR6c7E_ + k__nGBtE
      // 2026-12-11 06:33: one requestId, two rows).
      markHttpRefusalReported(refusal);
      return refusal;
    }
    const fields = {
      email: input.email,
      codeHash: codeDigest(tokenHash, code),
      tokenHash,
      attempts: 0,
      expiresAt: new Date(now.getTime() + ttlMs),
      sentAt: now,
      bounced: false,
      bounceReason: null,
      deliveryFailed: false,
      messageId: null,
    };
    const [pending] = previous
      ? await tx
          .update(pendingSignups)
          .set(fields)
          .where(
            and(
              eq(pendingSignups.id, previous.id),
              eq(pendingSignups.tokenHash, previous.tokenHash),
            ),
          )
          .returning()
      : await tx
          .with(
            tx
              .$with("discarded_signup")
              .as(
                tx
                  .delete(pendingSignups)
                  .where(eq(pendingSignups.leadId, input.leadId))
                  .returning({ id: pendingSignups.id }),
              ),
          )
          .insert(pendingSignups)
          .values({ ...input, ...fields })
          .returning();
    if (!pending) {
      return fail({
        message: t("confirmation.invalid"),
        errorType: ErrorResponseTypes.INVALID_TOKEN_ERROR,
      });
    }
    return success(pending);
  };
  // A new challenge deletes the lead's previous row: date its expiry first.
  await recordExpiredSignups(logger);
  const issued = isPglite ? await issue(db) : await db.transaction(issue);
  if (!issued.success) {
    return issued;
  }
  const row = issued.data;
  if (deferDelivery) {
    await recordSignupEvents(
      [
        {
          leadId: row.leadId,
          pendingId: row.id,
          type: SignupEventType.STARTED,
          occurredAt: row.sentAt,
        },
      ],
      logger,
    );
    return issued;
  }
  const messageId = await deliver(row, { code, token }, row.locale, logger);
  const deliveryFailed = !messageId;
  await recordSignupEvents(
    [
      ...(previous
        ? []
        : [
            {
              leadId: row.leadId,
              pendingId: row.id,
              type: SignupEventType.STARTED,
              occurredAt: row.sentAt,
            },
          ]),
      {
        leadId: row.leadId,
        pendingId: row.id,
        type: deliveryFailed
          ? SignupEventType.SEND_FAILED
          : SignupEventType.EMAIL_SENT,
      },
    ],
    logger,
  );
  await db
    .update(pendingSignups)
    .set({ messageId, deliveryFailed })
    .where(
      and(
        eq(pendingSignups.id, row.id),
        eq(pendingSignups.tokenHash, tokenHash),
      ),
    );
  return success({ ...row, deliveryFailed, messageId });
}

/** Consume the challenge and create the account, role and owned lead together.
 * Invalid guesses commit their attempt count. */
/**
 * Why a confirmation proof was refused. Server-side diagnostics only: the
 * person always gets the same "invalid or expired" answer.
 * - missing: no pending signup matches the link / id (consumed, never
 *   existed, or claimed by a racing request)
 * - expired: the pending signup exists but its code / link timed out
 * - exhausted: too many wrong codes
 * - mismatch: wrong code (counts as a guess)
 */
export const SignupChallengeRejectReason = {
  MISSING: "missing",
  EXPIRED: "expired",
  EXHAUSTED: "exhausted",
  MISMATCH: "mismatch",
} as const;

export type SignupChallengeRejectReasonValue =
  (typeof SignupChallengeRejectReason)[keyof typeof SignupChallengeRejectReason];

/**
 * What this browser's lead has when an email link matches no pending signup:
 * - confirmed: the lead already finished a signup (link clicked after the
 *   code was entered, or in a second tab)
 * - link-confirmed: this exact link's signup was confirmed, possibly from
 *   another browser or device (the mail app's browser, then the phone's
 *   default browser: prod 2026-12-06, link replayed 23 s after the confirm)
 * - newer-pending: a resend replaced the link with a newer one
 * - none: nothing to recover; the person starts again
 */
export const SignupLinkState = {
  CONFIRMED: "confirmed",
  LINK_CONFIRMED: "link-confirmed",
  NEWER_PENDING: "newer-pending",
  NONE: "none",
  LOOKUP_FAILED: "lookup-failed",
} as const;

export type SignupLinkStateValue =
  (typeof SignupLinkState)[keyof typeof SignupLinkState];

interface SignupLinkEvidence {
  state: SignupLinkStateValue;
  latestEvent?: Pick<typeof signupEvents.$inferSelect, "type" | "occurredAt">;
}

/**
 * Dedupe key of a confirmation. Keyed by the challenge's token hash so a
 * replayed email link from any browser can tell "already confirmed" apart
 * from an unknown or expired link after the pending row is consumed.
 */
export function confirmedDedupeKey(tokenHash: string): string {
  return `confirmed-link:${tokenHash}`;
}

async function readSignupLinkEvidence(
  tx: Pick<typeof db, "select">,
  leadId: string,
  tokenHash: string,
): Promise<SignupLinkEvidence> {
  try {
    const [linkConfirmed] = await tx
      .select({ id: signupEvents.id })
      .from(signupEvents)
      .where(eq(signupEvents.dedupeKey, confirmedDedupeKey(tokenHash)))
      .limit(1);
    if (linkConfirmed) {
      return { state: SignupLinkState.LINK_CONFIRMED };
    }
    const [confirmed] = await tx
      .select({ id: signupEvents.id })
      .from(signupEvents)
      .where(
        and(
          eq(signupEvents.leadId, leadId),
          eq(signupEvents.type, SignupEventType.CONFIRMED),
        ),
      )
      .limit(1);
    if (confirmed) {
      return { state: SignupLinkState.CONFIRMED };
    }
    const [pending] = await tx
      .select({ id: pendingSignups.id })
      .from(pendingSignups)
      .where(
        and(
          eq(pendingSignups.leadId, leadId),
          gt(pendingSignups.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (pending) {
      return { state: SignupLinkState.NEWER_PENDING };
    }
    const [latestEvent] = await tx
      .select({ type: signupEvents.type, occurredAt: signupEvents.occurredAt })
      .from(signupEvents)
      .where(eq(signupEvents.leadId, leadId))
      .orderBy(desc(signupEvents.occurredAt))
      .limit(1);
    return { state: SignupLinkState.NONE, latestEvent };
  } catch {
    return { state: SignupLinkState.LOOKUP_FAILED };
  }
}

export async function consumeSignupChallenge(
  proof: {
    token?: string;
    pendingId?: string;
    code?: string;
  },
  leadId: string,
  t: SignupT,
  logger: EndpointLogger,
  options?: { signupForm?: boolean; deferredTokenHash?: string },
): Promise<
  ResponseType<{
    pending: PendingSignup;
    userId: string;
    /** The browser's lead; differs from pending.leadId when the account got a separate lead */
    visitorLeadId: string;
  }>
> {
  const invalid = (
    reason: SignupChallengeRejectReasonValue,
    row?: Pick<
      PendingSignup,
      "attempts" | "sentAt" | "expiresAt" | "deliveryFailed"
    >,
    linkEvidence?: SignupLinkEvidence,
    recordedAttempt?: number | null,
  ): ErrorResponseType => {
    // No email, code or token: only what tells the cases apart. For a wrong
    // code: its shape (a pasted space or a 5-digit typo vs a stale code from
    // an earlier email), the attempt number and how old the current code is
    // (prod 2026-11-25: 6 rejected confirms in a row, cause unknowable).
    const entered = proof.code?.trim();
    const rejectedAt = Date.now();
    const linkState = linkEvidence?.state ?? null;
    const latestEvent = linkEvidence?.latestEvent;
    const attemptNumber =
      recordedAttempt !== undefined
        ? recordedAttempt
        : row
          ? row.attempts + 1
          : null;
    const challengeEvidence = {
      challengeType: proof.token ? "link" : "code",
      hasPendingId: Boolean(proof.pendingId),
      hasMatchingPendingRow: row !== undefined,
      signupForm: options?.signupForm === true,
      submittedProof:
        proof.token && entered
          ? "link-and-code"
          : proof.token
            ? "link"
            : entered
              ? "code"
              : "none",
      enteredCodeLength: proof.code?.length ?? null,
      enteredCodeShape:
        entered === undefined
          ? null
          : /^\d{6}$/.test(entered)
            ? entered === proof.code
              ? "six-digits"
              : "six-digits-padded"
            : /^\d+$/.test(entered)
              ? "wrong-digit-count"
              : "non-digit",
      attemptNumber,
      ...(recordedAttempt !== undefined && {
        attemptRecorded: recordedAttempt !== null,
      }),
      codeAgeMs:
        row?.sentAt instanceof Date ? rejectedAt - row.sentAt.getTime() : null,
      expiredForMs:
        row && reason === SignupChallengeRejectReason.EXPIRED
          ? Math.max(0, rejectedAt - row.expiresAt.getTime())
          : null,
      codeDeliveryFailed: row?.deliveryFailed ?? null,
      linkState,
      ...(linkState === SignupLinkState.NONE && {
        latestSignupEvent: latestEvent?.type ?? null,
        latestSignupEventAgeMs: latestEvent
          ? Math.max(0, rejectedAt - latestEvent.occurredAt.getTime())
          : null,
      }),
    };
    // Say what to do next. A resend replaces every earlier code and link,
    // and prod 2026-11-27 showed people typing the first email's code right
    // after a resend, or clicking a link after confirming in another tab.
    if (
      linkState === SignupLinkState.CONFIRMED ||
      linkState === SignupLinkState.LINK_CONFIRMED
    ) {
      // The account exists and the confirm page answers a 409 with the
      // localized "already confirmed" line plus a log-in link: a handled
      // outcome, not a failure.
      logger.info(OperationalOutcome.SIGNUP_LINK_ALREADY_CONFIRMED, {
        reason,
        ...challengeEvidence,
      });
      const confirmed = withHttpFailureSource(
        logger,
        fail({
          message: t("confirmation.alreadyConfirmed"),
          errorType: ErrorResponseTypes.CONFLICT,
        }),
        "handler-result",
        "signup-challenge-already-confirmed",
        challengeEvidence,
      );
      markHttpRefusalReported(confirmed);
      return confirmed;
    }
    const guessesLeft =
      attemptNumber === null ? 0 : MAX_GUESSES - attemptNumber;
    const codeChallengeUnavailable =
      options?.signupForm === true &&
      Boolean(entered) &&
      !proof.token &&
      reason === SignupChallengeRejectReason.MISSING;
    const isHandledCodeMismatch =
      options?.signupForm === true &&
      Boolean(proof.code) &&
      !proof.token &&
      reason === SignupChallengeRejectReason.MISMATCH &&
      guessesLeft > 0 &&
      row?.deliveryFailed !== true;
    // A link from the email (no code typed) that expired, or whose challenge
    // a resend replaced or cleanup removed, gets "invalid or expired, request
    // a new code" (or the stale-link line); already confirmed links are
    // answered above. Prod a3W5XjefFWLZq6Xj: a link opened 29 h after it was
    // sent; cS4ltMmwr5VFUGZM: a link matching no challenge from a browser
    // with no signup of its own. Counted; a failed lookup, typed codes and
    // exhausted guesses stay warnings.
    const linkOutcome =
      proof.token && !entered && linkState !== SignupLinkState.LOOKUP_FAILED
        ? reason === SignupChallengeRejectReason.EXPIRED
          ? OperationalOutcome.SIGNUP_LINK_EXPIRED
          : linkState === SignupLinkState.NEWER_PENDING ||
              (reason === SignupChallengeRejectReason.MISSING &&
                linkState === SignupLinkState.NONE)
            ? OperationalOutcome.SIGNUP_LINK_STALE
            : null
        : null;
    if (linkOutcome !== null) {
      logger.info(linkOutcome, { reason, ...challengeEvidence });
    } else if (!isHandledCodeMismatch) {
      logger.warn("Signup confirmation challenge rejected", {
        reason,
        ...challengeEvidence,
      });
    }
    const refusal = withHttpFailureSource(
      logger,
      fail({
        message: codeChallengeUnavailable
          ? t("confirmation.expired")
          : linkState === SignupLinkState.NEWER_PENDING
            ? t("confirmation.staleLink")
            : reason === SignupChallengeRejectReason.MISMATCH && guessesLeft > 0
              ? t("confirmation.wrongCode")
              : t("confirmation.invalid"),
        errorType: codeChallengeUnavailable
          ? ErrorResponseTypes.NOT_FOUND
          : ErrorResponseTypes.INVALID_TOKEN_ERROR,
      }),
      "handler-result",
      linkState === SignupLinkState.NEWER_PENDING
        ? "signup-challenge-stale-link"
        : `signup-challenge-${reason}`,
      challengeEvidence,
    );
    if (!isHandledCodeMismatch) {
      // The warning or counted outcome above is the record; without the mark the HTTP layer
      // logged the same request again as "API Error: request refused
      // [invalid_token_error / 401]" (prod gpHKGrjL + tLQ-szkw, a3W5Xjef +
      // 8I2gtMRe, cS4ltMmw + ZkEfkI59: one requestId, two rows).
      markHttpRefusalReported(refusal);
    }
    return refusal;
  };
  const match = proof.token
    ? eq(pendingSignups.tokenHash, digest(proof.token))
    : proof.pendingId && (proof.code || options?.deferredTokenHash)
      ? and(
          eq(pendingSignups.id, proof.pendingId),
          eq(pendingSignups.leadId, leadId),
          options?.deferredTokenHash
            ? eq(pendingSignups.tokenHash, options.deferredTokenHash)
            : undefined,
        )
      : null;
  if (!match) {
    return invalid(SignupChallengeRejectReason.MISSING);
  }
  const claim = async (
    tx: Pick<typeof db, "select" | "update" | "execute">,
  ): Promise<
    ResponseType<{
      pending: PendingSignup;
      userId: string;
      /** The browser's lead; differs from pending.leadId when the account got a separate lead */
      visitorLeadId: string;
    }>
  > => {
    const [row] = await tx
      .select()
      .from(pendingSignups)
      .where(match)
      .for("update");
    if (!row) {
      if (
        options?.signupForm &&
        proof.pendingId &&
        proof.code &&
        !proof.token
      ) {
        const [confirmed] = await tx
          .select({ id: signupEvents.id })
          .from(signupEvents)
          .where(
            and(
              eq(signupEvents.leadId, leadId),
              eq(signupEvents.pendingId, proof.pendingId),
              eq(signupEvents.type, SignupEventType.CONFIRMED),
            ),
          )
          .limit(1);
        if (confirmed) {
          const response = withHttpFailureSource(
            logger,
            fail({
              message: t("confirmation.alreadyConfirmed"),
              errorType: ErrorResponseTypes.CONFLICT,
            }),
            "handler-result",
            "signup-challenge-already-confirmed",
          );
          logger.info(OperationalOutcome.SIGNUP_CODE_ALREADY_CONFIRMED);
          markHttpRefusalReported(response);
          return response;
        }
      }
      return invalid(
        SignupChallengeRejectReason.MISSING,
        undefined,
        proof.token
          ? await readSignupLinkEvidence(tx, leadId, digest(proof.token))
          : undefined,
      );
    }
    if (row.expiresAt.getTime() <= Date.now()) {
      return invalid(SignupChallengeRejectReason.EXPIRED, row);
    }
    const deferVerification =
      !proof.token &&
      !proof.code &&
      options?.deferredTokenHash === row.tokenHash &&
      isSignupVerificationDeferred(row.email);
    if (!proof.token && !deferVerification) {
      if (!proof.code) {
        return invalid(SignupChallengeRejectReason.MISSING);
      }
      if (row.attempts >= MAX_GUESSES) {
        return invalid(SignupChallengeRejectReason.EXHAUSTED, row);
      }
      if (
        !timingSafeEqual(
          Buffer.from(row.codeHash, "hex"),
          Buffer.from(codeDigest(row.tokenHash, proof.code), "hex"),
        )
      ) {
        const [updated] = await tx
          .update(pendingSignups)
          .set({ attempts: sql`${pendingSignups.attempts} + 1` })
          .where(
            and(
              eq(pendingSignups.id, row.id),
              eq(pendingSignups.tokenHash, row.tokenHash),
              lt(pendingSignups.attempts, MAX_GUESSES),
            ),
          )
          .returning({ attempts: pendingSignups.attempts });
        return invalid(
          SignupChallengeRejectReason.MISMATCH,
          row,
          undefined,
          updated?.attempts ?? null,
        );
      }
    }
    const normalized = normalizeEmailForUniqueness(row.email);
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`signup:account:${normalized}`}, 0))`,
    );
    const [taken] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(normalizedEmailSql(), normalized))
      .limit(1);
    if (taken) {
      return fail({
        message: t("errors.conflict.detail"),
        errorType: ErrorResponseTypes.CONFLICT,
      });
    }
    // The PGlite proxy shares one SQL session between clients. Keep all of
    // these writes in one statement, including the compare-and-delete. A
    // racing click or correction can never create a second account. Reserving
    // converted_user_id also makes competing signups contend on the lead row.
    const userId = randomUUID();
    const { country, language } = getLanguageAndCountryFromLocale(row.locale);
    const claimed = await tx.execute<{ lead_id: string }>(sql`
      WITH consumed AS (
        DELETE FROM ${pendingSignups} WHERE id = ${row.id}
          AND token_hash = ${row.tokenHash} AND expires_at > ${new Date().toISOString()}::timestamp
          AND (${Boolean(proof.token)} OR attempts < ${MAX_GUESSES})
          AND NOT EXISTS (SELECT 1 FROM ${users} WHERE ${normalizedEmailSql()} = ${normalized})
        RETURNING *
      ), account AS (
        INSERT INTO ${users} (id,email,password,private_name,public_name,locale,email_verified,email_verification_deferred_for,marketing_consent)
        SELECT ${userId}::uuid,email,password_hash,private_name,public_name,locale,${!deferVerification},CASE WHEN ${deferVerification} THEN lower(email) END,subscribe_to_newsletter
        FROM consumed RETURNING id
      ), role AS (
        INSERT INTO ${userRoles} (user_id,role) SELECT id,${UserRole.CUSTOMER} FROM account
      ), visitor_lead AS (
        UPDATE ${leads} AS l
        SET converted_user_id = account.id, converted_at = now(), signed_up_at = now(),
          status = ${LeadStatus.SIGNED_UP}, updated_at = now(),
          metadata = l.metadata || jsonb_build_object('signupIp', ${row.signupIp}::text)
        FROM account
        WHERE l.id = ${row.leadId}::uuid AND l.converted_user_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM ${userLeadLinks} AS ll WHERE ll.lead_id = l.id)
          AND NOT EXISTS (SELECT 1 FROM ${growthJourneys} AS g WHERE g.lead_id = l.id AND g.user_id IS NOT NULL)
        RETURNING l.id
      ), separate_lead AS (
        INSERT INTO ${leads} (business_name,country,language,status,source,converted_user_id,converted_at,signed_up_at,ip_address,metadata)
        SELECT '',${country},${language},${LeadStatus.SIGNED_UP},${LeadSource.WEBSITE},id,now(),now(),${row.signupIp},'{"anonymous":true}'::jsonb
        FROM account WHERE NOT EXISTS (SELECT 1 FROM visitor_lead)
        RETURNING id
      ), link AS (
        INSERT INTO ${userLeadLinks} (user_id,lead_id,link_reason)
        SELECT account.id, owned.id, 'signup' FROM account
        CROSS JOIN (SELECT id FROM visitor_lead UNION ALL SELECT id FROM separate_lead) AS owned
        RETURNING lead_id
      ), folders AS (
        UPDATE ${chatFolders} SET user_id = account.id FROM account, visitor_lead
        WHERE lead_id = visitor_lead.id AND user_id IS NULL
      ), threads AS (
        UPDATE ${chatThreads} SET user_id = account.id FROM account, visitor_lead
        WHERE lead_id = visitor_lead.id AND user_id IS NULL
      ), confirmed AS (
        INSERT INTO ${signupEvents} (lead_id,pending_id,type,occurred_at,dedupe_key)
        SELECT ${row.leadId}::uuid,${row.id}::uuid,${SignupEventType.CONFIRMED}::text,${new Date().toISOString()}::timestamp,${confirmedDedupeKey(row.tokenHash)}::text
        FROM account ON CONFLICT (dedupe_key) DO NOTHING
      ) SELECT lead_id FROM link`);
    const [link] = claimed.rows;
    return link
      ? success({
          pending: { ...row, leadId: link.lead_id },
          userId,
          visitorLeadId: row.leadId,
        })
      : invalid(SignupChallengeRejectReason.MISSING);
  };
  return isPglite ? claim(db) : db.transaction(claim);
}
