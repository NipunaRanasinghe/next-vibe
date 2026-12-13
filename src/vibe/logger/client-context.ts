/**
 * Browser context attached to every client error report.
 *
 * Kept free of React and server imports so the client logger, the global
 * window error listeners and the error boundaries can all share it.
 * No PII: paths are sanitized (ids/tokens -> ":id"), no query string, no
 * referrer, no user input.
 */

import { rootHasClass } from "next-vibe/ui/lib/css-vars";
import { getVisibilityState } from "next-vibe/ui/lib/dom";
import { getCurrentPathname } from "next-vibe/ui/lib/location";
import { getUserAgent, isOnline } from "next-vibe/ui/lib/media";
import { getViewportLabel } from "next-vibe/ui/lib/screen";

import {
  identifyBrowserAutomation,
  sanitizeRoutePath,
} from "./request-diagnostics";

export {
  identifyBrowserAutomation,
  sanitizeRoutePath,
  userAgentFamily,
} from "./request-diagnostics";

export type ClientReportPlatform = "web" | "native" | "server";

export function detectClientPlatform(): ClientReportPlatform {
  if (typeof document !== "undefined") {
    return "web";
  }
  return getUserAgent() === "React Native" ? "native" : "server";
}

/** Current sanitized route, or null outside a browser. */
export function getClientRoute(): string | null {
  if (detectClientPlatform() !== "web") {
    return null;
  }
  return sanitizeRoutePath(getCurrentPathname());
}

/**
 * Context fields every client report carries. Values are primitives so they
 * pass the client-log endpoint's metadata schema untouched.
 */
export function getClientReportContext(): Record<
  string,
  string | number | boolean | null
> {
  const platform = detectClientPlatform();
  if (platform !== "web") {
    return { platform };
  }
  const userAgent = getUserAgent();
  return {
    platform,
    route: getClientRoute(),
    userAgent: userAgent.slice(0, 300),
    browserAutomation: identifyBrowserAutomation(userAgent),
    viewport: getViewportLabel(),
    online: isOnline(),
    visibility: getVisibilityState(),
    // Google Translate & co. rewrite React's DOM -> insertBefore/removeChild errors
    pageTranslated:
      rootHasClass("translated-ltr") || rootHasClass("translated-rtl"),
  };
}

/**
 * Errors already sent by a boundary/handler. React re-throws boundary errors
 * in dev and an uncaught one also fires window "error"; without this the
 * same crash would be reported twice from two places.
 */
const reportedErrors = new WeakSet<Error>();

// Link the native failure to the placeholder committed by its React handler.
const markdownImageFallbacks = new WeakMap<Event, HTMLSpanElement>();
const externalImageFallbacks = new WeakMap<Event, HTMLElement>();
const externalImageFallbacksSeenVisible = new WeakSet<Event>();
/**
 * The same fallback keyed by the failed `<img>` and its failed URL. next/image
 * re-sets `src` after hydration to replay an error React missed, so its
 * handler sees a second event: the window listener's first event is never the
 * recorded one (prod 3A6zoO 12-09: LaunchNest badge swapped to its copy, the
 * pre-hydration failure still reported). Only the URL that failed counts, so a
 * failing self-hosted copy on the same element stays a warning.
 */
const externalImageFallbacksByElement = new WeakMap<
  EventTarget,
  {
    fallback: HTMLElement;
    failedUrls: Set<string>;
    visibleFallbackUrls: Set<string>;
  }
>();

function failedImageUrl(failure: Event): string | null {
  const target = failure.target;
  return typeof HTMLImageElement !== "undefined" &&
    target instanceof HTMLImageElement
    ? target.currentSrc || target.src || null
    : null;
}

function isVisibleFallbackElement(element: HTMLElement | undefined): boolean {
  return Boolean(
    element?.isConnected &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility === "visible",
  );
}

export function recordMarkdownImageFallback(
  failure: Event,
  placeholder: HTMLSpanElement,
): void {
  markdownImageFallbacks.set(failure, placeholder);
}

export function hasVisibleMarkdownImageFallback(failure: Event): boolean {
  return isVisibleFallbackElement(markdownImageFallbacks.get(failure));
}

/**
 * `failedUrl`: the URL that failed, read when the error fired. Pass it when
 * the handler swaps `src` before recording (the target already shows the
 * fallback URL then).
 */
