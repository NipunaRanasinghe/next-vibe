/**
 * Route stall breaker: fail a chat model over to its next route after the
 * current route's upstream STALLED.
 *
 * Trigger (evidence only, no timer of ours): the tool-call buffer saw the
 * upstream stop mid-response, i.e. an in-band "stream stalled" /
 * "upstream connection closed" error part, a response body that the
 * upstream terminated without any abort on our side, or EOF before the
 * terminal event (bufferToolCallDeltas `onUpstreamStall`). A single
 * busy/overloaded answer and our own aborts (user stop, client disconnect,
 * repetition guard) never count. Exceptions: an OpenUncensored key-check
 * throttle or empty-body front-proxy 503 on every SDK retry of a request, and
 * a busy answer on the busy retry, because that route served nothing for the
 * whole turn, an in-band upstream timeout part after the stream opened, and a
 * router's Terms of Service refusal before any output (see `kind`). NanoGPT
 * can also explicitly report that its tool-call assembly failed before any
 * answer or tool input. The current turn can recover on its existing retry.
 *
 * Effect: turn setup (model-credit-phase) skips the stalled route while the
 * model has another configured route, so the next turn runs on the next
 * cheapest route of the same model (GLM 5.3 Uncensored: OpenUncensored ->
 * NanoGPT). Each turn bills its own route, so ledger rows keep
 * the provider that actually served them. Nothing is aborted here: a
 * running stream still ends only on its own evidence.
 *
 * Re-admission: a stalled route stays skipped for ROUTE_STALL_HOLD_MS after
 * its LAST evidenced stall, then serves again as the first route (a new stall
 * re-opens the hold). Process-local on purpose: each HA node learns from the
 * stalls its own requests saw.
 */

/** How long a route with an evidenced stall is skipped by new turns. */
export const ROUTE_STALL_HOLD_MS = 15 * 60_000;

export interface RouteStallEvidence {
  /** Which stall signal the buffer saw. */
  readonly kind:
    | "interrupted"
    | "body-terminated"
    | "eof-before-finish"
    // OpenUncensored answered every SDK attempt of one request with its
    // "Too many requests with unrecognised API keys" throttle (orchestrator
    // 2026-12-06): the route could not serve the turn at all.
    | "keycheck-throttled"
    // Its front proxy answered every SDK attempt with an empty-body 503
    // (orchestrator 2026-12-06, fcEQJtMenMDBTMTI): no model host was reached.
    | "front-proxy-unavailable"
    // An in-band upstream timeout part ("Request timed out", 504) after the
    // stream opened (orchestrator 2026-12-06): the host stalled mid-turn.
    | "upstream-timeout"
    // The busy retry of a busy attempt answered busy again (prod 2026-12-07
    // 22:34-22:49): the route served nothing for the whole request.
    | "busy-on-retry"
    // The re-send of a malformed-tool-call attempt was malformed as well
    // (prod 2026-12-09 14:12): the host could not serve a usable call.
    | "malformed-on-retry"
    // NanoGPT explicitly failed its tool-call assembly before any answer or
    // tool input. Reasoning may already have reached the client.
    | "malformed-before-output"
    // The upstream explicitly exhausted its own source retries before output.
    | "upstream-empty-after-retries"
    // The router refused the request under its upstream's Terms of Service
    // before any output (OpenRouter 403 for every Anthropic/Google/OpenAI
    // request of our account since 2026-12-08): nothing was served or billed.
    | "provider-terms-refused"
    // A flat-rate plan route (Gab Plus, `quotaFirst`) answered an error
    // status other than a bad request: plan credits used up, its daily
    // request limit, an outage. Its plan cannot serve new turns for now.
    | "plan-route-refused"
    // An unretried explicit overload/rate-limit refusal for one model route
    // (NanoGPT 429 `model_overloaded` with Retry-After >= 60s or
    // `upstream_rate_limited` with no Retry-After): move multi-route models
    // onto their alternative route during the vendor-stated window.
    | "upstream-overloaded";
  readonly providerRequestId?: string | null;
  readonly attemptElapsedMs?: number;
  readonly lastEventAgeMs?: number | null;
  /** Optional vendor-stated hold duration (defaults to ROUTE_STALL_HOLD_MS). */
  readonly holdMs?: number;
}

interface RouteStallRecord {
  readonly stalledAt: number;
  readonly stalls: number;
  readonly holdMs: number;
  readonly evidence: RouteStallEvidence;
}

declare global {
  // eslint-disable-next-line no-var
  var __vibeRouteStalls: Map<string, RouteStallRecord> | undefined;
}

const stalls: Map<string, RouteStallRecord> = (globalThis.__vibeRouteStalls ??=
  new Map<string, RouteStallRecord>());

function routeKey(apiProvider: string, providerModel: string): string {
  return `${apiProvider}\u0000${providerModel}`;
}

