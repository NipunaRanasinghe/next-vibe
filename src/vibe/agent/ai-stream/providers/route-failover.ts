/**
 * Mid-stream route failover: one request of a model sent to the model's NEXT
 * route after its first route dropped the stream before any answer text or
 * tool call (tool-call-delta-buffer.ts `failover`).
 *
 * Prod 2026-12-11 (OpenUncensored GLM 5.3 Uncensored): the router cut streams
 * mid-reasoning; the turn ended with a bubble holding only reasoning. The
 * route stall breaker already moves NEW turns to the next route; this moves
 * the request in flight.
 *
 * Billing: each provider is billed for what it charged. The dropped route's
 * attempt stays on its own provider's charge; the request sent here is
 * observed on the wire and settled as its OWN charge row with the next
 * route's provider (reported cost, else the route's listed token price).
 */

import "server-only";

import type { JSONValue } from "ai";
import type { EndpointLogger } from "next-vibe/logger/types";

import type {
  UsageCacheTokens,
  UsageProviderRequest,
  UsageRequestType,
  UsageUpstreamCost,
} from "@/credits/db";

import {
  type ApiProvider,
  calculateTokenCostUsd,
  listedCostToCredits,
  type ModelOptionBase,
  upstreamCostToCredits,
} from "../../models/models";
import { mergeProviderJobIds } from "../../shared/provider-job-id";
import {
  isJsonArray,
  isJsonRecord,
  parseJsonValue,
} from "./openrouter/routing";
import {
  readNanoGptCostUsd,
  readNanoGptStreamReceiptId,
} from "./shared/upstream-cost";

/** One charge row for a request the next route served. */
export interface RouteFailoverCharge {
  apiProvider: ApiProvider;
  providerModel: string;
  credits: number;
  upstreamCost: UsageUpstreamCost;
  tokenUsage: UsageCacheTokens;
  tokens: { inputTokens: number; outputTokens: number };
  providerJob: ReturnType<typeof mergeProviderJobIds>;
  requestCount: number;
}

/** Sends one chat-completions body to a route of the failover provider. */
export type RouteChatRequest = (
  providerModel: string,
  body: string,
  signal: AbortSignal | null | undefined,
) => Promise<Response>;

interface FailoverAttempt {
  startedAt: number;
  endedAt: number | null;
  status: number | null;
  requestId: string | null;
  endedBy: UsageProviderRequest["endedBy"] | null;
  estimatedInputTokens: number;
  wireBytes: number;
  outputChars: number;
  costUsd: number | null;
  promptTokens: number | null;
  completionTokens: number | null;
  cachedTokens: number | null;
  reasoningTokens: number | null;
}

/** OpenUncensored-only request fields the next route does not take. */
const ROUTER_ONLY_FIELDS = ["routing"];

function tokenCount(value: JSONValue | undefined): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function parseJson(text: string): JSONValue | undefined {
  return parseJsonValue(text);
}

function deltaChars(chunk: JSONValue): number {
  if (!isJsonRecord(chunk) || !isJsonArray(chunk.choices)) {
    return 0;
  }
  const choice = chunk.choices[0];
  const delta =
    choice !== undefined && isJsonRecord(choice) ? choice.delta : undefined;
  if (delta === undefined || !isJsonRecord(delta)) {
    return 0;
  }
  let chars = 0;
  for (const text of [
    delta.content,
    delta.reasoning,
    delta.reasoning_content,
  ]) {
    chars += typeof text === "string" ? text.length : 0;
  }
  for (const call of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
    if (isJsonRecord(call) && isJsonRecord(call.function)) {
      for (const field of [call.function.name, call.function.arguments]) {
        chars += typeof field === "string" ? field.length : 0;
      }
    }
  }
  return chars;
}