export function recordExternalImageFallback(
  failure: Event,
  fallback: HTMLElement,
  failedUrl: string | null = failedImageUrl(failure),
): void {
  externalImageFallbacks.set(failure, fallback);
  const visible = isVisibleFallbackElement(fallback);
  if (visible) {
    externalImageFallbacksSeenVisible.add(failure);
  }
  const target = failure.target;
  if (!target || !failedUrl) {
    return;
  }
  const entry = externalImageFallbacksByElement.get(target);
  if (entry) {
    entry.fallback = fallback;
    entry.failedUrls.add(failedUrl);
    if (visible) {
      entry.visibleFallbackUrls.add(failedUrl);
    }
    return;
  }
  externalImageFallbacksByElement.set(target, {
    fallback,
    failedUrls: new Set([failedUrl]),
    visibleFallbackUrls: new Set(visible ? [failedUrl] : []),
  });
}

/** `failedUrl`: the URL the window listener saw fail on `failure.target`. */
export function hasVisibleExternalImageFallback(
  failure: Event,
  failedUrl: string | null = null,
): boolean {
  if (isVisibleFallbackElement(externalImageFallbacks.get(failure))) {
    return true;
  }
  const target = failure.target;
  const entry = target ? externalImageFallbacksByElement.get(target) : null;
  return Boolean(
    entry &&
    failedUrl !== null &&
    entry.failedUrls.has(failedUrl) &&
    isVisibleFallbackElement(entry.fallback),
  );
}

/**
 * Why a failed external image did or did not count as a handled fallback, for
 * the warning when it did not (prod 02ea289c 12-11: LaunchNest badge swapped
 * to its copy and the copy decoded, still a warning; the row could not tell
 * whether the swap was never recorded, recorded for another URL, or recorded
 * with a wrapper that had no layout box).
 */
export function describeExternalImageFallback(
  failure: Event,
  failedUrl: string | null,
): string {
  const byEvent = externalImageFallbacks.get(failure);
  const target = failure.target;
  const entry = target ? externalImageFallbacksByElement.get(target) : null;
  const fallback = byEvent ?? entry?.fallback;
  if (!fallback) {
    return "not-recorded";
  }
  if (!byEvent && (failedUrl === null || !entry?.failedUrls.has(failedUrl))) {
    return `recorded-for-other-url:${entry?.failedUrls.size ?? 0}`;
  }
  if (!fallback.isConnected) {
    const wasVisible =
      externalImageFallbacksSeenVisible.has(failure) ||
      (failedUrl !== null &&
        entry?.visibleFallbackUrls.has(failedUrl) === true);
    return wasVisible ? "fallback-detached-after-visible" : "fallback-detached";
  }
  if (fallback.getClientRects().length === 0) {
    return "fallback-without-layout-box";
  }
  const visibility = getComputedStyle(fallback).visibility;
  return visibility === "visible" ? "visible" : `fallback-${visibility}`;
}

/** A thrown value as engines deliver it, whatever the static type says. */
export type ThrownValue =
  | Error
  | string
  | number
  | boolean
  | bigint
  | symbol
  | null
  | undefined;

/**
 * Turn a thrown primitive into an Error so reporters can read message/stack.
 * React and DOM handlers type caught values as Error, but engines throw
 * primitives too: Firefox raises the bare string "out of memory" on OOM.
 */
export function toThrownError(thrown: ThrownValue): Error {
  if (typeof thrown === "object" && thrown !== null) {
    return thrown;
  }
  const error = new Error(String(thrown));
  error.name = `Thrown${typeof thrown === "string" ? "String" : "Primitive"}`;
  return error;
}

/** Returns true the first time it sees `error`, false on every repeat. */
export function claimErrorReport(error: ThrownValue): boolean {
  // A WeakSet rejects primitives (prod 8pMEIh 12-08: Firefox threw the string
  // "out of memory", `add` raised a TypeError inside componentDidCatch and
  // the boundary crashed instead of showing its fallback). Primitives cannot
  // be deduped by identity; report each.
  if (typeof error !== "object" || error === null) {
    return true;
  }
  if (reportedErrors.has(error)) {
    return false;
  }
  reportedErrors.add(error);
  return true;
}
