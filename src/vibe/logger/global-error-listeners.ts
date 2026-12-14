/**
 * Global browser error capture: anything that escapes every try/catch and
 * error boundary (event handlers, timers, promise chains, failed resource
 * loads, CSP blocks) is reported to the error log. Installed once per page
 * by LoggerProvider. Client-only; a no-op outside a browser.
 */

import {
  addDocumentListener,
  addWindowListener,
  getReadyState,
  getVisibilityState,
  querySelector,
} from "next-vibe/ui/lib/dom";
import { getDomEnvironmentHints } from "next-vibe/ui/lib/dom-mutation-guard";
import {
  getCurrentOrigin,
  getCurrentPathname,
  getCurrentUrl,
} from "next-vibe/ui/lib/location";
import {
  getLanguage,
  getMaxTouchPoints,
  getUserActivation,
  getUserAgent,
  isOnline,
} from "next-vibe/ui/lib/media";
import { onNextNetworkReachable } from "next-vibe/unified-ui/hooks/network-reachable";

import { takeClientEnvPlaceholderLeaks } from "../env/define-env-client";
import {
  EDGE_REQUEST_TIMING_METRIC,
  readEdgeRequestId,
} from "../realtime/core/proxy-timing";
import { attachmentTargetTag } from "./attachment-target";
import {
  exceptionStackShape,
  isExtensionOnlyExceptionStack,
  isHostInjectedAnonymousExceptionStack,
} from "./browser-exception-stack";
import {
  isResizeObserverLoopMessage,
  isSettledResizeObserverDelivery,
  isStableResizeObserverRepeat,
  observeResizeObserverDelivery,
} from "./browser-resize-observer";
import {
  observeApplicationScriptFailure,
  recordApplicationScriptElementLoad,
  recordApplicationScriptPolicyBlock,
} from "./browser-script-load";
import {
  browserRequestAbortEvidence,
  browserTransportComparison,
  nearbyBrowserTransportFailure,
  recordApplicationScriptFailure,
  routeRenderTransportEvidence,
} from "./browser-transport-evidence";
import { chunkRetryFor } from "./chunk-load-retry";
import {
  buildSkewedBundleAsset,
  claimScriptFailureForPendingReload,
  currentBuildId,
  handleChunkLoadFailure,
  isChunkLoadError,
  observeChunkReloadOutcome,
} from "./chunk-reload";
import {
  claimErrorReport,
  describeExternalImageFallback,
  hasVisibleExternalImageFallback,
  hasVisibleMarkdownImageFallback,
  identifyBrowserAutomation,
} from "./client-context";
import type { ErrorSourceInput, ErrorSourceResult } from "./error-source";
import {
  browserExtensionFailureKind,
  classifyErrorSource,
  errorSourceTag,
  isChromeIosTranslationMessage,
  isForeignErrorSource,
  scriptProxyFromFrame,
  serverRenderErrorEvidence,
} from "./error-source";
import {
  hydrationMismatchKind,
  isHydrationTextMismatch,
  locateHydrationMismatch,
  readHydrationClientEnvironment,
} from "./hydration-mismatch-evidence";
import { OperationalOutcome } from "./operational-outcomes";
import {
  reactHeadRemovalMetadata,
  renderLoopMetadata,
} from "./render-loop-monitor";
import {
  describeUrl,
  executingScriptEvidence,
  isApplicationBundlePath,
  isGoogleTranslateStylesheet,
  navigationTimingEvidence,
  resourceSourceKind,
  resourceTiming,
  scriptLocationEvidence,
  transferredResourceAfter,
  urlExtension,
} from "./resource-diagnostics";
import type { EndpointLogger } from "./types";

declare global {
  var __vibeGlobalErrorListeners: EndpointLogger | undefined;
}

export type NonErrorRejectionReason =
  | string
  | number
  | boolean
  | null
  | undefined
  | Record<string, string | number | boolean | null | undefined>;

export interface NonErrorRejectionDetails {
  summary: string;
  reasonType: string;
  reasonClass: string | null;
  reasonName: string | null;
  reasonEventType: string | null;
  reasonCode: string | number | null;
  reasonKeys: string | null;
  reasonStack: string | null;
  capturedBy: "Coupert" | null;
}

function readOwnStringProp(
  target: Record<string, string | number | boolean | null | undefined>,
  key: string,
): string | null {
  try {
    const value = Reflect.get(target, key);
    return typeof value === "string" && value.trim().length > 0
      ? value.trim()
      : null;
  } catch {
    return null;
  }
}

function readOwnCodeProp(
  target: Record<string, string | number | boolean | null | undefined>,
): string | number | null {
  try {
    const value = Reflect.get(target, "code");
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim().slice(0, 64);
    }
    return null;
  } catch {
    return null;
  }
}

function readReasonClass(
  target: Record<string, string | number | boolean | null | undefined>,
): string | null {
  try {
    const tag = Object.prototype.toString.call(target);
    const match = /^\[object ([^\]]+)\]$/.exec(tag);
    if (match?.[1] && match[1] !== "Object") {
      return match[1].slice(0, 64);
    }
    const ctor = (target as { constructor?: { name?: string } }).constructor;
    if (typeof ctor?.name === "string" && ctor.name.length > 0) {
      return ctor.name.slice(0, 64);
    }
    return match?.[1]?.slice(0, 64) ?? null;
  } catch {
    return null;
  }
}

/**
 * Extract privacy-safe diagnostic details from a non-Error promise rejection.
 * WebKit/Safari DOMExceptions and DOM Events stringify to "{}" via JSON.stringify
 * because their descriptive properties live on prototypes or are non-enumerable.
 */
function isNotExplicitlyFalse(value: boolean | undefined): boolean {
  return value !== false;
}

export function describeNonErrorRejection(
  reason: NonErrorRejectionReason,
): NonErrorRejectionDetails {
  const reasonType = reason === null ? "null" : typeof reason;
  if (typeof reason === "string") {
    return {
      summary: reason,
      reasonType,
      reasonClass: null,
      reasonName: null,
      reasonEventType: null,
      reasonCode: null,
      reasonKeys: null,
      reasonStack: null,
      capturedBy: null,
    };
  }
  if (reason === null || typeof reason !== "object") {
    return {
      summary: String(reason),
      reasonType,
      reasonClass: null,
      reasonName: null,
      reasonEventType: null,
      reasonCode: null,
      reasonKeys: null,
      reasonStack: null,
      capturedBy: null,
    };
  }

  const reasonClass = readReasonClass(reason);
  const reasonName = readOwnStringProp(reason, "name");
  const reasonMessage = readOwnStringProp(reason, "message");
  const reasonEventType = readOwnStringProp(reason, "type");
  const reasonCode = readOwnCodeProp(reason);
  const reasonStack = readOwnStringProp(reason, "stack");

  let reasonKeys: string | null = null;
  let capturedBy: NonErrorRejectionDetails["capturedBy"] = null;
  try {
    const names = Object.getOwnPropertyNames(reason).slice(0, 10);
    if (names.length > 0) {
      reasonKeys = names.join(",");
    }
    if (
      reasonMessage === "No Listener: tabs:outgoing.message.ready" &&
      Object.hasOwn(reason, "__coupert_captured__")
    ) {
      const shape = exceptionStackShape(reasonStack, "");
      if (
        !shape.sampleCapped &&
        shape.frameCount > 0 &&
        shape.frameCount === shape.frameKinds["browser-masked"]
      ) {
        capturedBy = "Coupert";
      }
    }
  } catch {
    // Ignore exotic host objects
  }

  let jsonSummary: string | null = null;
  try {
    const serialized = JSON.stringify(reason);
    if (serialized && serialized !== "{}" && serialized !== "[]") {
      jsonSummary = serialized;
    }
  } catch {
    // Circular or non-serializable object
  }

  let summary: string;
  if (reasonMessage) {
    const prefix = reasonName ?? reasonClass;
    summary = prefix ? `${prefix}: ${reasonMessage}` : reasonMessage;
  } else if (jsonSummary) {
    summary = jsonSummary;
  } else if (reasonEventType) {
    summary = `${reasonClass ?? "Event"}(type=${reasonEventType})`;
  } else if (reasonName) {
    summary =
      reasonCode !== null ? `${reasonName} (code=${reasonCode})` : reasonName;
  } else if (reasonClass && reasonClass !== "Object") {
    summary =
      reasonCode !== null
        ? `[${reasonClass} code=${reasonCode}]`
        : `[${reasonClass}]`;
  } else if (reasonKeys) {
    summary = `{keys:${reasonKeys}}`;
  } else {
    summary = "{}";
  }

  return {
    summary: summary.slice(0, 300),
    reasonType,
    reasonClass,
    reasonName,
    reasonEventType,
    reasonCode,
    reasonKeys,
    reasonStack,
    capturedBy,
  };
}

/**
 * The browser extension that threw, when the top stack frame is extension
 * code (chrome-extension://<id>/...): not our bundle, the fix (if any) is a
 * guard on our side against what the extension injects. null = our code or
 * unknown.
 */
function extensionOrigin(stack: string | undefined): string | null {
  const match =
    /((?:chrome|moz|safari|safari-web|ms-browser)-extension:\/\/[^/\s)]+)/.exec(
      stack ?? "",
    );
  return match?.[1] ?? null;
}

let chromeIosTranslateFrameSeen = false;

function chromeIosGoogleTranslateFrame(
  message: string,
  userAgent: string,
): ErrorSourceInput["chromeIosGoogleTranslateFrame"] {
  if (
    !isChromeIosTranslationMessage(message) ||
    !/\bCriOS\//i.test(userAgent) ||
    !/\b(?:iPhone|iPad|iPod)\b/i.test(userAgent)
  ) {
    return undefined;
  }
  if (
    getDomEnvironmentHints()
      .extensionMarkers.split(",")
      .includes("googleTranslateFrame")
  ) {
    chromeIosTranslateFrameSeen = true;
    return "present";
  }
  return chromeIosTranslateFrameSeen ? "seen-on-document" : undefined;
}

/**
 * Where an uncaught error came from (our bundle, an extension, a script an
 * in-app browser injected, ...). Never used to drop a report: it tags the
 * message and metadata, and the server groups foreign classes across routes.
 */
function attributeErrorSource(input: {
  message: string;
  filename?: string;
  lineno?: number;
  stack?: string;
}): ErrorSourceResult {
  const userAgent = getUserAgent();
  return classifyErrorSource({
    ...input,
    pageOrigin: getCurrentOrigin(),
    pageUrl: getCurrentUrl(),
    iosBrave: isIosBraveWebKit(userAgent, getMaxTouchPoints()),
    iosGlassiu:
      /\bGlassiu\/\d/i.test(userAgent) &&
      /\b(?:iPhone|iPad|iPod)\b/i.test(userAgent),
    xIosEmbeddedBrowser: /\bTwitter for iPhone\//i.test(userAgent),
    chromeIosGoogleTranslateFrame: chromeIosGoogleTranslateFrame(
      input.message,
      userAgent,
    ),
  });
}

function readExceptionStackShape(
  stack: string | null | undefined,
): ReturnType<typeof exceptionStackShape> {
  return exceptionStackShape(stack, getCurrentOrigin(), [
    getCurrentUrl(),
    performance.getEntriesByType("navigation")[0]?.name,
  ]);
}

/**
 * How often each foreign error class (injected global, extension, opaque
 * script) fired on this document. Brave/Firefox for iOS re-run their page
 * scripts on every URL change, so one tab can repeat the same injected
 * error dozens of times: the per-page count and page age tell one looping
 * tab apart from many users. Not part of the fingerprint.
 */
const foreignErrorHistory = new Map<
  string,
  { occurrence: number; path: string | null; ageMs: number | null }
>();
const recentForeignSources = new Map<
  string,
  { seenAt: number; path: string | null }
>();
const FOREIGN_SOURCE_WINDOW_MS = 10_000;
const FOREIGN_SOURCE_SAMPLE_LIMIT = 6;

export function foreignPageEvidence(
  source: ErrorSourceResult,
  opaqueErrorHint: string | null,
  path: string | null,
): {
  pageOccurrence: number;
  pageAgeMs: number | null;
  foreignRepeatDetail: {
    pathChanged: boolean | null;
    previousOccurrenceAgeMs: number | null;
  };
  nearbyForeignSources: string | null;
  nearbyForeignSourceDetail: {
    source: string;
    ageMs: number;
    samePath: boolean | null;
  }[];
  foreignDocumentState: {
    readyState: DocumentReadyState | null;
    firstContentfulPaintMs: number | null;
    hasBeenActive: boolean | null;
    activationInProgress: boolean | null;
  };
} | null {
  if (!isForeignErrorSource(source.errorSource)) {
    return null;
  }
  const key = [
    source.errorSource,
    source.injectedGlobal ?? source.extensionName ?? source.extensionScheme,
    opaqueErrorHint,
  ].join("|");
  const previous = foreignErrorHistory.get(key);
  const previousAgeMs = previous?.ageMs ?? null;
  const pageOccurrence = (previous?.occurrence ?? 0) + 1;
  const pageAgeMs =
    typeof performance === "undefined" ? null : Math.round(performance.now());
  const label = source.injectedGlobal ?? source.errorSource;
  const nearbyForeignSourceDetail: {
    source: string;
    ageMs: number;
    samePath: boolean | null;
  }[] = [];
  if (pageAgeMs !== null) {
    for (const [name, sample] of recentForeignSources) {
      const ageMs = pageAgeMs - sample.seenAt;
      if (ageMs > FOREIGN_SOURCE_WINDOW_MS) {
        recentForeignSources.delete(name);
      } else if (name !== label) {
        nearbyForeignSourceDetail.push({
          source: name,
          ageMs,
          samePath:
            path !== null && sample.path !== null ? path === sample.path : null,
        });
      }
    }
    recentForeignSources.delete(label);
    recentForeignSources.set(label, { seenAt: pageAgeMs, path });
    if (recentForeignSources.size > FOREIGN_SOURCE_SAMPLE_LIMIT) {
      const oldest = recentForeignSources.keys().next().value;
      if (oldest !== undefined) {
        recentForeignSources.delete(oldest);
      }
    }
  }
  foreignErrorHistory.set(key, {
    occurrence: pageOccurrence,
    path,
    ageMs: pageAgeMs,
  });
  const activation = getUserActivation();
  const firstPaint = globalThis.performance
    ?.getEntriesByName("first-contentful-paint", "paint")
    .at(0);
  return {
    pageOccurrence,
    pageAgeMs,
    foreignRepeatDetail: {
      pathChanged: previous?.path && path ? previous.path !== path : null,
      previousOccurrenceAgeMs:
        pageAgeMs !== null && previousAgeMs !== null
          ? pageAgeMs - previousAgeMs
          : null,
    },
    nearbyForeignSources:
      nearbyForeignSourceDetail.map(({ source: name }) => name).join(",") ||
      null,
    nearbyForeignSourceDetail,
    foreignDocumentState: {
      readyState: typeof document === "undefined" ? null : getReadyState(),
      firstContentfulPaintMs: firstPaint
        ? Math.round(firstPaint.startTime)
        : null,
      hasBeenActive: activation.hasBeenActive,
      activationInProgress: activation.isActive,
    },
  };
}

