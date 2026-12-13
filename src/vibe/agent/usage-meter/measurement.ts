import { z } from "zod";

import type { UsageProviderRequest, UsageUpstreamCost } from "@/credits/db";
import { TOOL_COST_PROVIDERS } from "@/credits/tool-cost-providers";
import { CREDIT_VALUE_USD } from "@/products/constants";

import type { ChatModelOption } from "../ai-stream/models";
import {
  FIVE_HOUR_MINUTES,
  WEEKLY_MINUTES,
} from "../coding-agent/usage/snapshots";
import { ApiProvider, calculateTokenCostUsd } from "../models/models";
import type {
  UsageCashCost,
  UsageListValue,
  UsageMeterEntry,
  UsageQuotaSnapshot,
  UsageSource,
} from "./schema";

export function usageSourceKey(source: UsageSource): string {
  return source.kind === "remote-wallet"
    ? `${source.kind}:${source.instanceId}`
    : `${source.kind}:${source.provider}`;
}

const providerSchema = z.enum(ApiProvider);

/** Classify the route that actually handled the request. */
export function resolveUsageSource(
  provider: string | null,
  quotaProvider: string | null,
): UsageSource {
  const parsed = providerSchema.safeParse(provider);
  if (!parsed.success) {
    if (
      provider &&
      Object.values(TOOL_COST_PROVIDERS).some(
        (tool) => tool.apiProvider === provider,
      )
    ) {
      return { kind: "api-key", provider };
    }
    return { kind: "undetermined", provider: provider ?? "unspecified" };
  }
  switch (parsed.data) {
    case ApiProvider.NATIVE_AGENT:
    case ApiProvider.CLAUDE_CODE:
      return quotaProvider
        ? { kind: "subscription", provider: quotaProvider }
        : { kind: "undetermined", provider: parsed.data };
    case ApiProvider.GAB_AI:
      return { kind: "subscription", provider: parsed.data };
    case ApiProvider.UNBOTTLED:
      // Only a peer wallet receipt identifies the instance that billed the run.
      return { kind: "undetermined", provider: parsed.data };
    default:
      return { kind: "api-key", provider: parsed.data };
  }
}

function nonNegative(value: number | null | undefined): number | undefined {
  return value !== undefined &&
    value !== null &&
    Number.isFinite(value) &&
    value >= 0
    ? value
    : undefined;
}

function requestId(id: string | null | undefined): string | null {
  return id && /^[\w.:-]{1,128}$/.test(id) ? id : null;
}

function attemptEvidence(
  requests: readonly UsageProviderRequest[] = [],
): UsageMeterEntry["evidence"]["attempts"] {
  return requests.flatMap((request) => {
    const usd = nonNegative(request.usd);
    return usd === undefined
      ? []
      : [
          {
            id: requestId(request.id),
            attempt: request.attempt,
            usd,
            basis: request.billingBasis,
            endedBy: request.endedBy,
            status: request.status,
          },
        ];
  });
}

function cashEvidence(
  source: UsageSource,
  upstreamCost: UsageUpstreamCost | undefined,
  attempts: UsageMeterEntry["evidence"]["attempts"],
  listValue: UsageListValue,
): UsageCashCost {
  if (source.kind === "subscription") {
    return { basis: "subscription", usd: 0 };
  }
  if (source.kind !== "api-key") {
    return { basis: "unavailable" };
  }
  const reported = attempts.filter(
    (attempt) => attempt.basis === "reported-cost",
  );
  const estimated = attempts.filter(
    (attempt) =>
      attempt.basis === "host-tariff" || attempt.basis === "estimate",
  );
  const reportedUsd = attempts.length
    ? reported.length
      ? reported.reduce((sum, attempt) => sum + attempt.usd, 0)
      : undefined
    : upstreamCost?.billingBasis === "upstream_cost" ||
        upstreamCost?.billingBasis === "mixed"
      ? nonNegative(upstreamCost.upstreamCostUsd)
      : undefined;
  const estimatedUsd = attempts.length
    ? estimated.length
      ? estimated.reduce((sum, attempt) => sum + attempt.usd, 0)
      : undefined
    : upstreamCost && upstreamCost.billingBasis !== "upstream_cost"
      ? nonNegative(upstreamCost.fallbackCostUsd)
      : listValue.basis !== "unavailable" && reportedUsd === undefined
        ? listValue.usd
        : undefined;
  if (reportedUsd !== undefined && estimatedUsd !== undefined) {
    return { basis: "mixed", reportedUsd, estimatedUsd };
  }
  if (reportedUsd !== undefined) {
    return { basis: "reported", usd: reportedUsd };
  }
  return estimatedUsd !== undefined
    ? { basis: "estimated", usd: estimatedUsd }
    : { basis: "unavailable" };
}

