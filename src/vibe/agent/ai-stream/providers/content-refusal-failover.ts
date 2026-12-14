/**
 * Route-refusal failover: a chat request that NanoGPT refuses before any
 * output goes ONCE to the model's next route instead of ending the turn.
 * Two refusals qualify (`classifyRouteRefusal`):
 *
 * - `content-policy`: HTTP 400 `content_policy_violation`. OpenRouter refuses
 *   every Anthropic / Google / OpenAI request of our account since
 *   2026-12-08, so NanoGPT is the only paid route for those models, and
 *   NanoGPT's upstream filter blocks some GPT prompts that Gab and the model
 *   itself answer (2026-12-09 probe: both GPT models refused a lock-picking
 *   how-to with 400 content_policy_violation; Gab answered).
 * - `model-family-restricted`: HTTP 403 `account_temporarily_restricted`, the
 *   provider paused one model family for our whole account until a stated
 *   time (prod 2026-12-12 01:58 UTC: "Access to Claude (Anthropic) is
 *   temporarily restricted for this account ... Current restriction ends at
 *   2026-12-13 00:33 UTC"). The NanoGPT wrapper holds the family
 *   (route-stall-breaker.ts) so new turns start on the next route.
 *
 * The refusal arrives before any stream byte, so nothing was shown or
 * billed. The wrapped model sends the same call options to the next route's
 * model; every later request of the turn stays there. `onFailover` runs
 * before the next route's first request, so the turn bills, logs and records
 * the route that actually served it. A refusal by the next route ends the
 * turn as before: one failover only. `onOutcome` reports every refusal with
 * whether the next route took the request (the caller logs it).
 */

import "server-only";

import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
} from "@ai-sdk/provider";
import { APICallError } from "@ai-sdk/provider";
import { z } from "zod";

const contentPolicyErrorSchema = z.object({
  error: z.object({ code: z.literal("content_policy_violation") }),
});

const familyRestrictionErrorSchema = z.object({
  error: z.object({
    message: z.string().nullish().catch(null),
    code: z.literal("account_temporarily_restricted"),
  }),
});

const overloadedErrorSchema = z.object({
  error: z.object({
    code: z.enum(["model_overloaded", "upstream_rate_limited"]),
  }),
});

/** Why a route refused a request before any output. */
export type RouteRefusalKind =
  | "content-policy"
  | "model-family-restricted"
  | "upstream-overloaded";

/** A provider's pause of one model family for our account. */
export interface ModelFamilyRestriction {
  /** The family as the provider named it ("Claude (Anthropic)"), if stated. */
  readonly familyLabel: string | null;
  /** When the provider said the pause ends (ms epoch), NaN if not stated. */
  readonly endsAt: number;
}

/**
 * NanoGPT's 403 `account_temporarily_restricted` body: the stated family and
 * end time, read from the documented message shape ("Access to <family> is
 * temporarily restricted ... Current restriction ends at YYYY-MM-DD HH:MM
 * UTC"). Null for any other answer.
 */