/** Count frame origins and repetition after the browser has redacted a stack. */
export function browserStackEvidence(stack: string | undefined): {
  applicationFrames: number;
  extensionFrames: number;
  nativeFrames: number;
  otherFrames: number;
  longestRepeatedFrame: number;
} {
  const evidence = {
    applicationFrames: 0,
    extensionFrames: 0,
    nativeFrames: 0,
    otherFrames: 0,
    longestRepeatedFrame: 0,
  };
  const frames = new Map<string, number>();
  for (const line of stack?.split("\n").slice(0, 64) ?? []) {
    const frame = line.trim();
    if (
      !frame.startsWith("at ") &&
      !/@(?:\S+:\d+|\[native code\])/.test(frame)
    ) {
      continue;
    }
    if (extensionOrigin(frame)) {
      evidence.extensionFrames++;
    } else if (frame.includes("/_next/static/")) {
      evidence.applicationFrames++;
    } else if (/\[native code\]|\(native\)|<anonymous>/.test(frame)) {
      evidence.nativeFrames++;
    } else {
      evidence.otherFrames++;
    }
    const count = (frames.get(frame) ?? 0) + 1;
    frames.set(frame, count);
    evidence.longestRepeatedFrame = Math.max(
      evidence.longestRepeatedFrame,
      count,
    );
  }
  return evidence;
}

function recordExtensionException(
  logger: EndpointLogger,
  source: "window.onerror" | "unhandledrejection",
  attributed: ErrorSourceResult,
  message: string,
  stack: string | null | undefined,
  filename?: string,
): boolean {
  if (
    attributed.errorSource !== "browser-extension" ||
    !attributed.extensionOrigin ||
    (filename && !filename.startsWith(`${attributed.extensionOrigin}/`)) ||
    !isExtensionOnlyExceptionStack(stack)
  ) {
    return false;
  }

  logger.info(OperationalOutcome.EXTENSION_EXCEPTION, {
    source,
    extensionName: attributed.extensionName,
    extensionScheme: attributed.extensionScheme,
    extensionFailureKind: browserExtensionFailureKind(message),
  });
  return true;
}

const BRAVE_WALLET_INJECTION_MESSAGES: ReadonlySet<string> = new Set([
  "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
  "undefined is not an object (evaluating 'window.ethereum.emit')",
]);

export function isBraveWalletInjectionException(params: {
  isTrusted: boolean;
  fromDocument: boolean;
  lineno: number;
  colno: number;
  filename: string;
  errorName: string;
  errorMessage: string;
  errorStack: string | undefined;
  userAgent: string;
  maxTouchPoints: number;
}): boolean {
  // Brave's iOS native wallet helper evaluates standalone `window.ethereum.*`
  // snippets at column 16 even when provider injection was skipped
  // (brave/brave-browser#58670; prod N2JigZK0TxOy_mES: `.selectedAddress = undefined`
  // and `.emit`).
  return (
    params.isTrusted &&
    params.fromDocument &&
    params.lineno === 1 &&
    params.colno === 16 &&
    params.errorName === "TypeError" &&
    BRAVE_WALLET_INJECTION_MESSAGES.has(params.errorMessage) &&
    params.errorStack?.trim() === `global code@${params.filename}:1:16` &&
    isIosBraveWebKit(params.userAgent, params.maxTouchPoints)
  );
}

export function isHostWebViewBridgeException(params: {
  isTrusted: boolean;
  fromDocument: boolean;
  errorName: string;
  attributed: ErrorSourceResult;
  stack: string | null | undefined;
  documentUrls: readonly (string | undefined)[];
}): boolean {
  // Mobile in-app WebViews (HiBrowser/UWS, WKWebView hosts) evaluate injected
  // scripts referencing WebViewJavascriptBridge before the native bridge is
  // attached. Keep any error that touches an app/script/extension frame.
  return (
    params.isTrusted &&
    params.fromDocument &&
    params.errorName === "ReferenceError" &&
    params.attributed.errorSource === "injected-global" &&
    params.attributed.injectedGlobal === "WebViewJavascriptBridge" &&
    isHostInjectedAnonymousExceptionStack(params.stack, params.documentUrls)
  );
}

/**
 * Browser page translation (Chrome translate, Google Translate) walks the DOM
 * with mutually recursive injected functions and overflows the stack on deep
 * pages. Prod 2026-12-09 14:31-14:32, four reports from one translated iPhone
 * tab: RangeError, 64 frames, all in the document (inline injected script),
 * zero frames in our bundles, period-2 repetition, pageTranslated + <font>
 * wrappers. A stack with any bundle/extension frame is never matched.
 */
export function isBrowserTranslatorRecursionException(params: {
  isTrusted: boolean;
  errorName: string;
  errorMessage: string;
  stack: string | undefined;
  translatedClass: boolean;
  extensionMarkers: string;
}): boolean {
  if (
    !params.isTrusted ||
    params.errorName !== "RangeError" ||
    !params.errorMessage.startsWith("Maximum call stack size exceeded") ||
    !(
      params.translatedClass ||
      params.extensionMarkers.includes("googleTranslateFrame")
    )
  ) {
    return false;
  }
  const evidence = browserStackEvidence(params.stack);
  return (
    evidence.applicationFrames === 0 &&
    evidence.extensionFrames === 0 &&
    evidence.otherFrames > 0 &&
    evidence.longestRepeatedFrame >= 10
  );
}

/**
 * React text-mismatch hydration errors (#418 text differs, #423 recoverable,
 * #425 text content) on a page the browser already translated: the translator
 * rewrites text nodes into <font> wrappers before React hydrates (prod
 * 2026-12-09: 5 of 5 #418 groups from two translated mobile tabs had
 * pageTranslated + wrappers; the 3 untranslated ones stay errors).
 */
/**
 * Page translators that rewrite text nodes in place without Chrome's
 * `translated-ltr` class or `<font>` wrappers. Prod 2026-12-11: 3 #418 groups
 * from one zh-TW Edge tab on /en-GLOBAL/threads/private/new carried
 * `msTranslator` (`_msttexthash`); the locate rows showed every chat space
 * label rewritten from 6-10 English characters to 2.
 */
const PAGE_TRANSLATOR_MARKERS: readonly string[] = [
  "googleTranslateFrame",
  "msTranslator",
  "yandexTranslate",
  "immersiveTranslate",
  "quarkTranslate",
];

/**
 * A browser page translator (Chrome/Google, Edge, Yandex, Immersive) is
 * rewriting this page: its class, `<font>` wrappers or node markers are
 * present, or `<html lang>` names another language than the path locale.
 */
export function isBrowserTranslatedPage(params: {
  translatedClass: boolean;
  fontWrapperCount: number;
  extensionMarkers: string;
  /** Current `<html lang>`. */
  htmlLang?: string | null;
  /** Current page path; its locale segment names the rendered language. */
  pathname?: string | null;
}): boolean {
  const markers = params.extensionMarkers.split(",");
  return (
    params.translatedClass ||
    params.fontWrapperCount > 0 ||
    PAGE_TRANSLATOR_MARKERS.some((marker) => markers.includes(marker)) ||
    isHtmlLangRewritten(params.htmlLang ?? null, params.pathname ?? null)
  );
}

export function isTranslatedPageHydrationMismatch(params: {
  errorMessage: string;
  translatedClass: boolean;
  fontWrapperCount: number;
  extensionMarkers: string;
  /** Current `<html lang>`. */
  htmlLang?: string | null;
  /** Current page path; its locale segment names the rendered language. */
  pathname?: string | null;
}): boolean {
  return (
    /^Minified React error #(?:418|423|425)\b/.test(params.errorMessage) &&
    isBrowserTranslatedPage(params)
  );
}

/**
 * The server renders `<html lang>` from the path's locale (en-GLOBAL -> en,
 * de-DE -> de-DE), so a different language means a translator rewrote the
 * page in place. Yandex Browser's built-in translator leaves no class, font
 * wrapper or attribute marker: prod 2026-12-09..11 (f3c7ed36, 1721d1c0 and 12
 * more rows, one YaBrowser Android tab) had every chat nav label server-only
 * while the dom-guard rows of the same tab read html lang "ru" on en-GLOBAL.
 */
export function isHtmlLangRewritten(
  htmlLang: string | null,
  pathname: string | null,
): boolean {
  const pageLanguage = /^\/([a-z]{2,3})-[A-Za-z]+(?:\/|$)/.exec(
    pathname ?? "",
  )?.[1];
  const documentLanguage = /^([a-z]{2,3})(?:-|$)/i
    .exec(htmlLang?.trim() ?? "")?.[1]
    ?.toLowerCase();
  return (
    pageLanguage !== undefined &&
    documentLanguage !== undefined &&
    documentLanguage !== pageLanguage
  );
}

/**
 * Rejections raised by the translator's injected script (Chrome for iOS):
 * the page is translated and every stack frame is an inline document frame,
 * none in our bundles or an extension (prod 2026-12-09 AP92xXZw, nvzc3544:
 * non-Error reason {message: "Na", line, column, sourceURL, stack}, hidden
 * translated iPhone tab, 3 document frames). A frame in a bundle or extension
 * is never matched.
 */
export function isTranslatorInjectedRejection(params: {
  stack: string | undefined;
  translatedClass: boolean;
  fontWrapperCount: number;
}): boolean {
  if (!params.translatedClass && params.fontWrapperCount === 0) {
    return false;
  }
  const evidence = browserStackEvidence(params.stack);
  return (
    evidence.applicationFrames === 0 &&
    evidence.extensionFrames === 0 &&
    evidence.otherFrames > 0
  );
}

export function isIosBraveOpaqueScriptError(params: {
  isTrusted: boolean;
  message: string;
  filename: string;
  lineno: number;
  colno: number;
  hasErrorObject: boolean;
  errorSource: ErrorSourceResult["errorSource"];
  opaqueDiag: Pick<
    OpaqueCrossOriginDiagnostics,
    | "opaqueErrorHint"
    | "crossOriginScripts"
    | "crossOriginScriptsWithoutCors"
    | "crossOriginIframes"
    | "isEmbeddedDocument"
  > | null;
  opaqueScriptTiming: Pick<
    OpaqueScriptTiming,
    "crossOriginScript" | "nonHttpScript"
  > | null;
  scriptElementLoads: readonly { kind: ScriptElementLoad["kind"] }[];
  executingScript: ReturnType<typeof executingScriptEvidence>;
}): boolean {
  // Brave for iOS injects native WKUserScript helpers (Shields, Wallet,
  // Playlist, Farbling) whose uncaught exceptions WebKit mutes to "Script
  // error." (filename "", line 0, col 0, error null). Same-origin app scripts
  // never mute under HTML Standard error sanitization; when zero cross-origin
  // scripts/iframes and no executing DOM <script> are present, the muted event
  // is provably from Brave's host injection.
  return (
    isHostInjectedOpaqueScriptError(params) &&
    (params.opaqueDiag?.opaqueErrorHint === "ios-brave-webkit" ||
      params.opaqueDiag?.opaqueErrorHint === "ios-opera-webkit")
  );
}

/**
 * A muted "Script error." on a page that provably runs no cross-origin
 * script: no cross-origin <script> or iframe, none in resource timing, no
 * executing DOM script, only our own bundle loaded. Same-origin scripts are
 * never muted (HTML error sanitization), so the throwing script is one the
 * browser or an extension injected outside the DOM (prod 9719fca2, 41 rows
 * 11-30..12-11, latest VivoBrowser 31 on Android 16).
 */
export function isHostInjectedOpaqueScriptError(
  params: Parameters<typeof isIosBraveOpaqueScriptError>[0],
): boolean {
  return (
    params.isTrusted &&
    !params.hasErrorObject &&
    params.message === "Script error." &&
    !params.filename &&
    params.lineno === 0 &&
    params.colno === 0 &&
    params.errorSource === "opaque-cross-origin" &&
    params.opaqueDiag !== null &&
    params.opaqueDiag.crossOriginScripts === "" &&
    params.opaqueDiag.crossOriginScriptsWithoutCors === "" &&
    params.opaqueDiag.crossOriginIframes === "" &&
    !params.opaqueDiag.isEmbeddedDocument &&
    params.opaqueScriptTiming?.crossOriginScript === null &&
    params.opaqueScriptTiming?.nonHttpScript === null &&
    params.executingScript === null &&
    params.scriptElementLoads.every(
      (load) =>
        load.kind === "application-bundle" || load.kind === "same-origin",
    )
  );
}

const GOOGLE_TRANSLATE_SCRIPT_ORIGINS: ReadonlySet<string> = new Set([
  "https://translate.google.com",
  "https://translate.googleapis.com",
]);

function areAllGoogleTranslateOrigins(origins: string): boolean {
  const parts = origins
    .split(",")
    .map((entry) => entry.trim().replace(/\/+$/, ""))
    .filter((entry) => entry.length > 0);
  return (
    parts.length > 0 &&
    parts.every((entry) => GOOGLE_TRANSLATE_SCRIPT_ORIGINS.has(entry))
  );
}

/**
 * Google Translate injects `<script src="https://translate.google.com/...">`
 * and `<script src="https://translate.googleapis.com/...">` without
 * `crossorigin`, plus `<font style="vertical-align: inherit">` wrappers.
 * When those injected scripts throw, browsers mute them to `"Script error."`
 * (prod `dakEG_-nzvpXye-m`). Match only when every cross-origin script on the
 * page is Google Translate, zero same-origin non-CORS scripts or iframes exist,
 * no DOM script is executing, and Google Translate DOM markers are present.
 */
export function isGoogleTranslateOpaqueScriptError(
  params: Omit<
    Parameters<typeof isIosBraveOpaqueScriptError>[0],
    "opaqueDiag"
  > & {
    opaqueDiag:
      | (NonNullable<
          Parameters<typeof isIosBraveOpaqueScriptError>[0]["opaqueDiag"]
        > & {
          sameOriginScriptsWithoutCors: number;
        })
      | null;
    translatedClass: boolean;
    fontWrapperCount: number;
    extensionMarkers: string;
  },
): boolean {
  return (
    params.isTrusted &&
    !params.hasErrorObject &&
    params.message === "Script error." &&
    !params.filename &&
    params.lineno === 0 &&
    params.colno === 0 &&
    params.errorSource === "opaque-cross-origin" &&
    params.opaqueDiag !== null &&
    params.opaqueDiag.sameOriginScriptsWithoutCors === 0 &&
    params.opaqueDiag.crossOriginIframes === "" &&
    !params.opaqueDiag.isEmbeddedDocument &&
    params.executingScript === null &&
    areAllGoogleTranslateOrigins(params.opaqueDiag.crossOriginScripts) &&
    areAllGoogleTranslateOrigins(
      params.opaqueDiag.crossOriginScriptsWithoutCors,
    ) &&
    (params.translatedClass ||
      params.fontWrapperCount > 0 ||
      params.extensionMarkers.includes("googleTranslateFrame"))
  );
}