export interface UsageTokens {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  hourWriteTokens?: number;
  imageOutputTokens?: number;
  requestStartedAt?: number;
  promptCountKnown?: boolean;
}

export function modelListValue(
  model: ChatModelOption,
  tokens: UsageTokens,
  requestCount: number,
): number {
  if (typeof model.creditCost === "number") {
    return model.creditCost * CREDIT_VALUE_USD * requestCount;
  }
  return calculateTokenCostUsd(
    model,
    tokens.inputTokens,
    tokens.outputTokens,
    tokens.cachedInputTokens,
    tokens.cacheWriteTokens,
    tokens.imageOutputTokens,
    tokens.hourWriteTokens,
    tokens.requestStartedAt,
    tokens.promptCountKnown,
  );
}

/** Provider observations apply to the subscription, which can have other active clients. */
function accountWindowChange(
  before: UsageQuotaSnapshot | null,
  after: UsageQuotaSnapshot | null,
): NonNullable<UsageMeterEntry["evidence"]["quotaShare"]> {
  const started = Date.parse(before?.capturedAt ?? "");
  const ended = Date.parse(after?.capturedAt ?? "");
  function difference(window: "weekly" | "fiveHour"): number | null {
    const first = before?.[window];
    const last = after?.[window];
    if (!first || !last || !(ended > started)) {
      return null;
    }
    const reset = Date.parse(first.resetsAt ?? "");
    const minutes = window === "weekly" ? WEEKLY_MINUTES : FIVE_HOUR_MINUTES;
    if (
      reset !== Date.parse(last.resetsAt ?? "") ||
      started < reset - minutes * 60_000 ||
      !(reset > ended) ||
      last.usedPercent < first.usedPercent
    ) {
      return null;
    }
    return Number((last.usedPercent - first.usedPercent).toFixed(6));
  }

  const weeklyPercent = difference("weekly");
  const fiveHourPercent = difference("fiveHour");
  if (weeklyPercent !== null || fiveHourPercent !== null) {
    return {
      kind: "account-window-change",
      weeklyPercent,
      fiveHourPercent,
      before,
      after,
    };
  }
  return {
    kind: "unavailable",
    reason:
      !before && !after
        ? "no-snapshot"
        : before?.capturedAt || after?.capturedAt
          ? "account-wide-snapshots"
          : "untracked-window",
    before,
    after,
  };
}

export function measureLocalUsage(params: {
  source: UsageSource;
  provider: string | null;
  providerModel: string | null;
  providerRequestIds?: readonly string[];
  requestCount?: number;
  upstreamCost?: UsageUpstreamCost;
  listValue: UsageListValue;
  nativeReportedUsd?: number | null;
  quotaBefore?: UsageQuotaSnapshot | null;
  quotaAfter?: UsageQuotaSnapshot | null;
  settlement: UsageMeterEntry["settlement"];
}): Omit<UsageMeterEntry, "id"> {
  const attempts = attemptEvidence(params.upstreamCost?.providerRequests);
  const before = params.quotaBefore ?? null;
  const after = params.quotaAfter ?? null;
  const quotaShare =
    params.source.kind === "subscription"
      ? accountWindowChange(before, after)
      : null;
  return {
    source: params.source,
    cashCost: cashEvidence(
      params.source,
      params.upstreamCost,
      attempts,
      params.listValue,
    ),
    listValue: params.listValue,
    settlement: params.settlement,
    evidence: {
      provider: params.provider,
      providerModel: params.providerModel,
      upstreamProvider: params.upstreamCost?.upstreamProvider ?? null,
      providerRequestIds: [
        ...new Set(
          (params.providerRequestIds ?? []).flatMap(
            (id) => requestId(id) ?? [],
          ),
        ),
      ],
      requestCount: params.requestCount ?? null,
      attempts,
      nativeReportedUsd: nonNegative(params.nativeReportedUsd) ?? null,
      quotaShare,
    },
  };
}

export function moneyFromRemoteReceipt(
  credits: number | undefined,
  creditValueUsd: number,
): UsageCashCost {
  const observed = nonNegative(credits);
  return observed === undefined
    ? { basis: "unavailable" }
    : {
        basis: "remote-wallet",
        usd: observed * creditValueUsd,
        credits: observed,
      };
}