function observeChunk(attempt: FailoverAttempt, chunk: JSONValue): void {
  const receiptId = readNanoGptStreamReceiptId(chunk);
  if (receiptId !== undefined && attempt.requestId !== receiptId) {
    attempt.requestId = receiptId;
    attempt.costUsd = null;
  }
  attempt.outputChars += deltaChars(chunk);
  attempt.costUsd = readNanoGptCostUsd(chunk) ?? attempt.costUsd;
  if (!isJsonRecord(chunk) || !isJsonRecord(chunk.usage)) {
    return;
  }
  const usage = chunk.usage;
  attempt.promptTokens =
    tokenCount(usage.prompt_tokens) ?? attempt.promptTokens;
  attempt.completionTokens =
    tokenCount(usage.completion_tokens) ?? attempt.completionTokens;
  const promptDetails = isJsonRecord(usage.prompt_tokens_details)
    ? usage.prompt_tokens_details
    : undefined;
  attempt.cachedTokens =
    tokenCount(promptDetails?.cached_tokens) ?? attempt.cachedTokens;
  const outputDetails = isJsonRecord(usage.completion_tokens_details)
    ? usage.completion_tokens_details
    : undefined;
  attempt.reasoningTokens =
    tokenCount(outputDetails?.reasoning_tokens) ?? attempt.reasoningTokens;
}

/** Pass the body through unchanged while reading its SSE data events. */
function observeBody(
  body: ReadableStream<Uint8Array>,
  attempt: FailoverAttempt,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const readLines = (final: boolean): void => {
    const lines = buffer.split(/\r?\n/);
    buffer = final ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (!line.startsWith("data:")) {
        continue;
      }
      const data = line.slice(5).trim();
      const chunk = data === "[DONE]" ? undefined : parseJson(data);
      if (chunk !== undefined) {
        observeChunk(attempt, chunk);
      }
    }
  };
  const end = (endedBy: UsageProviderRequest["endedBy"]): void => {
    attempt.endedBy ??= endedBy;
    attempt.endedAt ??= Date.now();
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller): Promise<void> {
      const next = await reader.read().catch((error: Error) => error);
      if (next instanceof Error) {
        end("body-error");
        controller.error(next);
        return;
      }
      if (next.done) {
        buffer += decoder.decode();
        readLines(true);
        end("body");
        controller.close();
        return;
      }
      attempt.wireBytes += next.value.byteLength;
      buffer += decoder.decode(next.value, { stream: true });
      readLines(false);
      controller.enqueue(next.value);
    },
    async cancel(reason): Promise<void> {
      end("cancelled");
      await reader.cancel(reason);
    },
  });
}

/**
 * The failover requests of one model instance (one per SDK request at most;
 * the buffer allows one failover per request). Settled by `take()`.
 */
export class RouteFailoverAttempts {
  private attempts: FailoverAttempt[] = [];
  private startedCount = 0;

  constructor(
    private readonly route: ModelOptionBase,
    private readonly send: RouteChatRequest,
    private readonly logger: EndpointLogger,
  ) {}

  /** "<apiProvider>:<providerModel>" of the next route. */
  get label(): string {
    return `${this.route.apiProvider}:${this.route.providerModel}`;
  }

  /** Failover requests started so far (not reset by take). */
  get started(): number {
    return this.startedCount;
  }