const MQQ_INJECTED_ORIGIN = /^https:\/\/[a-z0-9.-]+\.qq\.com$/i;
const ANDROID_WEBVIEW_ASSET_LOADER_ORIGIN =
  "https://appassets.androidplatform.net";

/**
 * QQ Mobile Browser (`MQQBrowser/...`) injects classic cross-origin helper
 * scripts from `*.qq.com` (e.g. `https://bak.res.qq.com/`, prod
 * `dakEG_-nzvpXye-m` at `02:57:49 UTC`) without `crossorigin`. When
 * `document.currentScript` directly identifies that `*.qq.com` script as the
 * executing source of a muted `"Script error."` on MQQBrowser, count it as a
 * browser-injected exception while keeping every other origin at error level.
 */
export function isMqqBrowserInjectedOpaqueScriptError(
  params: Omit<
    Parameters<typeof isIosBraveOpaqueScriptError>[0],
    "opaqueDiag"
  > & {
    opaqueDiag:
      | (NonNullable<
          Parameters<typeof isIosBraveOpaqueScriptError>[0]["opaqueDiag"]
        > & {
          sameOriginScriptsWithoutCors: number;
        })
      | null;
    userAgent: string;
  },
): boolean {
  const origin = params.executingScript?.origin?.replace(/\/+$/, "") ?? "";
  return (
    params.isTrusted &&
    !params.hasErrorObject &&
    params.message === "Script error." &&
    !params.filename &&
    params.lineno === 0 &&
    params.colno === 0 &&
    params.errorSource === "opaque-cross-origin" &&
    /\bMQQBrowser\//i.test(params.userAgent) &&
    params.opaqueDiag !== null &&
    params.opaqueDiag.sameOriginScriptsWithoutCors === 0 &&
    params.executingScript?.kind === "cross-origin" &&
    params.executingScript.cors === "unset" &&
    MQQ_INJECTED_ORIGIN.test(origin)
  );
}

/**
 * AndroidX WebViewAssetLoader serves local host-app APK assets on the reserved
 * `https://appassets.androidplatform.net` origin. Host apps on Android WebView
 * (`; wv)`) inject classic no-CORS helper scripts from that origin (prod
 * `dakEG_-nzvpXye-m` at `03:49:50 UTC`); our site never loads scripts from
 * `appassets.androidplatform.net`. When `document.currentScript` directly
 * identifies that cross-origin script as the executing source of a muted
 * `"Script error."` on an Android WebView, count it as a host-injected
 * exception while keeping every other origin at error level.
 */
export function isAndroidWebViewAssetLoaderOpaqueScriptError(params: {
  isTrusted: boolean;
  hasErrorObject: boolean;
  message: string;
  filename: string;
  lineno: number;
  colno: number;
  errorSource: string;
  executingScript: {
    kind: string;
    cors: string;
    origin: string | null;
    applicationAsset: string | null;
  } | null;
  userAgent: string;
}): boolean {
  const origin = params.executingScript?.origin?.replace(/\/+$/, "") ?? "";
  return (
    params.isTrusted &&
    !params.hasErrorObject &&
    params.message === "Script error." &&
    !params.filename &&
    params.lineno === 0 &&
    params.colno === 0 &&
    params.errorSource === "opaque-cross-origin" &&
    /\bAndroid\b/i.test(params.userAgent) &&
    /;\s*wv\)/i.test(params.userAgent) &&
    params.executingScript?.kind === "cross-origin" &&
    params.executingScript.cors === "unset" &&
    params.executingScript.applicationAsset === null &&
    origin === ANDROID_WEBVIEW_ASSET_LOADER_ORIGIN
  );
}

/** Metadata fields + tagged message prefix for an attributed error. */
function sourceReport(
  prefix: string,
  message: string,
  source: ErrorSourceResult,
): { text: string; meta: Record<string, string | null> } {
  const tag = errorSourceTag(source);
  const scriptProxy = scriptProxyFromFrame(source.topFrameUrl);
  return {
    text: `${prefix}${tag ? ` ${tag}` : ""}: ${message}`,
    meta: {
      errorSource: source.errorSource,
      injectedGlobal: source.injectedGlobal,
      injectedBy: source.injectedBy,
      extensionScheme: source.extensionScheme,
      extensionName: source.extensionName,
      ...(source.injectedGlobal === "CONFIG" &&
      /\bTwitter for iPhone\//i.test(getUserAgent())
        ? { embeddedBrowser: "x-ios" }
        : {}),
      ...(scriptProxy ? { scriptProxy } : {}),
      ...(source.chromeIosTranslationFailure
        ? {
            chromeIosTranslationFailure: source.chromeIosTranslationFailure,
            chromeIosGoogleTranslateFrame:
              source.chromeIosGoogleTranslateFrame ?? null,
          }
        : {}),
      ...(source.errorSource === "browser-extension"
        ? {
            extensionFailureKind: browserExtensionFailureKind(message),
            extensionUrlEvidence: source.extensionUrlEvidence,
          }
        : {}),
      topFrameUrl: describeUrl(source.topFrameUrl) ?? source.extensionOrigin,
    },
  };
}

/** URL scheme of an element source ("https:", "chrome-extension:", "data:", ...). */
function resourceScheme(raw: string | null): string | null {
  if (!raw) {
    return null;
  }
  try {
    return new URL(raw, getCurrentUrl()).protocol.slice(0, 32);
  } catch {
    return "unparseable";
  }
}

/** Short CSS-ish description of an element: tag#id.class1.class2 */
function describeElement(element: HTMLElement): string {
  const id = element.id ? `#${element.id}` : "";
  const classes =
    typeof element.className === "string" && element.className.trim()
      ? `.${element.className.trim().split(/\s+/).slice(0, 3).join(".")}`
      : "";
  const parent = element.parentElement;
  const parentTag = parent ? `${parent.tagName.toLowerCase()} > ` : "";
  return `${parentTag}${element.tagName.toLowerCase()}${id}${classes}`.slice(
    0,
    160,
  );
}

/**
 * React stamps DOM nodes it renders with a `__reactFiber$<id>` key. Next
 * can load its own build assets outside that tree, so check those separately.
 */
function isReactRendered(element: Element | null): boolean {
  if (!element) {
    return false;
  }
  return Object.keys(element).some((key) => key.startsWith("__reactFiber$"));
}

/** Up to three ancestors (tag#id.class), to place a foreign element. */
function ancestorChain(element: HTMLElement): string {
  const chain: string[] = [];
  let node = element.parentElement;
  while (node && chain.length < 3) {
    chain.push(describeElement(node).split(" > ").at(-1) ?? "");
    node = node.parentElement;
  }
  return chain.join(" < ");
}

/** Delay before re-checking a failed load the browser may have cancelled. */
const RESOURCE_RECHECK_MS = 2000;

/**
 * Whether a failed load succeeded later: an image that decoded, or a later
 * successful Resource Timing entry for the same URL.
 */
function resourceRecovered(
  target: HTMLElement,
  src: string | null,
  failedAt: number | null,
): boolean {
  // A reloaded player clears its error once the metadata arrived.
  if (
    target instanceof HTMLMediaElement &&
    target.error === null &&
    target.readyState >= HTMLMediaElement.HAVE_METADATA
  ) {
    return true;
  }
  if (
    target instanceof HTMLImageElement &&
    src !== null &&
    (target.currentSrc || target.src) === src &&
    target.complete &&
    target.naturalWidth > 0
  ) {
    return true;
  }
  if (!src || failedAt === null) {
    return false;
  }
  try {
    const absolute = new URL(src, getCurrentUrl()).href;
    return performance
      .getEntriesByName(absolute, "resource")
      .some(
        (entry) =>
          typeof PerformanceResourceTiming !== "undefined" &&
          entry instanceof PerformanceResourceTiming &&
          transferredResourceAfter(entry, failedAt),
      );
  } catch {
    return false;
  }
}

/** The original file behind a next/image URL (`/_next/image?url=...`). */
function nextImageSource(raw: string | null | undefined): string | null {
  if (!raw || !raw.includes("/_next/image")) {
    return null;
  }
  try {
    const inner = new URL(raw, getCurrentUrl()).searchParams.get("url");
    return inner ? describeUrl(inner) : null;
  } catch {
    return null;
  }
}

/**
 * A resource error interrupted by `pagehide` with no HTTP response (status 0,
 * never-sent, or no-request-start/unavailable timing) means the browser aborted
 * in-flight subresources because the user navigated away or closed the tab.
 */
export function isPagehideCancelledResource(details: {
  responseSource: string | null;
  responseStatus: number | null;
  resourceTimingPhase: string;
}): boolean {
  return (
    details.responseSource === "never-sent" ||
    details.responseStatus === 0 ||
    (details.responseStatus === null &&
      (details.resourceTimingPhase === "no-request-start" ||
        details.resourceTimingPhase === "unavailable" ||
        details.resourceTimingPhase === "cross-origin-timing-hidden"))
  );
}

/**
 * True when a user-entered Studio preview `<img>` failed and rendered its
 * visible `role="alert"` fallback: cross-origin broken links, or same-origin
 * 404s (e.g. a deleted/mistyped URL pasted or reused in the input). Keeps
 * same-origin 5xx, auth, and transport failures at warning level.
 */
export function isHandledExternalImagePreviewFallback(details: {
  resource: string | null;
  resourceSourceKind?: string | null;
  responseStatus: number | null;
  hasVisibleFallback: boolean;
}): boolean {
  if (!details.hasVisibleFallback || details.resource === null) {
    return false;
  }
  if (!details.resource.startsWith("/") || details.responseStatus === 404) {
    return true;
  }
  // A user can paste a full same-origin page URL (e.g. `https://example.com/track`)
  // into a Studio media-URL preview input. The component renders its visible
  // alert fallback; keep API/storage/static asset paths and 5xx at warn level.
  return (
    details.resourceSourceKind === "absolute" &&
    !details.resource.startsWith("/api/") &&
    !details.resource.startsWith("/images/") &&
    !details.resource.startsWith("/_next/") &&
    (details.responseStatus === null || details.responseStatus < 500)
  );
}

/**
 * Headless crawlers and text-to-speech readers (Google-Read-Aloud, HubSpot
 * Crawler) execute page scripts cleanly while suppressing `<img>` downloads
 * before request start. Count those skipped image fetches only when the page
 * loaded other assets cleanly from our edge with zero HTTP errors.
 */
export function isCrawlerSkippedImageResource(details: {
  tag: string;
  browserAutomation: string | null;
  responseSource: string | null;
  responseStatus: number | null;
  resourceTimingPhase: string;
  nearbyAssetResponses?: number | null;
  nearbyAssetHttpErrors?: number | null;
}): boolean {
  return (
    details.tag === "img" &&
    details.browserAutomation !== null &&
    details.responseSource === "never-sent" &&
    details.responseStatus === 0 &&
    details.resourceTimingPhase === "no-request-start" &&
    (details.nearbyAssetResponses ?? 0) > 0 &&
    (details.nearbyAssetHttpErrors ?? 0) === 0
  );
}

/**
 * A same-origin asset answered 429 by a proxy in the visitor's own network,
 * not by us: everything our edge answers carries the vibe-edge Server-Timing
 * (node and request id), and the browser exposes it for same-origin loads.
 * Prod 2026-12-11 11:09 (qZ_oM_o5, awNADNEF and 8 more): an `envoy` proxy
 * rate-limited every footer badge of one tab; its API calls got the same
 * empty 429 with `server: envoy`.
 */
export function isForeignProxyRateLimitedResource(details: {
  resourceOrigin: string | null;
  responseStatus: number | null;
  resourceTimingPhase: string;
  edgeTimingNode: string | null;
  edgeRequestId: string | null;
  proxyTimingStage: string | null;
}): boolean {
  return (
    details.resourceOrigin === "same-origin" &&
    details.responseStatus === 429 &&
    details.resourceTimingPhase === "response" &&
    details.edgeTimingNode === null &&
    details.edgeRequestId === null &&
    details.proxyTimingStage === null
  );
}

/**
 * Browser extensions and ad blockers (e.g. Adblock 360 injecting
 * `filtering.adblock360.com/config/...` into `<head>`, or an extension
 * injecting `<link rel="stylesheet" href="chrome-extension://...">`, prod
 * `1rX3uRnia1rh14_t`) insert foreign elements that our app never creates.
 * Count their failed loads separately while keeping every same-origin,
 * React-rendered, application-bundle, or HTTP(S) `<link>` failure at warning.
 */
export function isForeignCrossOriginScriptResource(details: {
  tag: string;
  applicationBundle: boolean;
  foreignElement: boolean;
  resourceOrigin: string | null;
  resourceExtensionOrigin: string | null;
}): boolean {
  return (
    !details.applicationBundle &&
    details.foreignElement &&
    ((details.tag === "script" &&
      (details.resourceOrigin === "cross-origin" ||
        details.resourceExtensionOrigin !== null)) ||
      (details.tag === "link" && details.resourceExtensionOrigin !== null))
  );
}

/**
 * An `<img>` our app never rendered (not React-created, not a bundle asset)
 * with an empty or missing src: the browser resolves it to the page URL and
 * fires error without sending a request. The element belongs to whatever
 * injected it (prod p60Y8g 2026-12-08: an extension's `div.ap-sbi >
 * img.ap-sbi-img-thumb` sidebar thumb). Any image with a real source, or one
 * React rendered, keeps the warning.
 */
export function isForeignSourcelessImage(details: {
  tag: string;
  applicationBundle: boolean;
  foreignElement: boolean;
  resourceSourceKind: string;
}): boolean {
  return (
    details.tag === "img" &&
    !details.applicationBundle &&
    details.foreignElement &&
    (details.resourceSourceKind === "empty" ||
      details.resourceSourceKind === "missing")
  );
}

/**
 * A same-origin image whose request got no answer at all while the tab was
 * hidden: the browser or the device cut the network for the background page
 * (prod 2026-12-10 OFwxBf: an Android Chrome tab, hidden, every footer badge
 * failed after 52 s with request never sent and five other assets also at
 * status 0). Browsers never retry a failed `<img>`, so the page would show
 * broken images once the user returns. The listener loads it once more when
 * the tab is visible again and reports the outcome of that retry.
 */
