/**
 * The user-facing message for an upstream error part.
 *
 * When a provider's stream fails, the AI SDK only throws a generic
 * "No output generated" (or the stream ends empty); the real cause is the
 * error part that arrived before it (ctx.lastProviderErrorText). Without this
 * mapping every such turn showed "The AI did not generate a response" -
 * no hint whether to wait, retry, or switch model (prod 2026-11-17: 56 turns).
 */

import type { AiStreamTranslationKey } from "../../stream/i18n";
import { isContextOverflowText } from "../loop/prompt-size";

// "The request is prohibited due to a violation of provider Terms Of Service"
// (OpenRouter 403, prod 12-08: Anthropic/Google refused the request content
// while other models on the same account answered): a content refusal, not
// an unavailable model. Checked before UNAVAILABLE_PATTERN, which matches 403.
const PROVIDER_TERMS_REFUSAL_PATTERN =
  /violation of (?:the )?provider terms of service/i;

const CONTENT_FILTER_PATTERN =
  /inappropriate content|\bprohibited[ _-]content\b|content.?filter|content.?policy|\bblocked by (?:the )?safety filters?\b|moderation|flagged/i;

/**
 * The router refused the request under its upstream's Terms of Service
 * (OpenRouter 403). Since 2026-12-08 OpenRouter refuses every Anthropic,
 * Google and OpenAI request of our account this way, so the route itself is
 * refused, not this one prompt: the turn setup skips it for the model's next
 * route (route-stall-breaker.ts).
 */
export function isProviderTermsRefusalText(text: string | null): boolean {
  return PROVIDER_TERMS_REFUSAL_PATTERN.test(text ?? "");
}

const BUSY_PATTERN =
  /\b(429|502|503|504|529)\b|overloaded|rate.?limit|temporarily unavailable|service unavailable|timed? ?out|provider_unavailable|\bupstream_unavailable\b|try again (later|after)|other running requests have reserved credits|temporary authorization of \d+ credits/i;

export function explicitUpstreamHttpStatus(
  text: string | null,
): number | undefined {
  const match = /\bHTTP\s+([45]\d{2})\b/i.exec(text ?? "")?.[1];
  return match ? Number(match) : undefined;
}

export function upstreamHttpFailureClass(
  status: number | null | undefined,
):
  | "rate-limit"
  | "upstream-overload"
  | "upstream-timeout"
  | "upstream-server-failure"
  | null {
  if (status === 429) {
    return "rate-limit";
  }
  if (status === 503 || status === 529) {
    return "upstream-overload";
  }
  if (status === 504) {
    return "upstream-timeout";
  }
  return status !== null &&
    status !== undefined &&
    status >= 500 &&
    status < 600
    ? "upstream-server-failure"
    : null;
}

/** Our provider account, the provider's edge, or the model itself refused. */
const UNAVAILABLE_PATTERN =
  /requires more credits|can only afford|insufficient (balance|quota|funds)|\b403\b|forbidden|\bselected model provider denied access\b|\bmodel_retired\b|model.{0,40}(not found|unavailable|does not exist)/i;

const API_CREDITS_PATTERN =
  /\binsufficient[ _-]+api[ _-]+credits?\b|"code"\s*:\s*"api_key_usd_limit"/i;

const WORKER_RESOURCE_LIMIT_PATTERN =
  /\bWORKER_RESOURCE_LIMIT\b|\bworker exceeded (?:its )?resource limits\b/i;

const MEDIA_ROUTE_UNAVAILABLE_PATTERN =
  /\bno available route\b.{0,100}\bsupports non-text media input\b|\bat most 0 image\(s\) may be provided\b/i;

const REQUEST_TOO_LARGE_PATTERN =
  /\bHTTP 413\b|\b(?:request (?:entity|body)|request payload|payload|content) too large\b|\b413[ :] *request too large\b/i;

const IMAGE_DECODE_PATTERN =
  /\bimage data (?:could not|cannot) be decoded\b|\bsend (?:a )?complete base64 encoded image\b/i;