  /** Send the dropped request's body to the next route. */
  async start(
    body: RequestInit["body"],
    signal: AbortSignal | null | undefined,
  ): Promise<Response> {
    const parsed = typeof body === "string" ? parseJson(body) : undefined;
    if (!isJsonRecord(parsed)) {
      return Promise.reject(
        new Error("Route failover needs the JSON chat-completions body"),
      );
    }
    const request: { [key: string]: JSONValue } = {};
    for (const [field, value] of Object.entries(parsed)) {
      if (!ROUTER_ONLY_FIELDS.includes(field)) {
        request[field] = value;
      }
    }
    request.model = this.route.providerModel;
    const text = JSON.stringify(request);
    const attempt: FailoverAttempt = {
      startedAt: Date.now(),
      endedAt: null,
      status: null,
      requestId: null,
      endedBy: null,
      // Same heuristic as the stalled-stream prompt estimate (chars / 3.5).
      estimatedInputTokens: Math.max(1, Math.ceil(text.length / 3.5)),
      wireBytes: 0,
      outputChars: 0,
      costUsd: null,
      promptTokens: null,
      completionTokens: null,
      cachedTokens: null,
      reasoningTokens: null,
    };
    this.attempts.push(attempt);
    this.startedCount += 1;
    const response = await this.send(
      this.route.providerModel,
      text,
      signal,
    ).catch((error: Error) => {
      attempt.endedBy = "transport-error";
      attempt.endedAt = Date.now();
      return Promise.reject(error);
    });
    attempt.status = response.status;
    const id = response.headers.get("x-request-id");
    attempt.requestId = id && /^[a-z0-9_.:-]{1,128}$/i.test(id) ? id : null;
    if (!response.ok || !response.body) {
      attempt.endedBy = "body";
      attempt.endedAt = Date.now();
      return response;
    }
    return new Response(observeBody(response.body, attempt), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }

  /** One charge row per failover request with charge evidence; clears them. */
  take(operation: UsageRequestType): RouteFailoverCharge[] {
    const attempts = this.attempts;
    this.attempts = [];
    const charges: RouteFailoverCharge[] = [];
    for (const attempt of attempts) {
      const charge = this.price(attempt, operation);
      if (charge) {
        charges.push(charge);
      }
    }
    return charges;
  }

  private price(
    attempt: FailoverAttempt,
    operation: UsageRequestType,
  ): RouteFailoverCharge | null {
    const { route } = this;
    const usageReported =
      attempt.promptTokens !== null || attempt.completionTokens !== null;
    const evidence = {
      operation,
      apiProvider: route.apiProvider,
      providerModel: route.providerModel,
      providerRequestId: attempt.requestId,
      status: attempt.status,
      endedBy: attempt.endedBy ?? "settlement",
      wireBytes: attempt.wireBytes,
      outputChars: attempt.outputChars,
      reportedCostUsd: attempt.costUsd,
      reportedInputTokens: attempt.promptTokens,
      reportedOutputTokens: attempt.completionTokens,
    };
    if (
      attempt.costUsd === null &&
      !usageReported &&
      attempt.outputChars === 0
    ) {
      // Nothing streamed and nothing reported: no basis for a debit.
      this.logger.info(
        "[Route failover] Failover request has no charge evidence",
        evidence,
      );
      return null;
    }
    const estimatedInput = attempt.promptTokens === null;
    const estimatedOutput = attempt.completionTokens === null;
    const inputTokens = attempt.promptTokens ?? attempt.estimatedInputTokens;
    const outputTokens =
      attempt.completionTokens ?? Math.ceil(attempt.outputChars / 3.5);
    const cachedInputTokens = Math.min(inputTokens, attempt.cachedTokens ?? 0);
    const reported = attempt.costUsd;
    const listedUsd =
      reported === null
        ? calculateTokenCostUsd(
            route,
            inputTokens,
            outputTokens,
            cachedInputTokens,
            0,
            0,
            0,
            attempt.startedAt,
            !estimatedInput,
          )
        : 0;
    const credits =
      reported !== null
        ? upstreamCostToCredits(reported, route)
        : listedCostToCredits(listedUsd, route);
    const receipt: UsageProviderRequest = {
      id: attempt.requestId,
      host: route.apiProvider,
      usd: reported ?? listedUsd,
      attempt: 1,
      billingBasis: reported !== null ? "reported-cost" : "estimate",
      status: attempt.status,
      endedBy: attempt.endedBy ?? "settlement",
      toolOutput: false,
      upstreamModel: route.providerModel,
      startedAt: attempt.startedAt,
      ...(attempt.endedAt !== null ? { endedAt: attempt.endedAt } : {}),
      tokens: {
        input: inputTokens,
        output: outputTokens,
        reportedInput: attempt.promptTokens,
        reportedOutput: attempt.completionTokens,
        reportedTotal: null,
        reasoning: attempt.reasoningTokens,
        cacheRead: cachedInputTokens,
        cacheWrite: 0,
        estimatedInput,
        estimatedOutput,
      },
    };
    this.logger.info("[Route failover] Failover request settled", {
      ...evidence,
      inputTokens,
      outputTokens,
      cachedInputTokens,
      estimatedInput,
      estimatedOutput,
      billingBasis: receipt.billingBasis,
      upstreamCostUsd: receipt.usd,
      credits,
    });
    return {
      apiProvider: route.apiProvider,
      providerModel: route.providerModel,
      credits,
      upstreamCost: {
        upstreamCostUsd: reported ?? 0,
        fallbackCostUsd: reported === null ? listedUsd : 0,
        upstreamProvider: route.apiProvider,
        billingBasis: reported !== null ? "upstream_cost" : "token_price",
        requestType: operation,
        providerRequests: [receipt],
      },
      tokenUsage: { cachedInputTokens, cacheWriteTokens: 0 },
      tokens: { inputTokens, outputTokens },
      providerJob: mergeProviderJobIds([attempt.requestId ?? undefined]),
      requestCount: 1,
    };
  }
}