/** Record an evidenced upstream stall on one provider route. */
export function recordRouteStall(
  apiProvider: string,
  providerModel: string,
  evidence: RouteStallEvidence,
  now: number = Date.now(),
): RouteStallRecord {
  const key = routeKey(apiProvider, providerModel);
  const previous = stalls.get(key);
  const requestedHoldMs =
    evidence.holdMs !== undefined && evidence.holdMs > 0
      ? evidence.holdMs
      : ROUTE_STALL_HOLD_MS;
  const repeatedOverload =
    evidence.kind === "upstream-overloaded" &&
    previous?.evidence.kind === "upstream-overloaded" &&
    now - previous.stalledAt < ROUTE_STALL_HOLD_MS;
  const holdMs = repeatedOverload
    ? Math.max(requestedHoldMs, ROUTE_STALL_HOLD_MS)
    : requestedHoldMs;
  const record: RouteStallRecord = {
    stalledAt: now,
    stalls:
      previous &&
      (now - previous.stalledAt < previous.holdMs || repeatedOverload)
        ? previous.stalls + 1
        : 1,
    holdMs,
    evidence,
  };
  stalls.set(key, record);
  return record;
}

/**
 * Provider ACCOUNT hold: our own credential at one provider refuses every
 * request, whatever the model (prod 2026-12-08: NanoGPT 429
 * `api_key_usd_limit` "API key daily spend limit exceeded ... Resets at
 * midnight UTC" from 18:53 to 00:00 UTC, 73+ requests; NanoGPT 402
 * `insufficient_balance` at 17:13-17:15 when one turn's reservation exceeded
 * the prepaid float). Every route of that provider is skipped like a stalled
 * route until the hold ends: the spend cap until the provider's own reset,
 * a balance refusal for PROVIDER_BALANCE_REPROBE_MS (auto top-up refills the
 * float; the next request after the hold re-probes it).
 *
 * The provider wrapper that saw the refusal records the hold, logs it once
 * per window (`opened`) and answers held requests from the recorded refusal
 * without another upstream call. Downstream loggers (chat error part, stream
 * error, /v1, proxy) count a refusal as an outcome only while the hold is
 * recorded here, so the evidence gate is this module, never a text match.
 */
export type ProviderAccountHoldReason = "spend-cap" | "insufficient-balance";

/** How long a balance refusal holds the provider before the next re-probe. */
export const PROVIDER_BALANCE_REPROBE_MS = 2 * 60_000;
/** A hold re-opened inside this window continues the same logged episode. */
export const PROVIDER_HOLD_EPISODE_MS = 60 * 60_000;

export interface ProviderAccountHold {
  readonly reason: ProviderAccountHoldReason;
  readonly heldAt: number;
  readonly until: number;
  /** Start of the logged episode (one warn per provider per episode). */
  readonly episodeStartedAt: number;
  /** The refusal as the provider sent it, replayed to held requests. */
  readonly refusal: {
    readonly status: number;
    readonly statusText: string;
    readonly body: string;
    readonly contentType: string | null;
  };
}

declare global {
  // eslint-disable-next-line no-var
  var __vibeProviderAccountHolds: Map<string, ProviderAccountHold> | undefined;
}

const accountHolds: Map<string, ProviderAccountHold> =
  (globalThis.__vibeProviderAccountHolds ??= new Map<
    string,
    ProviderAccountHold
  >());

/**
 * Record a provider account refusal. `opened` is true when no episode of the
 * same reason was running: the caller logs that one at warn and alerts ops.
 */
export function recordProviderAccountHold(
  apiProvider: string,
  hold: {
    readonly reason: ProviderAccountHoldReason;
    readonly until: number;
    readonly refusal: ProviderAccountHold["refusal"];
  },
  now: number = Date.now(),
): { readonly hold: ProviderAccountHold; readonly opened: boolean } {
  const previous = accountHolds.get(apiProvider);
  const continues =
    previous !== undefined &&
    previous.reason === hold.reason &&
    now - Math.max(previous.until, previous.heldAt) < PROVIDER_HOLD_EPISODE_MS;
  const record: ProviderAccountHold = {
    reason: hold.reason,
    heldAt: now,
    // Never before now: a reset time already past still holds this request.
    until: Math.max(hold.until, now + 1_000),
    episodeStartedAt: continues ? previous.episodeStartedAt : now,
    refusal: hold.refusal,
  };
  accountHolds.set(apiProvider, record);
  return { hold: record, opened: !continues };
}

/** The provider's active account hold, if any. */
export function activeProviderAccountHold(
  apiProvider: string,
  now: number = Date.now(),
): ProviderAccountHold | undefined {
  const hold = accountHolds.get(apiProvider);
  // An ended hold stays stored so a refusal right after it continues the
  // same episode; it no longer holds requests.
  return hold && now < hold.until ? hold : undefined;
}

/** Whole seconds until the hold ends (Retry-After). */
export function providerAccountHoldRetryAfterSeconds(
  hold: Pick<ProviderAccountHold, "until">,
  now: number = Date.now(),
): number {
  return Math.max(1, Math.ceil((hold.until - now) / 1000));
}