export function parseModelFamilyRestriction(
  status: number,
  body: string,
): ModelFamilyRestriction | null {
  if (status !== 403) {
    return null;
  }
  let json: z.infer<typeof familyRestrictionErrorSchema> | undefined;
  try {
    json = familyRestrictionErrorSchema.safeParse(JSON.parse(body)).data;
  } catch {
    return null;
  }
  if (!json) {
    return null;
  }
  const message = json.error.message ?? "";
  const label = /Access to (.{1,80}?) is temporarily restricted/i.exec(
    message,
  )?.[1];
  const end =
    /ends at (\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\s*(?:UTC|Z)/i.exec(
      message,
    );
  return {
    familyLabel: label ?? null,
    endsAt: end ? Date.parse(`${end[1]}T${end[2]}Z`) : NaN,
  };
}

/** Which route refusal this is, if any (provider error codes only). */
export function classifyRouteRefusal(
  error: Error | APICallError,
): RouteRefusalKind | null {
  if (
    !APICallError.isInstance(error) ||
    typeof error.responseBody !== "string"
  ) {
    return null;
  }
  if (
    error.statusCode === 403 &&
    parseModelFamilyRestriction(403, error.responseBody)
  ) {
    return "model-family-restricted";
  }
  if (error.statusCode === 429) {
    try {
      return overloadedErrorSchema.safeParse(JSON.parse(error.responseBody))
        .success
        ? "upstream-overloaded"
        : null;
    } catch {
      return null;
    }
  }
  if (error.statusCode !== 400) {
    return null;
  }
  try {
    return contentPolicyErrorSchema.safeParse(JSON.parse(error.responseBody))
      .success
      ? "content-policy"
      : null;
  } catch {
    return null;
  }
}

/** NanoGPT's 400 content_policy_violation ("blocked by safety filters"). */
export function isContentPolicyRefusal(error: Error | APICallError): boolean {
  return classifyRouteRefusal(error) === "content-policy";
}

/** What happened to one refused request. */
export interface RouteRefusalOutcome {
  readonly kind: RouteRefusalKind;
  /** True when the next route accepted the request. */
  readonly recovered: boolean;
  /** "no-other-route" | "next-route-failed" when not recovered. */
  readonly ending: "recovered" | "no-other-route" | "next-route-failed";
  readonly error: Error;
  /** The next route's error when it failed too. */
  readonly nextError: Error | null;
}

/** The route a refused request continues on, resolved on first refusal. */
export interface ContentRefusalFailoverTarget {
  readonly model: LanguageModelV4;
  /** Runs once, before the next route's first request. */
  readonly onFailover: () => void;
}

/**
 * Wrap a route's model: a route refusal before any output sends the same
 * request to `resolveNext(kind)` (undefined = no other route: the refusal
 * stands).
 */
export function withContentRefusalFailover(
  primary: LanguageModelV4,
  resolveNext: (
    kind: RouteRefusalKind,
  ) => Promise<ContentRefusalFailoverTarget | undefined>,
  onOutcome?: (outcome: RouteRefusalOutcome) => void,
): LanguageModelV4 {
  let serving: LanguageModelV4 = primary;
  let failedOver = false;

  const run = async <T>(
    call: (model: LanguageModelV4) => PromiseLike<T>,
  ): Promise<T> => {
    const model = serving;
    const outcome = await Promise.resolve(call(model)).then(
      (value) => ({ ok: true as const, value }),
      (error: Error) => ({ ok: false as const, error }),
    );
    if (outcome.ok) {
      return outcome.value;
    }
    const kind =
      failedOver || model !== primary
        ? null
        : classifyRouteRefusal(outcome.error);
    if (kind === null) {
      return Promise.reject(outcome.error);
    }
    failedOver = true;
    const next = await resolveNext(kind);
    if (!next) {
      onOutcome?.({
        kind,
        recovered: false,
        ending: "no-other-route",
        error: outcome.error,
        nextError: null,
      });
      return Promise.reject(outcome.error);
    }
    next.onFailover();
    serving = next.model;
    const nextOutcome = await Promise.resolve(call(next.model)).then(
      (value) => ({ ok: true as const, value }),
      (error: Error) => ({ ok: false as const, error }),
    );
    onOutcome?.({
      kind,
      recovered: nextOutcome.ok,
      ending: nextOutcome.ok ? "recovered" : "next-route-failed",
      error: outcome.error,
      nextError: nextOutcome.ok ? null : nextOutcome.error,
    });
    if (!nextOutcome.ok) {
      return Promise.reject(nextOutcome.error);
    }
    return nextOutcome.value;
  };

  return {
    specificationVersion: primary.specificationVersion,
    provider: primary.provider,
    modelId: primary.modelId,
    get supportedUrls(): LanguageModelV4["supportedUrls"] {
      return serving.supportedUrls;
    },
    doGenerate: (options: LanguageModelV4CallOptions) =>
      run((model) => model.doGenerate(options)),
    doStream: (options: LanguageModelV4CallOptions) =>
      run((model) => model.doStream(options)),
  };
}
