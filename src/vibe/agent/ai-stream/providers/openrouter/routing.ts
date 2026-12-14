/**
 * OpenRouter provider-routing preferences for chat completions.
 *
 * Every OpenRouter chat request routes by price: OpenRouter tries the
 * cheapest host first and keeps falling back to the next one, so availability
 * stays what it was. Billing is unchanged (OpenRouter's real `usage.cost`).
 * A per-request pin (`order` / `only` already in the body) wins: price
 * sorting is then left out so the pinned order holds.
 */

import "server-only";

import type { JSONValue } from "ai";
import { parseJsonData } from "next-vibe/core/utils/json";

import { ROUTE_STALL_HOLD_MS } from "../route-stall-breaker";
import type { ClientPromptCache } from "../shared/prompt-cache";

/**
 * OpenRouter model hosts that repeatedly drop streams with HTTP 502 before
 * recovering on another host (x-ai/grok-4.7 on Google -> Amazon Bedrock / xAI).
 * Kept with `allow_fallbacks: true` and skipped when a caller pins `order`/`only`.
 */
const DEFAULT_IGNORED_OPENROUTER_HOSTS: Readonly<
  Record<string, readonly string[]>
> = {
  "x-ai/grok-4.7": ["Google"],
};

declare global {
  // eslint-disable-next-line no-var
  var __vibeOpenRouterHostStalls: Map<string, number> | undefined;
}

const openRouterHostStalls: Map<string, number> =
  (globalThis.__vibeOpenRouterHostStalls ??= new Map<string, number>());

function openRouterHostKey(model: string, host: string): string {
  return `${model}\u0000${host}`;
}

/** Remember an OpenRouter host that interrupted or failed a stream for `model`. */
export function recordOpenRouterHostStall(
  model: string,
  host: string,
  now: number = Date.now(),
): void {
  if (!model || !host) {
    return;
  }
  openRouterHostStalls.set(openRouterHostKey(model, host), now);
}

/** OpenRouter hosts currently skipped for `model` (defaults + active stalls). */
export function ignoredOpenRouterHosts(
  model: string,
  now: number = Date.now(),
): string[] {
  const hosts = new Set<string>(DEFAULT_IGNORED_OPENROUTER_HOSTS[model] ?? []);
  const prefix = `${model}\u0000`;
  for (const [key, stalledAt] of openRouterHostStalls) {
    if (now - stalledAt >= ROUTE_STALL_HOLD_MS) {
      openRouterHostStalls.delete(key);
      continue;
    }
    if (key.startsWith(prefix)) {
      hosts.add(key.slice(prefix.length));
    }
  }
  return [...hosts];
}

/** Test helper: forget recorded dynamic OpenRouter host stalls. */
export function clearOpenRouterHostStalls(): void {
  openRouterHostStalls.clear();
}

const MIN_OPENROUTER_AFFORDABLE_TOKENS = 1024;
const OPENROUTER_AFFORDABLE_TOKENS_PATTERN =
  /You requested up to (\d+) tokens, but can only afford (\d+)/i;

export interface OpenRouterAffordableFit {
  readonly body: JsonRecord;
  readonly requestedTokens: number;
  readonly affordableTokens: number;
  readonly previousMaxTokens: number;
  readonly nextMaxTokens: number;
}

/**
 * Parse OpenRouter's 402 credit-reservation error ("This request requires more
 * credits, or fewer max_tokens. You requested up to 889413 tokens, but can only
 * afford 593838.") and return a copy of `body` fitted inside the provider's
 * stated affordable budget (with a 5% margin for concurrent balance ticks).
 * Returns null when the remaining budget is too small to serve a reply.
 */
export function fitOpenRouterAffordableMaxTokens(
  body: JsonRecord,
  errorText: string,
): OpenRouterAffordableFit | null {
  const match = OPENROUTER_AFFORDABLE_TOKENS_PATTERN.exec(errorText);
  if (!match) {
    return null;
  }
  const requestedTokens = Number(match[1]);
  const affordableTokens = Number(match[2]);
  if (
    !Number.isFinite(requestedTokens) ||
    !Number.isFinite(affordableTokens) ||
    affordableTokens < MIN_OPENROUTER_AFFORDABLE_TOKENS ||
    affordableTokens >= requestedTokens
  ) {
    return null;
  }
  const maxTokensVal = body["max_tokens"];
  const maxCompletionVal = body["max_completion_tokens"];
  const previousMaxTokens =
    typeof maxTokensVal === "number"
      ? maxTokensVal
      : typeof maxCompletionVal === "number"
        ? maxCompletionVal
        : requestedTokens;
  const deficit = requestedTokens - affordableTokens;
  const rawFit = Math.min(affordableTokens, previousMaxTokens - deficit);
  const nextMaxTokens = Math.floor(rawFit * 0.95);
  if (
    nextMaxTokens < MIN_OPENROUTER_AFFORDABLE_TOKENS ||
    nextMaxTokens >= previousMaxTokens
  ) {
    return null;
  }
  const nextBody: JsonRecord = { ...body };
  if (typeof maxTokensVal === "number") {
    nextBody["max_tokens"] = nextMaxTokens;
  }
  if (typeof maxCompletionVal === "number") {
    nextBody["max_completion_tokens"] = nextMaxTokens;
  }
  if (
    typeof maxTokensVal !== "number" &&
    typeof maxCompletionVal !== "number"
  ) {
    nextBody["max_tokens"] = nextMaxTokens;
  }
  return {
    body: nextBody,
    requestedTokens,
    affordableTokens,
    previousMaxTokens,
    nextMaxTokens,
  };
}