export function isHiddenUnansweredSameOriginImage(details: {
  tag: string;
  visibilityAtFailure: DocumentVisibilityState | null;
  resourceOrigin: string | null;
  responseSource: string | null;
  responseStatus: number | null;
}): boolean {
  return (
    details.tag === "img" &&
    details.visibilityAtFailure === "hidden" &&
    details.resourceOrigin === "same-origin" &&
    (details.responseSource === "never-sent" ||
      details.responseSource === null) &&
    (details.responseStatus === 0 || details.responseStatus === null)
  );
}

/**
 * Mobile browsers (e.g. Android Chrome) can abort a slow same-origin image
 * body mid-transfer when the tab goes hidden, firing `<img>` error after HTTP
 * 200 from our edge even though the asset and page are healthy (prod
 * `q-kQTvQms1zSwVHO`). Defer rechecking until the tab returns visible so
 * components like `ImageLogo` can retry cleanly; keep visible failures,
 * non-200 HTTP errors, and unrecovered visible retries at warning level.
 */
export function isHiddenAbortedEdgeImage(details: {
  tag: string;
  visibilityAtFailure: DocumentVisibilityState | null;
  resourceOrigin: string | null;
  responseSource: string | null;
  responseStatus: number | null;
  responseMediaType: string | null;
  nearbyAssetEdgeTransfers?: number | null;
  nearbyAssetHttpErrors?: number | null;
}): boolean {
  return (
    details.tag === "img" &&
    details.visibilityAtFailure === "hidden" &&
    details.resourceOrigin === "same-origin" &&
    details.responseSource === "edge" &&
    details.responseStatus === 200 &&
    details.responseMediaType === "image" &&
    (details.nearbyAssetEdgeTransfers ?? 0) > 0 &&
    details.nearbyAssetHttpErrors === 0
  );
}

/**
 * One of our own images or media files (same origin, not a bundle asset) whose
 * load got no HTTP answer at all. Browsers never retry a failed `<img>` or
 * `<audio>`: the page keeps a broken image or a dead player. Prod 12-07..10:
 * a footer badge lost together with an API call on a visible tab (IgBex9hS,
 * network drop), three Studio audio players whose requests never left the
 * browser (GiHDX-Pz). The listener loads such a file once more and reports
 * the outcome of that retry; HTTP errors are answers and are never retried.
 */
export function isRetryableUnansweredSameOriginMedia(details: {
  tag: string;
  applicationBundle: boolean;
  resourceOrigin: string | null;
  resourceSourceKind: string;
  responseSource: string | null;
  responseStatus: number | null;
}): boolean {
  return (
    (details.tag === "img" ||
      details.tag === "audio" ||
      details.tag === "video") &&
    !details.applicationBundle &&
    details.resourceOrigin === "same-origin" &&
    details.resourceSourceKind !== "empty" &&
    details.resourceSourceKind !== "missing" &&
    (details.responseSource === "never-sent" ||
      details.responseSource === null) &&
    (details.responseStatus === 0 || details.responseStatus === null)
  );
}

/**
 * On a hidden document (e.g. mobile in-app WebView background tab, prod
 * 3A6zoOu_8NZ8t4sE), a cross-origin badge fallback swapped onto the same
 * `<img>` can load and decode cleanly (`complete && naturalWidth > 0`) while
 * the hidden wrapper has zero layout boxes (`fallback-without-layout-box`).
 * Require all four proofs so visible collapsed fallbacks and undecoded swaps
 * keep warning.
 */
export function isHiddenDecodedExternalImageFallback(params: {
  completed: boolean;
  visibilityAtFailure: DocumentVisibilityState | null;
  visibilityAtRecheck: DocumentVisibilityState | null;
  imageHadLayoutBox: boolean;
  imageConnected: boolean;
  imageSourceChanged: boolean;
  imageDecoded: boolean;
  externalImageFallback: string;
}): boolean {
  return (
    params.completed &&
    params.visibilityAtFailure === "hidden" &&
    !params.imageHadLayoutBox &&
    params.imageConnected &&
    params.imageSourceChanged &&
    params.imageDecoded &&
    params.externalImageFallback === "fallback-without-layout-box"
  );
}

/** A public badge received edge headers but the browser could not load its body. */
export function isRetryableEdgeBadgeBody(details: {
  tag: string;
  resource: string | null;
  resourceOrigin: string | null;
  responseSource: string | null;
  responseStatus: number | null;
  responseMediaType: string | null;
  responseReadMs: number | null;
  resourceTimingCandidateCount: number | null;
  foreignElement: boolean;
  imageUsesSrcset: boolean | null;
  visibilityAtFailure: DocumentVisibilityState | null;
}): boolean {
  return (
    details.tag === "img" &&
    details.resource?.startsWith("/images/badges/") === true &&
    details.resourceOrigin === "same-origin" &&
    details.responseSource === "edge" &&
    details.responseStatus === 200 &&
    (details.responseMediaType === "image" ||
      details.responseMediaType === null) &&
    details.responseReadMs !== null &&
    details.resourceTimingCandidateCount === 1 &&
    !details.foreignElement &&
    details.imageUsesSrcset === false &&
    details.visibilityAtFailure !== null
  );
}

/**
 * Decide whether an observed resource failure should log at `info` instead of
 * `warn`. Visible public-badge retries keep warning so edge body drops remain
 * observable; a hidden tab torn down by `pagehide` before ever becoming visible
 * (`!completed && hiddenAbortedEdgeImage`, prod `HS_w2b5NhUmnSmV8`) matches
 * every other hidden-tab edge image abort and logs at `info`.
 */
export function shouldLogResourceFailureAsInfo(params: {
  observedRecovery: boolean;
  retryableBadgeBody: boolean;
  completed: boolean;
  hiddenAbortedEdgeImage: boolean;
}): boolean {
  return (
    params.observedRecovery &&
    (!params.retryableBadgeBody ||
      (!params.completed && params.hiddenAbortedEdgeImage))
  );
}

/**
 * Calls `run` once the tab is visible and online and, after a network loss,
 * once any request received an HTTP answer again. Returns the cancel.
 */
function whenResourceRetryReady(
  waitForNetwork: boolean,
  run: () => void,
): () => void {
  let networkBack = !waitForNetwork;
  let done = false;
  const cleanups: (() => void)[] = [];
  const stop = (): void => {
    for (const cleanup of cleanups.splice(0)) {
      cleanup();
    }
  };
  const check = (): void => {
    if (
      done ||
      !networkBack ||
      getVisibilityState() !== "visible" ||
      !isNotExplicitlyFalse(isOnline())
    ) {
      return;
    }
    done = true;
    stop();
    run();
  };
  if (waitForNetwork) {
    cleanups.push(
      onNextNetworkReachable(() => {
        networkBack = true;
        check();
      }),
    );
  }
  cleanups.push(addDocumentListener("visibilitychange", check));
  cleanups.push(addWindowListener("online", check));
  check();
  return (): void => {
    done = true;
    stop();
  };
}

/**
 * Elements the listener loaded once more. Their next failure belongs to the
 * first failure's report (which reads the retry's outcome), never a new one.
 */
const retriedResources = new WeakSet<HTMLElement>();

/** Start a fresh load of a failed image or media element. */
function reloadFailedResource(target: HTMLElement): void {
  retriedResources.add(target);
  if (target instanceof HTMLMediaElement) {
    target.load();
    return;
  }
  const src = target.getAttribute("src");
  if (src) {
    // Setting src (even to the same value) starts a new load.
    target.setAttribute("src", src);
  }
}

/**
 * A same-origin image that received HTTP 200 from our edge, truncated mid-body
 * on a transient HTTP/2 drop (prod `q-kQTvQms1zSwVHO`), and then demonstrably
 * recovered via a retry (`recoveredLater === true`) is an expected transient
 * transport recovery rather than a persistent broken asset. Unrecovered images,
 * non-200 HTTP errors, and cross-origin failures stay at warning level.
 */
export function isRecoveredSameOriginEdgeImage(details: {
  tag: string;
  resourceOrigin: string | null;
  responseSource: string | null;
  responseStatus: number | null;
  responseMediaType: string | null;
  resourceFailureKind: string | null;
}): boolean {
  return (
    details.tag === "img" &&
    details.resourceOrigin === "same-origin" &&
    details.responseSource === "edge" &&
    details.responseStatus === 200 &&
    details.responseMediaType === "image" &&
    details.resourceFailureKind === "body-received"
  );
}