/**
 * Provider MODEL-FAMILY hold: the provider refuses one model family for our
 * account while every other family keeps working (prod 2026-12-12 01:58 UTC:
 * NanoGPT 403 `account_temporarily_restricted` "Access to Claude (Anthropic)
 * is temporarily restricted for this account ... Current restriction ends at
 * 2026-12-13 00:33 UTC. Other model families are not affected"). Every route
 * of that provider whose provider model belongs to the family is skipped like
 * a stalled route until the provider's stated end; the model's next route
 * (Gab for Claude Sonnet 5.5) serves. Process-local like the other holds.
 */
export interface ProviderFamilyHold {
  readonly apiProvider: string;
  /** Vendor prefix of the provider model ids ("anthropic"). */
  readonly family: string;
  /** The family as the provider named it ("Claude (Anthropic)"), if stated. */
  readonly familyLabel: string | null;
  readonly heldAt: number;
  readonly until: number;
  /** Start of the logged episode (one log row per provider family episode). */
  readonly episodeStartedAt: number;
  /** The refusal as the provider sent it, replayed to held requests. */
  readonly refusal: ProviderAccountHold["refusal"];
}

/** A refusal without a stated end holds the family this long, then re-probes. */
export const PROVIDER_FAMILY_REPROBE_MS = ROUTE_STALL_HOLD_MS;

declare global {
  // eslint-disable-next-line no-var
  var __vibeProviderFamilyHolds: Map<string, ProviderFamilyHold> | undefined;
}

const familyHolds: Map<string, ProviderFamilyHold> =
  (globalThis.__vibeProviderFamilyHolds ??= new Map<
    string,
    ProviderFamilyHold
  >());

/**
 * The model family of a provider model id: its vendor prefix
 * ("anthropic/claude-sonnet-5.5" -> "anthropic"). An id without a prefix is
 * its own family, so a hold never spreads to models it cannot name.
 */
export function providerModelFamily(providerModel: string): string {
  const slash = providerModel.indexOf("/");
  return (
    slash > 0 ? providerModel.slice(0, slash) : providerModel
  ).toLowerCase();
}

function familyKey(apiProvider: string, providerModel: string): string {
  return `${apiProvider}\u0000${providerModelFamily(providerModel)}`;
}

/**
 * Record a model-family refusal seen on `providerModel`. `opened` is true when
 * no episode of the same family was running.
 */
export function recordProviderFamilyHold(
  apiProvider: string,
  providerModel: string,
  hold: {
    readonly until: number;
    readonly familyLabel: string | null;
    readonly refusal: ProviderAccountHold["refusal"];
  },
  now: number = Date.now(),
): { readonly hold: ProviderFamilyHold; readonly opened: boolean } {
  const key = familyKey(apiProvider, providerModel);
  const previous = familyHolds.get(key);
  const continues =
    previous !== undefined &&
    now - Math.max(previous.until, previous.heldAt) < PROVIDER_HOLD_EPISODE_MS;
  const record: ProviderFamilyHold = {
    apiProvider,
    family: providerModelFamily(providerModel),
    familyLabel: hold.familyLabel ?? previous?.familyLabel ?? null,
    heldAt: now,
    until: Math.max(hold.until, now + 1_000),
    episodeStartedAt: continues ? previous.episodeStartedAt : now,
    refusal: hold.refusal,
  };
  familyHolds.set(key, record);
  return { hold: record, opened: !continues };
}

/** The active family hold covering this route, if any. */
export function activeProviderFamilyHold(
  apiProvider: string,
  providerModel: string,
  now: number = Date.now(),
): ProviderFamilyHold | undefined {
  const hold = familyHolds.get(familyKey(apiProvider, providerModel));
  return hold && now < hold.until ? hold : undefined;
}

/**
 * A family hold's end for user-facing text: "2026-12-13 00:33 UTC" (the
 * provider's own wording; unambiguous in every locale).
 */
export function formatFamilyHoldEnd(until: number): string {
  return `${new Date(until).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/**
 * The family name a user recognises: the provider's own label without the
 * vendor in parentheses ("Claude (Anthropic)" -> "Claude"), else `fallback`.
 */
export function familyHoldDisplayName(
  hold: ProviderFamilyHold,
  fallback: string,
): string {
  const label = hold.familyLabel?.replace(/\s*\([^)]*\)\s*$/, "").trim();
  return label ? label : fallback;
}

/** True while the route's last evidenced stall is inside the hold. */
export function isRouteStalled(
  route: { readonly apiProvider: string; readonly providerModel: string },
  now: number = Date.now(),
): boolean {
  if (
    activeProviderAccountHold(route.apiProvider, now) ||
    activeProviderFamilyHold(route.apiProvider, route.providerModel, now)
  ) {
    return true;
  }
  const key = routeKey(route.apiProvider, route.providerModel);
  const record = stalls.get(key);
  if (!record) {
    return false;
  }
  if (now - record.stalledAt >= record.holdMs) {
    if (now - record.stalledAt >= Math.max(record.holdMs, ROUTE_STALL_HOLD_MS)) {
      stalls.delete(key);
    }
    return false;
  }
  return true;
}

/** Test helper: forget every recorded stall. */
export function clearRouteStalls(): void {
  stalls.clear();
  accountHolds.clear();
  familyHolds.clear();
}