export interface JsonRecord {
  [key: string]: JSONValue;
}

export function isJsonRecord(
  value: JSONValue | undefined,
): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isJsonArray(
  value: JSONValue | undefined,
): value is JSONValue[] {
  return Array.isArray(value);
}

/** Parse a JSON string into a typed JSONValue, preserving non-finite numbers (e.g. 1e999 -> Infinity) just like JSON.parse. */
export function parseJsonValue(text: string): JSONValue | undefined {
  try {
    return parseJsonData(text);
  } catch {
    return undefined;
  }
}

/** Chat completion bodies carry `messages`; embeddings/images do not. */
export function isChatCompletionBody(body: JsonRecord): boolean {
  return Array.isArray(body["messages"]);
}

/** Add `provider: { sort: "price", allow_fallbacks: true }` (in place). */
export function applyPriceRouting(body: JsonRecord): void {
  const existing = body["provider"];
  const provider: JsonRecord = isJsonRecord(existing) ? { ...existing } : {};
  const pinned =
    provider["order"] !== undefined || provider["only"] !== undefined;
  if (!pinned && provider["sort"] === undefined) {
    provider["sort"] = "price";
  }
  if (provider["allow_fallbacks"] === undefined) {
    provider["allow_fallbacks"] = true;
  }
  if (!pinned && typeof body["model"] === "string") {
    const skipped = ignoredOpenRouterHosts(body["model"]);
    if (skipped.length > 0) {
      const ignore = Array.isArray(provider["ignore"])
        ? provider["ignore"].filter((v): v is string => typeof v === "string")
        : [];
      for (const host of skipped) {
        if (!ignore.includes(host)) {
          ignore.push(host);
        }
      }
      provider["ignore"] = ignore;
    }
  }
  body["provider"] = provider;
}

/** Copy of `body` that skips `host` (OpenRouter accepts the display name it reports). */
export function withIgnoredProvider(
  body: JsonRecord,
  host: string,
): JsonRecord {
  const existing = body["provider"];
  const provider: JsonRecord = isJsonRecord(existing) ? { ...existing } : {};
  const ignore = Array.isArray(provider["ignore"])
    ? provider["ignore"].filter((v): v is string => typeof v === "string")
    : [];
  if (!ignore.includes(host)) {
    ignore.push(host);
  }
  provider["ignore"] = ignore;
  return { ...body, provider };
}

/** Both SDK adapters flatten assistant text and omit function-tool cache markers. */
export function applyClientCache(
  body: JsonRecord,
  cache: ClientPromptCache,
): void {
  if (cache.control) {
    body.cache_control = cache.control;
  }
  if (Array.isArray(body.tools)) {
    for (const entry of body.tools) {
      if (
        isJsonRecord(entry) &&
        isJsonRecord(entry.function) &&
        typeof entry.function.name === "string"
      ) {
        const control = cache.tools.get(entry.function.name);
        if (control) {
          entry.cache_control = control;
        }
      }
    }
  }
  if (!Array.isArray(body.messages)) {
    return;
  }
  const system = cache.messages.filter((message) => message.role === "system");
  const users = cache.messages.filter((message) => message.role === "user");
  let systemIndex = 0;
  let userIndex = 0;
  for (const message of body.messages) {
    if (!isJsonRecord(message)) {
      continue;
    }
    const original =
      message.role === "system" || message.role === "developer"
        ? system[systemIndex++]
        : message.role === "user"
          ? users[userIndex++]
          : undefined;
    if (!original) {
      continue;
    }
    const parts = original.content;
    const messageControl = original.providerOptions?.openrouter?.cacheControl;
    if (typeof message.content === "string") {
      const control =
        messageControl ||
        (Array.isArray(parts) && parts.length === 1
          ? parts[0]?.providerOptions?.openrouter?.cacheControl
          : undefined);
      if (control) {
        message.content = [
          { type: "text", text: message.content, cache_control: control },
        ];
        delete message.cache_control;
      }
    } else if (Array.isArray(message.content) && Array.isArray(parts)) {
      for (const [index, wire] of message.content.entries()) {
        const control = parts[index]?.providerOptions?.openrouter?.cacheControl;
        if (isJsonRecord(wire) && control) {
          wire.cache_control = control;
        }
      }
    }
  }
  const assistants = cache.messages.filter(
    (message) => message.role === "assistant",
  );
  let index = 0;
  for (const message of body.messages) {
    if (!isJsonRecord(message) || message.role !== "assistant") {
      continue;
    }
    const parts = assistants[index++]?.content;
    if (!Array.isArray(parts)) {
      continue;
    }
    const textParts = parts.filter((part) => part.type === "text");
    if (
      textParts.some(
        (part) => part.providerOptions?.openrouter?.cacheControl,
      ) &&
      message.content === textParts.map((part) => part.text).join("")
    ) {
      message.content = textParts.map((part) => {
        const control = part.providerOptions?.openrouter?.cacheControl;
        return {
          type: "text",
          text: part.text,
          ...(control ? { cache_control: control } : {}),
        };
      });
    }
    if (Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        if (isJsonRecord(call)) {
          const part = parts.find(
            (candidate) =>
              candidate.type === "tool-call" &&
              candidate.toolCallId === call.id,
          );
          const control =
            part?.type === "tool-call"
              ? part.providerOptions?.openrouter?.cacheControl
              : undefined;
          if (control) {
            call.cache_control = control;
          }
        }
      }
    }
  }
}