function handleWindowError(logger: EndpointLogger, event: Event): void {
  // Resource load failure (script/img/link/media): fires on the element,
  // reaches window only in the capture phase, and is not an ErrorEvent.
  if (!(event instanceof ErrorEvent)) {
    const target = event.target;
    if (target instanceof HTMLElement) {
      const failedAt =
        typeof performance === "undefined" ? null : performance.now();
      const tag = target.tagName.toLowerCase();
      const track =
        typeof HTMLTrackElement !== "undefined" &&
        target instanceof HTMLTrackElement
          ? target
          : null;
      const src =
        target instanceof HTMLImageElement || target instanceof HTMLMediaElement
          ? target.currentSrc || target.src
          : target instanceof HTMLScriptElement ||
              target instanceof HTMLIFrameElement ||
              target instanceof HTMLSourceElement
            ? target.src
            : target instanceof HTMLLinkElement
              ? target.href
              : (track?.src ?? null);
      const resource = describeUrl(src);
      const applicationBundle = isApplicationBundlePath(resource);
      const image = target instanceof HTMLImageElement ? target : null;
      let failedAttachmentTag: string | null = null;
      if (image && src) {
        void attachmentTargetTag(src, getCurrentUrl()).then((value) => {
          failedAttachmentTag = value;
          return value;
        });
      }
      const script = target instanceof HTMLScriptElement ? target : null;
      const nextScriptStrategy = script?.getAttribute("data-nscript");
      const link = target instanceof HTMLLinkElement ? target : null;
      const linkStylesheet = link?.relList.contains("stylesheet") ?? false;
      const foreignElement = !applicationBundle && !isReactRendered(target);
      const resourceOwner =
        foreignElement && linkStylesheet && isGoogleTranslateStylesheet(src)
          ? "Google Translate"
          : null;
      const scriptOrLink = script !== null || link !== null;
      const resourceFailedAt = Date.now();
      const visibilityAtFailure = getVisibilityState();
      const resourceContext = scriptOrLink
        ? {
            ...(script
              ? {
                  scriptAsync: script.async,
                  scriptDefer: script.defer,
                  scriptIsModule: script.type === "module",
                  scriptWebpackManaged: script.hasAttribute("data-webpack"),
                  scriptNextStrategy:
                    nextScriptStrategy === "beforeInteractive" ||
                    nextScriptStrategy === "beforePageRender" ||
                    nextScriptStrategy === "afterInteractive" ||
                    nextScriptStrategy === "lazyOnload" ||
                    nextScriptStrategy === "worker"
                      ? nextScriptStrategy
                      : null,
                }
              : {}),
            ...(link
              ? {
                  linkPreload: link.relList.contains("preload"),
                  linkModulePreload: link.relList.contains("modulepreload"),
                  linkStylesheet,
                  linkDestination:
                    link.as === "font" ||
                    link.as === "script" ||
                    link.as === "style"
                      ? link.as
                      : null,
                }
              : {}),
            documentReadyStateAtFailure: getReadyState(),
            visibilityAtFailure,
            nearbyHttpFailureAtFailure:
              nearbyBrowserTransportFailure("http", resourceFailedAt) ?? null,
            nearbyWebSocketFailureAtFailure:
              nearbyBrowserTransportFailure("websocket", resourceFailedAt) ??
              null,
          }
        : image
          ? { visibilityAtFailure }
          : undefined;
      const media =
        track || target instanceof HTMLSourceElement
          ? target.parentElement
          : target;
      const retriedOwner = retriedResources.has(target)
        ? target
        : media instanceof HTMLElement && retriedResources.has(media)
          ? media
          : null;
      if (retriedOwner) {
        retriedResources.delete(retriedOwner);
        logger.debug(
          `Resource failed to load: <${tag}> retry attempt, reported with the first failure`,
          { resource },
        );
        return;
      }
      const mediaDiagnostics =
        media instanceof HTMLMediaElement
          ? {
              mediaErrorCode: media.error?.code ?? null,
              mediaNetworkState: media.networkState,
              mediaReadyState: media.readyState,
              mediaSelectedSource: Boolean(media.currentSrc),
            }
          : undefined;
      const details = {
        source: "window.error.resource",
        tag,
        resource,
        ...(resourceOwner ? { resourceOwner } : {}),
        // describeUrl keeps only http(s): a null resource with a
        // cross-origin, absolute src was a non-web scheme. Prod 2026-11-25:
        // "body > script" failures on /story with no resource timing at all,
        // most likely an extension-injected chrome-extension:// script.
        resourceScheme: resourceScheme(src),
        resourceExtensionOrigin: extensionOrigin(src ?? undefined),
        resourceSourceKind: resourceSourceKind(
          target.getAttribute(
            target instanceof HTMLLinkElement ? "href" : "src",
          ),
        ),
        imageUsesSrcset: image
          ? Boolean(
              image.getAttribute("srcset") ||
              image.parentElement?.tagName === "PICTURE",
            )
          : null,
        ...(image
          ? { imageHadLayoutBox: image.getClientRects().length > 0 }
          : {}),
        // ids are redacted from `resource`; a missing extension on a file URL
        // means the src was cut short (e.g. a markdown image mid-stream)
        resourceExt: urlExtension(src),
        isConnected: target.isConnected,
        // Which element: ours carry our classes; an extension's or a
        // translator's injected element does not
        element: describeElement(target),
        // src="" resolves to the page URL itself: an element rendered without
        // a source (or one an extension injected), not a missing file
        srcIsPageUrl:
          resource !== null && resource === describeUrl(getCurrentUrl()),
        // next/image hides the real file in ?url=: name it (path only)
        imageUrl: nextImageSource(src),
        // Static requests from a tab that still runs an older build can
        // fail after a rollout even though the current assets are intact.
        pageBuildId: resource?.startsWith("/_next/") ? currentBuildId() : null,
        applicationBundle,
        // Native media errors can identify decode, network, and unsupported
        // sources even when the failed load has no Resource Timing entry.
        ...(track
          ? {
              mediaTrackReadyState: track.readyState,
              mediaTrackMode: track.track.mode,
            }
          : {}),
        ...mediaDiagnostics,
        ...navigationTimingEvidence(),
        ...resourceTiming(src),
        // Next's loader also creates app asset elements outside React.
        foreignElement,
        ancestors: ancestorChain(target),
      };
      if (
        event.isTrusted &&
        isForeignCrossOriginScriptResource({
          tag,
          applicationBundle,
          foreignElement: details.foreignElement,
          resourceOrigin: details.resourceOrigin,
          resourceExtensionOrigin: details.resourceExtensionOrigin,
        })
      ) {
        logger.info(OperationalOutcome.FOREIGN_SCRIPT_LOAD_FAILED);
        return;
      }
      if (
        event.isTrusted &&
        isForeignSourcelessImage({
          tag,
          applicationBundle,
          foreignElement: details.foreignElement,
          resourceSourceKind: details.resourceSourceKind,
        })
      ) {
        logger.info(OperationalOutcome.FOREIGN_SOURCELESS_IMAGE, {
          element: details.element,
          ancestors: details.ancestors,
        });
        return;
      }
      if (script && applicationBundle) {
        recordApplicationScriptFailure(
          {
            resource,
            edgeRequestId: details.edgeRequestId,
            responseStatus: details.responseStatus,
            timingPhase: details.resourceTimingPhase,
          },
          resourceFailedAt,
        );
      }
      const readScriptLifecycle =
        script && applicationBundle && event.isTrusted && failedAt !== null
          ? observeApplicationScriptFailure(
              script,
              getCurrentOrigin(),
              failedAt,
              true,
            )
          : null;
      const retryableUnanswered = isRetryableUnansweredSameOriginMedia({
        tag,
        applicationBundle,
        resourceOrigin: details.resourceOrigin,
        resourceSourceKind: details.resourceSourceKind,
        responseSource: details.responseSource,
        responseStatus: details.responseStatus,
      });
      // Public badges can fail after edge headers even on a hidden document.
      // Wait for visibility before the single retry of that public read.
      const retryableBadgeBody = isRetryableEdgeBadgeBody({
        ...details,
        visibilityAtFailure,
      });
      const retryTarget = media instanceof HTMLMediaElement ? media : target;
      // A transport receipt describes the bytes. The browser's load and CSP
      // events can arrive after the element error, even with HTTP 200.
      const recheck =
        readScriptLifecycle !== null ||
        (link !== null && applicationBundle) ||
        details.responseSource === "never-sent" ||
        (applicationBundle && (details.responseStatus ?? 0) === 0) ||
        image !== null ||
        retryableUnanswered;
      const scriptLifecycleMetadata = (): {
        browserTransportDetail?: {
          scriptLoadLifecycle: ReturnType<
            NonNullable<typeof readScriptLifecycle>
          >;
        };
      } =>
        readScriptLifecycle
          ? {
              browserTransportDetail: {
                scriptLoadLifecycle: readScriptLifecycle(),
              },
            }
          : {};
      if (!recheck) {
        if (
          script &&
          applicationBundle &&
          claimScriptFailureForPendingReload(logger, {
            resource,
            failedAtMs: resourceFailedAt,
            responseStatus: details.responseStatus,
            edgeRequestId: details.edgeRequestId,
          })
        ) {
          logger.debug(
            "Resource failed to load: <script> already handled by chunk-reload",
            { resource },
          );
          return;
        }
        logger.warn(`Resource failed to load: <${tag}>`, {
          ...details,
          ...scriptLifecycleMetadata(),
          resourceLoadContext: resourceContext,
        });
        return;
      }
      const hiddenAbortedEdgeImage = isHiddenAbortedEdgeImage({
        tag,
        visibilityAtFailure,
        resourceOrigin: details.resourceOrigin,
        responseSource: details.responseSource,
        responseStatus: details.responseStatus,
        responseMediaType: details.responseMediaType,
        nearbyAssetEdgeTransfers: details.nearbyAssetEdgeTransfers,
        nearbyAssetHttpErrors: details.nearbyAssetHttpErrors,
      });
      const hiddenUnansweredImage = isHiddenUnansweredSameOriginImage({
        tag,
        visibilityAtFailure,
        resourceOrigin: details.resourceOrigin,
        responseSource: details.responseSource,
        responseStatus: details.responseStatus,
      });
      let visibleRetryStartedAt: number | null = null;
      // The one retry of an unanswered file: waiting for a usable network, or sent.
      let retryAfterFailure: "waiting" | "sent" | null = null;
      let cancelRetryWait: (() => void) | null = null;
      let reported = false;
      let chunkRetrySettledAt: number | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let removeVisibilityRecheck: (() => void) | null = null;
      const reportRecheck = (
        completed: boolean,
        pagehidePersisted?: boolean,
      ): void => {
        if (reported) {
          return;
        }
        if (
          completed &&
          event.isTrusted &&
          (retryableUnanswered || retryableBadgeBody) &&
          retryAfterFailure === null &&
          visibleRetryStartedAt === null &&
          retryTarget.isConnected &&
          (!retryableBadgeBody || image?.src === src) &&
          !resourceRecovered(retryTarget, src, failedAt)
        ) {
          retryAfterFailure = "waiting";
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
          removeVisibilityRecheck?.();
          removeVisibilityRecheck = null;
          cancelRetryWait = whenResourceRetryReady(
            nearbyBrowserTransportFailure("http", resourceFailedAt) !==
              undefined,
            () => {
              cancelRetryWait = null;
              if (reported) {
                return;
              }
              if (
                retryableBadgeBody &&
                (!image?.isConnected || image.src !== src)
              ) {
                reportRecheck(true);
                return;
              }
              retryAfterFailure = "sent";
              reloadFailedResource(retryTarget);
              timer = setTimeout(
                () => reportRecheck(true),
                RESOURCE_RECHECK_MS,
              );
            },
          );
          return;
        }
        reported = true;
        cancelRetryWait?.();
        cancelRetryWait = null;
        // From here on a failure of this element is a new one.
        retriedResources.delete(target);
        retriedResources.delete(retryTarget);
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        removeVisibilityRecheck?.();
        removeVisibilityRecheck = null;
        removePageHide();
        if (
          script &&
          applicationBundle &&
          claimScriptFailureForPendingReload(logger, {
            resource,
            failedAtMs: chunkRetrySettledAt ?? resourceFailedAt,
            responseStatus: details.responseStatus,
            edgeRequestId: details.edgeRequestId,
          })
        ) {
          logger.debug(
            "Resource failed to load: <script> already handled by chunk-reload",
            { resource, completed },
          );
          return;
        }
        if (
          completed &&
          event.isTrusted &&
          image &&
          resource !== null &&
          !resource.startsWith("/") &&
          hasVisibleMarkdownImageFallback(event)
        ) {
          logger.info(OperationalOutcome.MARKDOWN_IMAGE_FALLBACK);
          return;
        }
        const hiddenDecodedExternalFallback =
          image !== null &&
          isHiddenDecodedExternalImageFallback({
            completed,
            visibilityAtFailure,
            visibilityAtRecheck: getVisibilityState(),
            imageHadLayoutBox: details.imageHadLayoutBox === true,
            imageConnected: image.isConnected,
            imageSourceChanged: (image.currentSrc || image.src) !== src,
            imageDecoded: image.complete && image.naturalWidth > 0,
            externalImageFallback: describeExternalImageFallback(event, src),
          });
        if (
          event.isTrusted &&
          image &&
          isHandledExternalImagePreviewFallback({
            resource,
            resourceSourceKind: details.resourceSourceKind,
            responseStatus: details.responseStatus,
            hasVisibleFallback:
              hasVisibleExternalImageFallback(event, src) ||
              hiddenDecodedExternalFallback,
          })
        ) {
          logger.info(OperationalOutcome.EXTERNAL_IMAGE_PREVIEW_FALLBACK);
          return;
        }
        if (
          completed &&
          image &&
          isCrawlerSkippedImageResource({
            tag,
            browserAutomation: identifyBrowserAutomation(getUserAgent()),
            responseSource: details.responseSource,
            responseStatus: details.responseStatus,
            resourceTimingPhase: details.resourceTimingPhase,
            nearbyAssetResponses: details.nearbyAssetResponses,
            nearbyAssetHttpErrors: details.nearbyAssetHttpErrors,
          })
        ) {
          logger.info(OperationalOutcome.CRAWLER_IMAGE_SKIPPED);
          return;
        }
        if (isForeignProxyRateLimitedResource(details)) {
          logger.info(OperationalOutcome.FOREIGN_PROXY_RATE_LIMITED, details);
          return;
        }
        // Timing can be published after the element event. Exclude an old
        // load of this URL and any retry started after the failure.
        const failedTransferAtRecheck =
          completed && scriptOrLink && failedAt !== null
            ? resourceTiming(src, undefined, failedAt)
            : null;
        const scriptEvidence = scriptLifecycleMetadata();
        const recoveredLater = completed
          ? retryableBadgeBody
            ? image?.src === src && image.complete && image.naturalWidth > 0
            : applicationBundle && script
              ? scriptEvidence.browserTransportDetail?.scriptLoadLifecycle
                  .elementLoad?.element === "failed-element"
              : resourceRecovered(retryTarget, src, failedAt)
          : false;
        const observedRecovery =
          (completed && retryAfterFailure === "sent" && recoveredLater) ||
          (!completed &&
            retryAfterFailure !== "waiting" &&
            isPagehideCancelledResource(details)) ||
          ((hiddenAbortedEdgeImage || hiddenUnansweredImage) &&
            (!completed || recoveredLater)) ||
          (completed &&
            recoveredLater &&
            isRecoveredSameOriginEdgeImage({
              tag,
              resourceOrigin: details.resourceOrigin,
              responseSource: details.responseSource,
              responseStatus: details.responseStatus,
              responseMediaType: details.responseMediaType,
              resourceFailureKind: details.resourceFailureKind,
            }));
        const log = shouldLogResourceFailureAsInfo({
          observedRecovery,
          retryableBadgeBody,
          completed,
          hiddenAbortedEdgeImage,
        })
          ? logger.info.bind(logger)
          : logger.warn.bind(logger);
        const webpackPagehide =
          !completed &&
          applicationBundle &&
          script?.hasAttribute("data-webpack");
        const webpackRetryAtPagehide = webpackPagehide
          ? chunkRetryFor(resource)
          : null;
        log(`Resource failed to load: <${tag}>`, {
          ...details,
          ...scriptEvidence,
          ...(failedAttachmentTag
            ? { attachmentTargetTag: failedAttachmentTag }
            : {}),
          ...(image && completed
            ? {
                imageStaysConnected: image.isConnected,
                imageHasLayoutBoxAtRecheck: image.getClientRects().length > 0,
                imageSourceChanged: (image.currentSrc || image.src) !== src,
                imageCompleteAtRecheck: image.complete,
                imageDecodedAtRecheck: image.complete && image.naturalWidth > 0,
                ...(resource !== null && !resource.startsWith("/")
                  ? {
                      externalImageFallback: describeExternalImageFallback(
                        event,
                        src,
                      ),
                    }
                  : {}),
              }
            : {}),
          resourceLoadContext: {
            ...resourceContext,
            ...(scriptOrLink
              ? { assetStaysConnected: target.isConnected }
              : {}),
            ...(script ? { scriptSourceChanged: script.src !== src } : {}),
            documentReadyStateAtRecheck: getReadyState(),
            visibilityAtRecheck: getVisibilityState(),
            failedTransferAtRecheck: failedTransferAtRecheck
              ? { ...failedTransferAtRecheck }
              : null,
            nearbyHttpFailure:
              nearbyBrowserTransportFailure("http", resourceFailedAt) ?? null,
            nearbyWebSocketFailure:
              nearbyBrowserTransportFailure("websocket", resourceFailedAt) ??
              null,
          },
          ...(hiddenUnansweredImage || hiddenAbortedEdgeImage
            ? {
                retriedWhenVisible: visibleRetryStartedAt !== null,
                ...(visibleRetryStartedAt !== null && {
                  visibleRetryElapsedMs: Math.round(
                    performance.now() - visibleRetryStartedAt,
                  ),
                }),
              }
            : {}),
          ...(retryAfterFailure !== null ? { retryAfterFailure } : {}),
          ...(completed
            ? {
                recoveredLater,
                recheckAfterMs: RESOURCE_RECHECK_MS,
              }
            : { recheckInterruptedBy: "pagehide", pagehidePersisted }),
          ...(webpackPagehide && {
            pagehideAfterFailureMs: Math.max(0, Date.now() - resourceFailedAt),
            webpackRetryAtPagehide:
              webpackRetryAtPagehide === null
                ? "unobserved"
                : webpackRetryAtPagehide.retryStartedAt === null
                  ? "waiting-for-readiness"
                  : "started",
          }),
          ...(chunkRetrySettledAt !== null ? { chunkRetry: "failed" } : {}),
        });
      };
      // chunk-load-retry downloads a chunk that got no answer once more. If
      // that load succeeds, every importer received the module and the page
      // never saw the failure. If it fails, the importer reports it (chunk
      // reload), so the usual recheck window starts from that second failure.
      const recheckAfterChunkRetry = (): void => {
        timer = null;
        const retry =
          script && applicationBundle ? chunkRetryFor(resource) : null;
        if (retry === null) {
          reportRecheck(true);
          return;
        }
        if (
          retry.retryStartedAt !== null &&
          resourceFailedAt >= retry.retryStartedAt
        ) {
          // The retry's own element: the first failure reports both attempts.
          reported = true;
          removePageHide();
          logger.debug(
            "Resource failed to load: <script> retry attempt, reported with the first failure",
            { resource },
          );
          return;
        }
        void (async (): Promise<void> => {
          const recovered = await retry.settlement;
          if (reported) {
            return;
          }
          if (!recovered) {
            chunkRetrySettledAt = Date.now();
            timer = setTimeout(() => reportRecheck(true), RESOURCE_RECHECK_MS);
            return;
          }
          reported = true;
          removeVisibilityRecheck?.();
          removeVisibilityRecheck = null;
          removePageHide();
          logger.info(OperationalOutcome.CHUNK_RETRY_RECOVERED);
        })();
      };
      if (hiddenAbortedEdgeImage || hiddenUnansweredImage) {
        removeVisibilityRecheck = addDocumentListener(
          "visibilitychange",
          () => {
            if (getVisibilityState() === "visible" && timer === null) {
              removeVisibilityRecheck?.();
              removeVisibilityRecheck = null;
              const retrySrc = image?.getAttribute("src");
              // Mobile browsers also cut answered bodies of hidden tabs
              // (prod Rce7NTJ4 12-10: a footer badge, 200 after 4.3 s, 0
              // body bytes): nothing else loads it again either.
              if (
                (hiddenUnansweredImage || hiddenAbortedEdgeImage) &&
                image?.isConnected &&
                retrySrc &&
                !resourceRecovered(target, src, failedAt)
              ) {
                visibleRetryStartedAt = performance.now();
                reloadFailedResource(image);
              }
              timer = setTimeout(
                () => reportRecheck(true),
                RESOURCE_RECHECK_MS,
              );
            }
          },
        );
      } else {
        timer = setTimeout(recheckAfterChunkRetry, RESOURCE_RECHECK_MS);
      }
      const removePageHide = addWindowListener("pagehide", (transition) =>
        reportRecheck(false, transition.persisted),
      );
    }
    return;
  }
  const error = event.error instanceof Error ? event.error : null;
  if (error && !claimErrorReport(error)) {
    return;
  }
  const file = describeUrl(event.filename);
  const navigation = navigationTimingEvidence();
  const fromPageDocument =
    file !== null && file === describeUrl(getCurrentUrl());
  const fromNavigationDocument =
    file !== null && file === navigation.documentNavigationPath;
  const context = {
    source: "window.onerror",
    file,
    line: event.lineno,
    column: event.colno,
    pageBuildId: currentBuildId(),
    ...navigation,
    browserTransportDetail: routeRenderTransportEvidence(Date.now()),
    // After a client navigation an inline script can still name the initial HTML URL.
    fromPageDocument,
    fromNavigationDocument,
  };
  if (error) {
    if (
      isBraveWalletInjectionException({
        isTrusted: event.isTrusted,
        fromDocument: fromPageDocument || fromNavigationDocument,
        lineno: event.lineno,
        colno: event.colno,
        filename: event.filename,
        errorName: error.name,
        errorMessage: error.message,
        errorStack: error.stack,
        userAgent: getUserAgent(),
        maxTouchPoints: getMaxTouchPoints(),
      })
    ) {
      logger.info(OperationalOutcome.BRAVE_WALLET_EXCEPTION);
      return;
    }
    const attributed = attributeErrorSource({
      message: error.message,
      filename: event.filename,
      lineno: event.lineno,
      stack: error.stack,
    });
    if (
      recordExtensionException(
        logger,
        "window.onerror",
        attributed,
        error.message,
        error.stack,
        event.filename,
      )
    ) {
      return;
    }
    const navigationDocumentUrl = navigation.documentNavigationPath
      ? `${getCurrentOrigin()}${navigation.documentNavigationPath}`
      : undefined;
    if (
      isHostWebViewBridgeException({
        isTrusted: event.isTrusted,
        fromDocument: fromPageDocument || fromNavigationDocument,
        errorName: error.name,
        attributed,
        stack: error.stack,
        documentUrls: [getCurrentUrl(), navigationDocumentUrl],
      })
    ) {
      logger.info(OperationalOutcome.WEBVIEW_BRIDGE_EXCEPTION, {
        source: "window.onerror",
        injectedGlobal: attributed.injectedGlobal,
        injectedBy: attributed.injectedBy,
      });
      return;
    }
    if (isChunkLoadError(error)) {
      handleChunkLoadFailure(logger, {
        source: "window.onerror",
        error,
        context,
      });
      return;
    }
    const dom =
      fromPageDocument ||
      fromNavigationDocument ||
      error.name === "RangeError" ||
      error.message.startsWith("Minified React error #")
        ? getDomEnvironmentHints()
        : null;
    if (
      dom &&
      isTranslatedPageHydrationMismatch({
        errorMessage: error.message,
        translatedClass: dom.translatedClass,
        fontWrapperCount: dom.fontWrapperCount,
        extensionMarkers: dom.extensionMarkers,
        htmlLang: dom.htmlLang,
        pathname: getCurrentPathname(),
      })
    ) {
      logger.info(OperationalOutcome.TRANSLATED_HYDRATION_MISMATCH, {
        source: "window.onerror",
        fontWrapperCount: dom.fontWrapperCount,
        extensionMarkers: dom.extensionMarkers,
        htmlLang: dom.htmlLang,
      });
      return;
    }
    if (
      dom &&
      !attributed.chromeIosTranslationFailure &&
      isBrowserTranslatorRecursionException({
        isTrusted: event.isTrusted,
        errorName: error.name,
        errorMessage: error.message,
        stack: error.stack,
        translatedClass: dom.translatedClass,
        extensionMarkers: dom.extensionMarkers,
      })
    ) {
      logger.info(OperationalOutcome.TRANSLATOR_RECURSION_EXCEPTION, {
        source: "window.onerror",
        fontWrapperCount: dom.fontWrapperCount,
      });
      return;
    }
    const report = sourceReport("Uncaught error", error.message, attributed);
    const mismatchKind = hydrationMismatchKind(error.message);
    const foreignPage = foreignPageEvidence(
      attributed,
      null,
      getCurrentPathname(),
    );
    const inlineElse =
      error.name === "SyntaxError" &&
      /Unexpected token ['"]?else\b/.test(error.message) &&
      event.lineno === 1 &&
      event.colno > 0 &&
      (fromPageDocument || fromNavigationDocument)
        ? inlineElseScriptEvidence(event.colno)
        : null;
    logger.error(report.text, error, {
      ...context,
      ...report.meta,
      browserTransportDetail: {
        ...context.browserTransportDetail,
        exceptionStackShape: readExceptionStackShape(error.stack),
        ...(mismatchKind ? { hydrationMismatchKind: mismatchKind } : {}),
      },
      ...renderLoopMetadata(error.message),
      ...(attributed.errorSource === "our-bundle"
        ? reactHeadRemovalMetadata(error.message)
        : {}),
      ...serverRenderErrorEvidence(error),
      ...(inlineElse ?? {}),
      ...(foreignPage ?? {}),
      extensionOrigin: extensionOrigin(error.stack),
      browserStackEvidence: browserStackEvidence(error.stack),
      ...(dom
        ? {
            translatedClass: dom.translatedClass,
            fontWrapperCount: dom.fontWrapperCount,
            extensionMarkers: dom.extensionMarkers,
            // Translators rewrite <html lang> to the target language.
            htmlLang: dom.htmlLang,
            googleSearchApp: /\bGSA\//.test(getUserAgent()),
          }
        : {}),
    });
    if (dom && isHydrationTextMismatch(error.message)) {
      // An untranslated page failed hydration: name the node (structure
      // only, no text) so the next row says which component to fix.
      const route = getCurrentPathname();
      const browserLanguage = getLanguage();
      const browserEnvironment = readHydrationClientEnvironment();
      void locateHydrationMismatch(
        getCurrentUrl(),
        (evidence, htmlLang, receipt) => {
          logger.warn("[client] Hydration mismatch located", {
            route,
            errorMessage: error.message.slice(0, 40),
            serverTextNodes: evidence.serverTextNodes,
            clientTextNodes: evidence.clientTextNodes,
            differenceCount: evidence.differenceCount,
            changedCount: evidence.changedCount,
            differences: JSON.stringify(evidence.differences),
            ...browserEnvironment,
            browserLanguage,
            browserTransportDetail: {
              ...navigation,
              ...(mismatchKind ? { hydrationMismatchKind: mismatchKind } : {}),
              hydrationHtmlLang: htmlLang,
              hydrationComparison: receipt,
            },
          });
        },
      );
    }
    return;
  }
  // Browsers can hide an uncaught script exception's source and stack.
  const opaqueCrossOrigin = !event.filename && event.lineno === 0;
  const message = event.message || "unknown";
  const attributed = attributeErrorSource({
    message,
    filename: event.filename,
    lineno: event.lineno,
  });
  const report = sourceReport("Uncaught error", message, attributed);
  const opaqueScriptTiming =
    attributed.errorSource === "opaque-cross-origin"
      ? readOpaqueScriptTiming()
      : null;
  const opaqueDom = opaqueCrossOrigin ? getDomEnvironmentHints() : null;
  const opaqueDiag = opaqueDom
    ? collectOpaqueCrossOriginDiagnostics(
        getUserAgent(),
        opaqueDom,
        getMaxTouchPoints(),
      )
    : null;
  const foreignPage = foreignPageEvidence(
    attributed,
    opaqueDiag?.opaqueErrorHint ?? null,
    getCurrentPathname(),
  );
  const scriptElementLoads =
    attributed.errorSource === "opaque-cross-origin"
      ? opaqueScriptElementLoads()
      : null;
  const opaqueExecutingScript =
    attributed.errorSource === "opaque-cross-origin" && event.isTrusted
      ? executingScriptEvidence()
      : null;
  const opaqueEvidence = {
    isTrusted: event.isTrusted,
    message,
    filename: event.filename,
    lineno: event.lineno,
    colno: event.colno,
    hasErrorObject: Boolean(event.error),
    errorSource: attributed.errorSource,
    opaqueDiag,
    opaqueScriptTiming,
    scriptElementLoads: scriptElementLoads?.latest ?? [],
    executingScript: opaqueExecutingScript,
  };
  if (isIosBraveOpaqueScriptError(opaqueEvidence)) {
    logger.info(
      opaqueDiag?.opaqueErrorHint === "ios-opera-webkit"
        ? OperationalOutcome.IOS_OPERA_OPAQUE_SCRIPT_ERROR
        : OperationalOutcome.IOS_BRAVE_OPAQUE_SCRIPT_ERROR,
      {
        source: "window.onerror",
        opaqueErrorHint: opaqueDiag?.opaqueErrorHint ?? null,
        pageOccurrence: foreignPage?.pageOccurrence ?? null,
      },
    );
    return;
  }
  if (isHostInjectedOpaqueScriptError(opaqueEvidence)) {
    logger.info(OperationalOutcome.EXTENSION_EXCEPTION, {
      source: "window.onerror",
      extensionFailureKind: "host-injected-opaque-script",
      opaqueErrorHint: opaqueDiag?.opaqueErrorHint ?? null,
      pageOccurrence: foreignPage?.pageOccurrence ?? null,
    });
    return;
  }
  if (
    opaqueDom &&
    isGoogleTranslateOpaqueScriptError({
      ...opaqueEvidence,
      translatedClass: opaqueDom.translatedClass,
      fontWrapperCount: opaqueDom.fontWrapperCount,
      extensionMarkers: opaqueDom.extensionMarkers,
    })
  ) {
    logger.info(OperationalOutcome.EXTENSION_EXCEPTION, {
      source: "window.onerror",
      extensionFailureKind: "google-translate-opaque-script",
      opaqueErrorHint: opaqueDiag?.opaqueErrorHint ?? null,
      pageOccurrence: foreignPage?.pageOccurrence ?? null,
    });
    return;
  }
  if (
    isMqqBrowserInjectedOpaqueScriptError({
      ...opaqueEvidence,
      userAgent: getUserAgent(),
    })
  ) {
    logger.info(OperationalOutcome.EXTENSION_EXCEPTION, {
      source: "window.onerror",
      extensionFailureKind: "mqqbrowser-injected-opaque-script",
      opaqueErrorHint: opaqueDiag?.opaqueErrorHint ?? null,
      pageOccurrence: foreignPage?.pageOccurrence ?? null,
    });
    return;
  }
  if (
    isAndroidWebViewAssetLoaderOpaqueScriptError({
      ...opaqueEvidence,
      userAgent: getUserAgent(),
    })
  ) {
    logger.info(OperationalOutcome.EXTENSION_EXCEPTION, {
      source: "window.onerror",
      extensionFailureKind: "android-webview-asset-loader-opaque-script",
      opaqueErrorHint: opaqueDiag?.opaqueErrorHint ?? null,
      pageOccurrence: foreignPage?.pageOccurrence ?? null,
    });
    return;
  }
  const metadata = {
    ...context,
    ...report.meta,
    ...(foreignPage ?? {}),
    opaqueCrossOrigin,
    ...(attributed.errorSource === "opaque-cross-origin"
      ? {
          browserTransportDetail: {
            ...context.browserTransportDetail,
            opaqueErrorEventTrusted: event.isTrusted,
            opaqueScriptTiming,
            opaqueScriptElementLoads: scriptElementLoads,
            opaqueExecutingScript,
            ...(opaqueExecutingScript?.origin ===
            "https://appassets.androidplatform.net"
              ? { opaqueExecutingScriptHost: "android-webview-asset-loader" }
              : {}),
            opaqueInteraction: event.isTrusted ? readOpaqueInteraction() : null,
            opaqueNearbyHttp: event.isTrusted
              ? (browserTransportComparison("http", Date.now()) ?? null)
              : null,
          },
        }
      : {}),
    // DOM and timing observations can suggest a source. The error itself
    // does not identify a script.
    ...(opaqueDom && opaqueDiag
      ? {
          pageOrigin: opaqueDiag.pageOrigin,
          crossOriginScripts: opaqueDiag.crossOriginScripts,
          crossOriginScriptsWithoutCors:
            opaqueDiag.crossOriginScriptsWithoutCors,
          sameOriginScriptsWithoutCors: opaqueDiag.sameOriginScriptsWithoutCors,
          crossOriginIframes: opaqueDiag.crossOriginIframes,
          isEmbeddedDocument: opaqueDiag.isEmbeddedDocument,
          opaqueErrorHint: opaqueDiag.opaqueErrorHint,
          translatedClass: opaqueDom.translatedClass,
          fontWrapperCount: opaqueDom.fontWrapperCount,
          extensionMarkers: opaqueDom.extensionMarkers,
        }
      : {}),
    // The browser message provides no observer or observed element. These
    // surfaces narrow the available scenarios for a local reproduction.
    ...(message.includes("ResizeObserver loop")
      ? {
          radixPopperOpen:
            querySelector("[data-radix-popper-content-wrapper]") !== null,
          popperRole:
            querySelector(
              '[data-radix-popper-content-wrapper] :is([role="menu"],[role="listbox"],[role="dialog"],[role="tooltip"])',
            )?.getAttribute("role") ?? null,
          popperInsideScrollArea:
            querySelector(
              "[data-radix-scroll-area-viewport] [data-radix-popper-content-wrapper]",
            ) !== null,
          radixScrollArea:
            querySelector("[data-radix-scroll-area-viewport]") !== null,
          activeElement: describeActiveElement(),
        }
      : {}),
  };
  if (isResizeObserverLoopMessage(message)) {
    observeResizeObserverDelivery(event.isTrusted, (resizeObserverDelivery) => {
      // The loop notice is the browser's own text: a masked cross-origin
      // script error would read "Script error.". Firefox reports the notice
      // without a filename (prod b121ee8b), so "opaque" says nothing here.
      if (
        event.isTrusted &&
        isSettledResizeObserverDelivery(resizeObserverDelivery)
      ) {
        logger.info(OperationalOutcome.RESIZE_OBSERVER_SETTLED, {
          source: "window.onerror",
          elapsedMs: resizeObserverDelivery.elapsedMs ?? null,
        });
        return;
      }
      // A second notice arrived before two frames with every surface stable
      // (prod f6a23b43): that notice is sampled next and its own sample
      // decides. A loop that never settles still ends in a pagehide or
      // deadline sample and is reported.
      if (
        event.isTrusted &&
        isStableResizeObserverRepeat(resizeObserverDelivery)
      ) {
        return;
      }
      logger.error(report.text, {
        ...metadata,
        browserTransportDetail: {
          ...context.browserTransportDetail,
          resizeObserverDelivery,
        },
      });
    });
    return;
  }
  logger.error(report.text, metadata);
}

/** A document URL cannot name the script. Record positional evidence without
 * reporting script text, which can contain private HTML payloads. */
function inlineElseScriptEvidence(column: number): {
  inlineScriptCount: number;
  inlineScriptsWithElseAtColumn: number;
} {
  let inlineScriptCount = 0;
  let inlineScriptsWithElseAtColumn = 0;
  const scripts =
    querySelector("html")?.querySelectorAll<HTMLScriptElement>("script");
  for (const script of scripts ?? []) {
    if (
      script.src ||
      (script.type &&
        !/^(module|text\/javascript|application\/javascript)$/i.test(
          script.type,
        ))
    ) {
      continue;
    }
    inlineScriptCount++;
    if (
      /\belse\b/.test(script.text.slice(Math.max(0, column - 2), column + 5))
    ) {
      inlineScriptsWithElseAtColumn++;
    }
  }
  return { inlineScriptCount, inlineScriptsWithElseAtColumn };
}

export type OpaqueCrossOriginHint =
  | "cross-origin-script-without-cors"
  | "cross-origin-script"
  | "google-translate-frame"
  | "ios-brave-webkit"
  | "ios-opera-webkit"
  | "ereader-qtwebengine"
  | "embedded-document"
  | "extension-or-content-script";

export interface OpaqueCrossOriginHintInput {
  crossOriginScripts: string;
  crossOriginScriptsWithoutCors: string;
  extensionMarkers: string;
  translatedClass: boolean;
  isEmbeddedDocument: boolean;
  userAgent: string;
  /** navigator.maxTouchPoints; iPadOS/iOS "desktop mode" reports a Mac UA. */
  maxTouchPoints?: number;
}

/**
 * Brave for iOS: the UA carries the Brave token on WebKit (no Chrome engine).
 * In "desktop mode" it reports a Macintosh UA (prod 2026-11-30, tab
 * 004b2502: same device, iPhone UA, then a Mac UA after switching); a touch
 * screen tells it apart from a real Mac.
 */
function isIosBraveWebKit(userAgent: string, maxTouchPoints: number): boolean {
  if (!/\bBrave\b/i.test(userAgent) || /\b(?:Chrome|CriOS)\//.test(userAgent)) {
    return false;
  }
  if (/\b(?:iPhone|iPad|iPod)\b/i.test(userAgent)) {
    return true;
  }
  return (
    /\bMacintosh\b/.test(userAgent) &&
    /\bAppleWebKit\//.test(userAgent) &&
    maxTouchPoints > 1
  );
}

/**
 * Opera for iOS (OPX, older OPT/OPiOS tokens) runs on WebKit and injects its
 * own WKUserScripts (ad blocker, wallet, AI helpers), whose exceptions WebKit
 * mutes like Brave's (prod 2026-12-10 PKlHAg: iPhone OPX/3.4.0, muted error
 * 13 ms after a button click, no cross-origin script or iframe on the page).
 */
function isIosOperaWebKit(userAgent: string): boolean {
  return (
    /\b(?:OPX|OPT|OPiOS)\//.test(userAgent) &&
    /\b(?:iPhone|iPad|iPod)\b/i.test(userAgent) &&
    !/\b(?:Chrome|CriOS)\//.test(userAgent)
  );
}

const INTERACTION_CAPTURE_WINDOW_MS = 10_000;
let lastTrustedInteraction: {
  type: "click" | "submit";
  control: string | null;
  path: string;
  at: number;
} | null = null;

function recordTrustedInteraction(
  event: Event,
  type: "click" | "submit",
): void {
  if (!event.isTrusted) {
    return;
  }
  const control =
    event.target instanceof Element
      ? event.target.closest("a,button,input,select,textarea,form")
      : null;
  lastTrustedInteraction = {
    type,
    control: control?.localName ?? null,
    path: getCurrentPathname(),
    at: performance.now(),
  };
}

function readOpaqueInteraction(): {
  type: "click" | "submit";
  control: string | null;
  samePath: boolean;
  ageMs: number;
} | null {
  if (lastTrustedInteraction === null) {
    return null;
  }
  const ageMs = Math.round(performance.now() - lastTrustedInteraction.at);
  if (ageMs > INTERACTION_CAPTURE_WINDOW_MS) {
    return null;
  }
  return {
    type: lastTrustedInteraction.type,
    control: lastTrustedInteraction.control,
    samePath: lastTrustedInteraction.path === getCurrentPathname(),
    ageMs,
  };
}

/**
 * Pure classification of the most likely source behind an opaque cross-origin
 * "Script error." so triage can distinguish missing CORS attributes on real
 * scripts from browser/WebView content-script injections (iOS Brave, eReaders,
 * translation overlays).
 */
export function inferOpaqueCrossOriginHint(
  input: OpaqueCrossOriginHintInput,
): OpaqueCrossOriginHint {
  if (input.crossOriginScriptsWithoutCors.length > 0) {
    return "cross-origin-script-without-cors";
  }
  if (input.crossOriginScripts.length > 0) {
    return "cross-origin-script";
  }
  if (isIosBraveWebKit(input.userAgent, input.maxTouchPoints ?? 0)) {
    return "ios-brave-webkit";
  }
  if (isIosOperaWebKit(input.userAgent)) {
    return "ios-opera-webkit";
  }
  if (
    /\beReader\b/i.test(input.userAgent) &&
    /\bQtWebEngine\b/i.test(input.userAgent)
  ) {
    return "ereader-qtwebengine";
  }
  if (
    input.translatedClass ||
    input.extensionMarkers.includes("googleTranslateFrame")
  ) {
    return "google-translate-frame";
  }
  if (input.isEmbeddedDocument) {
    return "embedded-document";
  }
  return "extension-or-content-script";
}

interface OpaqueCrossOriginDiagnostics {
  pageOrigin: string;
  crossOriginScripts: string;
  crossOriginScriptsWithoutCors: string;
  sameOriginScriptsWithoutCors: number;
  crossOriginIframes: string;
  isEmbeddedDocument: boolean;
  opaqueErrorHint: OpaqueCrossOriginHint;
}

type OpaqueScriptResource = Pick<
  PerformanceResourceTiming,
  "name" | "initiatorType" | "responseEnd"
> & {
  responseStatus?: number;
  serverTiming?: readonly Pick<
    PerformanceServerTiming,
    "name" | "description"
  >[];
};

type ScriptPolicy = "module" | "classic-cors" | "classic-no-cors" | "mixed";

type OpaqueScriptKind =
  | "applicationBundle"
  | "sameOriginScript"
  | "crossOriginScript"
  | "nonHttpScript";

type OpaqueScriptTiming = Record<
  OpaqueScriptKind,
  {
    responseEndAgeMs: number;
    responseStatus: number | null;
    initiator: string;
    domPolicy: ScriptPolicy | null;
    applicationAsset: string | null;
    edgeRequestId: string | null;
    scriptProxy: ReturnType<typeof scriptProxyFromFrame>;
  } | null
>;

/** Record the nearest observed transfers for each script kind. Resource timing
 * shows fetch completion, and may omit scripts injected by the browser. */
export function opaqueScriptTimingEvidence(
  entries: readonly OpaqueScriptResource[],
  pageOrigin: string,
  reportedAt: number,
  scripts?: Iterable<Pick<HTMLScriptElement, "src" | "type" | "crossOrigin">>,
): OpaqueScriptTiming {
  const domPolicies = new Map<string, ScriptPolicy>();
  for (const script of scripts ?? []) {
    if (!script.src) {
      continue;
    }
    const policy =
      script.type === "module"
        ? "module"
        : script.crossOrigin !== null
          ? "classic-cors"
          : "classic-no-cors";
    const previous = domPolicies.get(script.src);
    domPolicies.set(
      script.src,
      previous && previous !== policy ? "mixed" : policy,
    );
  }
  const latest: OpaqueScriptTiming = {
    applicationBundle: null,
    sameOriginScript: null,
    crossOriginScript: null,
    nonHttpScript: null,
  };
  for (const entry of entries) {
    if (
      (entry.initiatorType !== "script" && entry.initiatorType !== "link") ||
      !(entry.responseEnd > 0 && entry.responseEnd <= reportedAt)
    ) {
      continue;
    }
    let url: URL;
    try {
      url = new URL(entry.name);
    } catch {
      continue;
    }
    const applicationBundle =
      url.origin === pageOrigin &&
      isApplicationBundlePath(url.pathname) &&
      url.pathname.endsWith(".js");
    if (entry.initiatorType === "link" && !applicationBundle) {
      continue;
    }
    const kind = applicationBundle
      ? "applicationBundle"
      : url.protocol !== "https:" && url.protocol !== "http:"
        ? "nonHttpScript"
        : url.origin === pageOrigin
          ? "sameOriginScript"
          : "crossOriginScript";
    const age = reportedAt - entry.responseEnd;
    const previous = latest[kind];
    if (!previous || age < previous.responseEndAgeMs) {
      latest[kind] = {
        responseEndAgeMs: age,
        responseStatus: entry.responseStatus ?? null,
        initiator: entry.initiatorType,
        domPolicy: domPolicies.get(entry.name) ?? null,
        applicationAsset: applicationBundle ? url.pathname : null,
        edgeRequestId:
          url.origin === pageOrigin
            ? readEdgeRequestId(
                entry.serverTiming?.find(
                  ({ name }) => name === EDGE_REQUEST_TIMING_METRIC,
                )?.description,
              )
            : null,
        scriptProxy: scriptProxyFromFrame(entry.name),
      };
    }
  }
  for (const sample of Object.values(latest)) {
    if (sample) {
      sample.responseEndAgeMs = Math.round(sample.responseEndAgeMs);
    }
  }
  return latest;
}

type ScriptElementLoad = NonNullable<
  ReturnType<typeof scriptLocationEvidence>
> & {
  script: WeakRef<HTMLScriptElement> | null;
  loadedAt: number;
  policy: Exclude<ScriptPolicy, "mixed">;
};

const latestScriptLoads = new Map<
  ScriptElementLoad["kind"],
  ScriptElementLoad
>();
let scriptLoadCaptureStartedAtMs: number | null = null;

function recordScriptElementLoad(event: Event): void {
  if (!event.isTrusted || !(event.target instanceof HTMLScriptElement)) {
    return;
  }
  const script = event.target;
  const origin = getCurrentOrigin();
  const loadedAt = performance.now();
  recordApplicationScriptElementLoad(script, origin, loadedAt);
  const location = scriptLocationEvidence(script.src, origin);
  if (!location || location.kind === "inline") {
    return;
  }
  latestScriptLoads.set(location.kind, {
    ...location,
    script: typeof WeakRef === "undefined" ? null : new WeakRef(script),
    loadedAt,
    policy:
      script.type === "module"
        ? "module"
        : script.crossOrigin !== null
          ? "classic-cors"
          : "classic-no-cors",
  });
}

/** Element load observations complement transfer timing. They can survive
 * removal of a script from the DOM, and do not identify the throwing script. */
function opaqueScriptElementLoads(): {
  captureStartedAtMs: number | null;
  latest: {
    kind: ScriptElementLoad["kind"];
    origin: string | null;
    applicationAsset: string | null;
    nonHttpScheme?: string;
    loadAgeMs: number;
    connectedAtReport: boolean | null;
    policy: ScriptElementLoad["policy"];
  }[];
} {
  const reportedAt = performance.now();
  return {
    captureStartedAtMs: scriptLoadCaptureStartedAtMs,
    latest: Array.from(latestScriptLoads.values(), (load) => ({
      kind: load.kind,
      origin: load.origin,
      applicationAsset: load.applicationAsset,
      ...(load.nonHttpScheme && { nonHttpScheme: load.nonHttpScheme }),
      loadAgeMs: Math.round(reportedAt - load.loadedAt),
      connectedAtReport: load.script?.deref()?.isConnected ?? null,
      policy: load.policy,
    })),
  };
}

function readOpaqueScriptTiming(): OpaqueScriptTiming | null {
  try {
    if (typeof PerformanceResourceTiming === "undefined") {
      return null;
    }
    const reportedAt = performance.now();
    const entries = performance
      .getEntriesByType("resource")
      .filter((entry) => entry instanceof PerformanceResourceTiming);
    const scripts =
      querySelector("html")?.querySelectorAll<HTMLScriptElement>("script[src]");
    return opaqueScriptTimingEvidence(
      entries,
      getCurrentOrigin(),
      reportedAt,
      scripts,
    );
  } catch {
    return null;
  }
}

/** Inspect DOM scripts, iframes, and CORS attributes when an opaque Script error fires. */
function collectOpaqueCrossOriginDiagnostics(
  userAgent: string,
  domHints: ReturnType<typeof getDomEnvironmentHints>,
  maxTouchPoints: number,
): OpaqueCrossOriginDiagnostics {
  const pageOrigin = getCurrentOrigin();
  const crossOriginScripts = crossOriginScriptOrigins();
  const missingCorsOrigins = new Set<string>();
  let sameOriginScriptsWithoutCors = 0;
  const iframeOrigins = new Set<string>();
  try {
    const scripts =
      querySelector("html")?.querySelectorAll<HTMLScriptElement>("script[src]");
    for (const script of scripts ?? []) {
      if (!script.src) {
        continue;
      }
      let origin: string;
      try {
        origin = new URL(script.src, pageOrigin).origin;
      } catch {
        continue;
      }
      if (origin === "null") {
        continue;
      }
      const hasCors = Boolean(
        script.getAttribute("crossorigin") !== null || script.crossOrigin,
      );
      if (origin === pageOrigin) {
        if (!hasCors) {
          sameOriginScriptsWithoutCors++;
        }
      } else if (!hasCors && missingCorsOrigins.size < 8) {
        missingCorsOrigins.add(origin);
      }
    }
    const iframes =
      querySelector("html")?.querySelectorAll<HTMLIFrameElement>("iframe[src]");
    for (const iframe of iframes ?? []) {
      if (iframeOrigins.size >= 4) {
        break;
      }
      if (!iframe.src) {
        continue;
      }
      try {
        const origin = new URL(iframe.src, pageOrigin).origin;
        if (origin !== "null" && origin !== pageOrigin) {
          iframeOrigins.add(origin);
        }
      } catch {
        // Ignore unparseable iframe src
      }
    }
  } catch {
    // Diagnostics must never throw
  }
  let isEmbeddedDocument = false;
  try {
    isEmbeddedDocument =
      globalThis.top !== undefined && globalThis.top !== globalThis.self;
  } catch {
    isEmbeddedDocument = true;
  }
  const crossOriginScriptsWithoutCors = [...missingCorsOrigins].join(", ");
  return {
    pageOrigin,
    crossOriginScripts,
    crossOriginScriptsWithoutCors,
    sameOriginScriptsWithoutCors,
    crossOriginIframes: [...iframeOrigins].join(", "),
    isEmbeddedDocument,
    opaqueErrorHint: inferOpaqueCrossOriginHint({
      crossOriginScripts,
      crossOriginScriptsWithoutCors,
      extensionMarkers: domHints.extensionMarkers,
      translatedClass: domHints.translatedClass,
      isEmbeddedDocument,
      userAgent,
      maxTouchPoints,
    }),
  };
}

/** Origins of cross-origin scripts on the page (max 8).
 * Timing history can be unavailable or evict older scripts. */
function crossOriginScriptOrigins(): string {
  try {
    const origins = new Set<string>();
    for (const entry of performance.getEntriesByType("resource")) {
      if (
        !(entry instanceof PerformanceResourceTiming) ||
        entry.initiatorType !== "script"
      ) {
        continue;
      }
      const origin = new URL(entry.name).origin;
      if (origin !== getCurrentOrigin()) {
        origins.add(origin);
      }
      if (origins.size >= 8) {
        break;
      }
    }
    const scripts =
      querySelector("html")?.querySelectorAll<HTMLScriptElement>("script[src]");
    for (const script of scripts ?? []) {
      if (origins.size >= 8) {
        break;
      }
      if (script.src) {
        const origin = new URL(script.src).origin;
        if (origin !== "null" && origin !== getCurrentOrigin()) {
          origins.add(origin);
        }
      }
    }
    return [...origins].join(", ");
  } catch {
    return "";
  }
}

/** tag#id of the focused element (what the user was interacting with). */
function describeActiveElement(): string | null {
  const active = querySelector(":focus");
  if (!(active instanceof HTMLElement)) {
    return null;
  }
  return `${active.tagName.toLowerCase()}${active.id ? `#${active.id}` : ""}`;
}

function handleUnhandledRejection(
  logger: EndpointLogger,
  event: { readonly reason?: Error | NonErrorRejectionReason },
): void {
  const { reason } = event;
  if (reason instanceof Error) {
    if (!claimErrorReport(reason)) {
      return;
    }
    const attributed = attributeErrorSource({
      message: reason.message,
      stack: reason.stack,
    });
    if (
      recordExtensionException(
        logger,
        "unhandledrejection",
        attributed,
        reason.message,
        reason.stack,
      )
    ) {
      return;
    }
    // Keep cancellation evidence even when Chromium omits the abort stack.
    if (reason.name === "AbortError") {
      logger.warn(`Unhandled promise rejection (abort): ${reason.message}`, {
        source: "unhandledrejection",
        errorName: reason.name,
        browserTransportDetail: {
          ...navigationTimingEvidence(),
          ...routeRenderTransportEvidence(Date.now()),
          exceptionStackShape: readExceptionStackShape(reason.stack),
          linkedRequestAbort: browserRequestAbortEvidence(reason) ?? null,
          lastTrustedInteraction: readOpaqueInteraction(),
        },
      });
      return;
    }
    if (isChunkLoadError(reason)) {
      handleChunkLoadFailure(logger, {
        source: "unhandledrejection",
        error: reason,
      });
      return;
    }
    const skewedAsset = buildSkewedBundleAsset(reason);
    if (skewedAsset !== null) {
      // The page runs a replaced build and just executed the live build's
      // chunk: same guarded single reload as a stale chunk, so the page
      // starts on one build; a reload that does not help is still reported.
      handleChunkLoadFailure(logger, {
        source: "build-skew",
        error: reason,
        context: { skewedAsset },
      });
      return;
    }
    const report = sourceReport(
      "Unhandled promise rejection",
      reason.message,
      attributed,
    );
    const stackShape = readExceptionStackShape(reason.stack);
    const browserMasked =
      stackShape !== null &&
      stackShape.frameCount > 0 &&
      stackShape.frameKinds["browser-masked"] === stackShape.frameCount;
    logger.error(report.text, reason, {
      source: "unhandledrejection",
      ...report.meta,
      ...(foreignPageEvidence(attributed, null, getCurrentPathname()) ?? {}),
      browserTransportDetail: {
        ...navigationTimingEvidence(),
        ...routeRenderTransportEvidence(Date.now()),
        exceptionStackShape: stackShape,
        ...(browserMasked
          ? {
              maskedRejection: {
                documentReadyState: getReadyState(),
                lastTrustedInteraction: readOpaqueInteraction(),
                recentScriptTiming: readOpaqueScriptTiming(),
              },
            }
          : {}),
      },
      ...renderLoopMetadata(reason.message),
      ...serverRenderErrorEvidence(reason),
      extensionOrigin: extensionOrigin(reason.stack),
      browserStackEvidence: browserStackEvidence(reason.stack),
    });
    return;
  }
  const details = describeNonErrorRejection(reason);
  if (details.reasonStack) {
    const attributed = attributeErrorSource({
      message: details.summary,
      stack: details.reasonStack,
    });
    if (
      recordExtensionException(
        logger,
        "unhandledrejection",
        attributed,
        details.summary,
        details.reasonStack,
      )
    ) {
      return;
    }
    const dom = getDomEnvironmentHints();
    if (
      !attributed.chromeIosTranslationFailure &&
      isTranslatorInjectedRejection({
        stack: details.reasonStack,
        translatedClass: dom.translatedClass,
        fontWrapperCount: dom.fontWrapperCount,
      })
    ) {
      logger.info(OperationalOutcome.TRANSLATOR_SCRIPT_REJECTION, {
        source: "unhandledrejection",
        fontWrapperCount: dom.fontWrapperCount,
      });
      return;
    }
    const report = sourceReport(
      "Unhandled promise rejection",
      details.summary,
      attributed,
    );
    logger.error(report.text, {
      source: "unhandledrejection",
      reasonType: details.reasonType,
      reasonClass: details.reasonClass,
      errorName: details.reasonName ?? details.reasonClass,
      errorStack: details.reasonStack,
      reasonEventType: details.reasonEventType,
      reasonCode: details.reasonCode,
      reasonKeys: details.reasonKeys,
      ...report.meta,
      ...(foreignPageEvidence(attributed, null, getCurrentPathname()) ?? {}),
      browserTransportDetail: {
        ...navigationTimingEvidence(),
        ...routeRenderTransportEvidence(Date.now()),
        exceptionStackShape: readExceptionStackShape(details.reasonStack),
        rejectionCapturedBy: details.capturedBy,
      },
      extensionOrigin: extensionOrigin(details.reasonStack),
      browserStackEvidence: browserStackEvidence(details.reasonStack),
    });
    return;
  }
  if (isWebExtensionApiRejection(details)) {
    logger.info(OperationalOutcome.EXTENSION_EXCEPTION, {
      source: "unhandledrejection",
      extensionFailureKind: "webextension-api-rejection",
      reasonClass: details.reasonClass,
    });
    return;
  }
  const honorAdRequestId = readHonorAdEmptyResponseRequestId(
    details,
    getUserAgent(),
  );
  const message = honorAdRequestId
    ? "Unhandled promise rejection [third-party-script: Honor Browser Ads SDK]: Empty ad response"
    : `Unhandled promise rejection: ${details.summary}`;
  logger.error(message, {
    source: "unhandledrejection",
    reasonType: details.reasonType,
    reasonClass: details.reasonClass,
    reasonName: details.reasonName,
    reasonEventType: details.reasonEventType,
    reasonCode: details.reasonCode,
    reasonKeys: details.reasonKeys,
    ...(honorAdRequestId
      ? {
          errorSource: "third-party-script",
          injectedBy: "Honor Browser Ads SDK",
          browserTransportDetail: {
            ...navigationTimingEvidence(),
            honorAdsRequestId: honorAdRequestId,
          },
        }
      : {}),
  });
}

/** Honor Ads code 30005 identifies an empty ad response when paired with its
 * exact stackless browser error. Keep the receipt out of the group message. */
export function readHonorAdEmptyResponseRequestId(
  details: Pick<
    NonErrorRejectionDetails,
    "reasonCode" | "reasonStack" | "summary"
  >,
  userAgent: string,
): string | null {
  if (
    details.reasonCode !== 30005 ||
    details.reasonStack !== null ||
    !/\bHonorBrowser\/[\d.]+\b/i.test(userAgent)
  ) {
    return null;
  }
  return (
    /^Object: Ad loaded,but response or ad data is empty, and reqId is\s*:\s*([a-f0-9]{32})$/i.exec(
      details.summary,
    )?.[1] ?? null
  );
}

/**
 * A rejection raised by the WebExtension messaging API of an extension or of
 * the browser's own built-in protections (DuckDuckGo iOS, prod 5dbe04e0:
 * "Invalid call to runtime.sendMessage(). Tab not found." while the tab was
 * hidden). It reaches the page as a stackless Error from another realm (not
 * `instanceof Error`); our code never calls the runtime messaging API.
 */
export function isWebExtensionApiRejection(
  details: Pick<
    NonErrorRejectionDetails,
    "summary" | "reasonType" | "reasonStack"
  >,
): boolean {
  return (
    details.reasonType === "object" &&
    details.reasonStack === null &&
    /^(?:Error: )?(?:Invalid call to runtime\.(?:sendMessage|connect)\(\)|Could not establish connection\. Receiving end does not exist\.|Extension context invalidated\.)/.test(
      details.summary,
    )
  );
}

/** CSP reports keywords as well as URLs. Resolve URLs without logging data payloads. */
export function describeCspViolation(
  event: Pick<
    SecurityPolicyViolationEvent,
    | "blockedURI"
    | "sourceFile"
    | "lineNumber"
    | "columnNumber"
    | "disposition"
    | "effectiveDirective"
    | "originalPolicy"
    | "statusCode"
  >,
): {
  blocked: string | null;
  file: string | null;
  line: number;
  column: number;
  policyDisposition: SecurityPolicyViolationEvent["disposition"];
  blockedApplicationBundle: boolean;
  sourceApplicationBundle: boolean;
  policySourceDirective: string | null;
  policyListsSelf: boolean;
  policyBlocksAllSources: boolean;
  policyHasNonceOrHash: boolean;
  policyUsesStrictDynamic: boolean;
  documentStatus: number | null;
} {
  const keyword = [
    "inline",
    "eval",
    "wasm-eval",
    "trusted-types-policy",
    "trusted-types-sink",
  ].find((value) => value === event.blockedURI);
  const scheme = keyword
    ? null
    : (/^[a-z][a-z0-9+.-]*:/i.exec(event.blockedURI)?.[0].toLowerCase() ??
      resourceScheme(event.blockedURI));
  const blocked =
    keyword ??
    (scheme === "http:" || scheme === "https:"
      ? describeUrl(event.blockedURI)
      : scheme);
  const file = describeUrl(event.sourceFile);
  const directives = event.originalPolicy
    .split(";")
    .map((directive) => directive.trim().toLowerCase().split(/\s+/));
  const sourceDirectives =
    event.effectiveDirective === "script-src-elem" ||
    event.effectiveDirective === "script-src-attr"
      ? [event.effectiveDirective, "script-src", "default-src"]
      : event.effectiveDirective === "script-src"
        ? ["script-src", "default-src"]
        : [];
  const matched = sourceDirectives
    .map((name) => directives.find(([directive]) => directive === name))
    .find((directive) => directive !== undefined);
  const [policySourceDirective = null, ...sources] = matched ?? [];
  return {
    blocked,
    file,
    line: event.lineNumber,
    column: event.columnNumber,
    policyDisposition: event.disposition,
    blockedApplicationBundle: isApplicationBundlePath(blocked),
    sourceApplicationBundle: isApplicationBundlePath(file),
    policySourceDirective,
    policyListsSelf: sources.includes("'self'"),
    policyBlocksAllSources:
      matched !== undefined &&
      (sources.length === 0 ||
        (sources.length === 1 && sources[0] === "'none'")),
    policyHasNonceOrHash: sources.some((source) =>
      /^'(?:nonce|sha256|sha384|sha512)-/.test(source),
    ),
    policyUsesStrictDynamic: sources.includes("'strict-dynamic'"),
    documentStatus: event.statusCode > 0 ? event.statusCode : null,
  };
}

function handleCspViolation(
  logger: EndpointLogger,
  event: SecurityPolicyViolationEvent,
): void {
  recordApplicationScriptPolicyBlock(
    event,
    getCurrentOrigin(),
    performance.now(),
  );
  logger.warn(`CSP blocked ${event.effectiveDirective}`, {
    source: "securitypolicyviolation",
    directive: event.effectiveDirective,
    ...describeCspViolation(event),
    browserTransportDetail: navigationTimingEvidence(),
  });
}

/**
 * Install the listeners once per page. Later calls (locale change, HMR,
 * a second provider) just swap the logger the listeners report through.
 */
export function installGlobalErrorListeners(logger: EndpointLogger): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  const alreadyInstalled = globalThis.__vibeGlobalErrorListeners !== undefined;
  globalThis.__vibeGlobalErrorListeners = logger;
  if (alreadyInstalled) {
    return;
  }
  const current = (): EndpointLogger =>
    globalThis.__vibeGlobalErrorListeners ?? logger;
  addWindowListener(
    "click",
    (event) => recordTrustedInteraction(event, "click"),
    {
      capture: true,
      passive: true,
    },
  );
  addWindowListener(
    "submit",
    (event) => recordTrustedInteraction(event, "submit"),
    {
      capture: true,
      passive: true,
    },
  );
  addWindowListener(
    "error",
    (event) => {
      try {
        handleWindowError(current(), event);
      } catch {
        // reporting must never throw into the page
      }
    },
    // capture: resource load errors don't bubble
    true,
  );
  addWindowListener("unhandledrejection", (event) => {
    try {
      handleUnhandledRejection(current(), event);
    } catch {
      // reporting must never throw into the page
    }
  });
  addDocumentListener("securitypolicyviolation", (event) => {
    try {
      handleCspViolation(current(), event);
    } catch {
      // reporting must never throw into the page
    }
  });
  scriptLoadCaptureStartedAtMs = Math.round(performance.now());
  querySelector("html")?.addEventListener(
    "load",
    recordScriptElementLoad,
    true,
  );
  observeChunkReloadOutcome(logger);
  reportEnvPlaceholderLeaks(logger);
}

/**
 * Client env keys that still held their build sentinel at load time
 * (define-env-client.ts fell back to the default). Always a deploy bug: the
 * served bundle skipped the start-time runtime env patch.
 */
function reportEnvPlaceholderLeaks(logger: EndpointLogger): void {
  const leaks = takeClientEnvPlaceholderLeaks();
  if (!leaks?.length) {
    return;
  }
  logger.error("[env] Unpatched runtime env placeholder reached the browser", {
    keys: leaks.join(", ").slice(0, 500),
    buildId: currentBuildId(),
    errorSource: "runtime-env-patch",
  });
}