/**
 * The provider could not parse the model's tool call (NanoGPT: "Partial
 * response received, but the final tool call was malformed and was not
 * executed.", prod 2026-11-20, GLM 5.3 Uncensored writing a large cortex
 * file). The partial reply is saved and a Continue usually succeeds.
 */
const MALFORMED_TOOL_CALL_PATTERN =
  /\bmalformed_tool_call\b|tool.?call.{0,40}(malformed|invalid|could not be parsed|failed to parse|mismatched arguments?|missing argument (?:opening|closing) tag)|(malformed|invalid) tool.?call|\bincomplete\b.{0,40}\btools? frame\b/i;

export function providerErrorTranslationKey(
  providerErrorText: string | null,
  upstreamStatus?: number,
): AiStreamTranslationKey | null {
  const httpFailure = upstreamHttpFailureClass(upstreamStatus);
  if (!providerErrorText) {
    return httpFailure ? "errors.providerBusy" : null;
  }
  if (
    /\bimage exceeds (?:the )?(?:\d+(?:\.\d+)?\s*(?:Mi?B|Ki?B|bytes?|pixels?)|maximum (?:size|dimensions?))\b/i.test(
      providerErrorText,
    )
  ) {
    return "errors.imageTooLarge";
  }
  // "maximum context length is 65536 tokens ... your prompt contains at least
  // 64537 input tokens" (prod 2026-11-25, a 248k-char pasted message on
  // Uncensored LM): truncation never drops the current user message, so only
  // the user can fix it. Used to read "The AI did not generate a response".
  if (isContextOverflowText(providerErrorText)) {
    return "errors.contextTooLong";
  }
  if (REQUEST_TOO_LARGE_PATTERN.test(providerErrorText)) {
    return "errors.providerRequestTooLarge";
  }
  if (IMAGE_DECODE_PATTERN.test(providerErrorText)) {
    return "errors.providerInvalidImage";
  }
  if (MALFORMED_TOOL_CALL_PATTERN.test(providerErrorText)) {
    return "errors.malformedToolCall";
  }
  if (
    CONTENT_FILTER_PATTERN.test(providerErrorText) ||
    isProviderTermsRefusalText(providerErrorText)
  ) {
    return "errors.contentFiltered";
  }
  if (API_CREDITS_PATTERN.test(providerErrorText)) {
    return "errors.providerCreditsUnavailable";
  }
  if (
    /\bempty_response\b|\bthe model returned an empty response\b/i.test(
      providerErrorText,
    )
  ) {
    return "errors.noResponse";
  }
  if (MEDIA_ROUTE_UNAVAILABLE_PATTERN.test(providerErrorText)) {
    return "mediaCompatibility.providerMediaUnsupported";
  }
  if (
    WORKER_RESOURCE_LIMIT_PATTERN.test(providerErrorText) ||
    UNAVAILABLE_PATTERN.test(providerErrorText) ||
    (!httpFailure && /cloudflare/i.test(providerErrorText))
  ) {
    return "errors.modelUnavailable";
  }
  // "stream stalled (ReadTimeout)" (prod 2026-12-04, OpenUncensored GLM 5.3
  // Uncensored after 205-354 s of visible output): the host stopped sending
  // mid-response. Not overload, so it must not read "overloaded, retry in a
  // few seconds"; checked before BUSY_PATTERN, which matches "Timeout".
  // "Stream ended before a terminal response event" (prod 2026-12-11,
  // OpenRouter grok-4.7, 5-36 s into the answer): the upstream stream closed
  // before its completion event, same class.
  if (
    /\bupstream (?:connection closed|closed the connection)\b|\bmodel stopped responding\b|\bstream (?:interrupted|stalled)\b|\bpeer closed connection\b|\bstream ended without a finish (?:reason|chunk)\b|\bstream ended before a terminal response event\b|\brouter_restarting\b/i.test(
      providerErrorText,
    )
  ) {
    return "errors.upstreamConnectionClosed";
  }
  if (httpFailure) {
    return "errors.providerBusy";
  }
  if (BUSY_PATTERN.test(providerErrorText)) {
    return "errors.providerBusy";
  }
  return null;
}
