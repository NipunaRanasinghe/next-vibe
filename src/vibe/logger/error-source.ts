/**
 * Source attribution for uncaught browser errors. Pure (no DOM access) so it
 * runs in tests and on the server alike.
 *
 * In-app browsers, iOS Firefox reader mode, wallet extensions and Dark Reader
 * inject scripts into our page; their failures reach window.onerror like
 * ours. They are always reported (never dropped or downgraded), tagged with
 * an `errorSource` so a triager sees at a glance they are not our bundle, and
 * grouped into one error_logs row per class instead of one per route.
 */

export const ERROR_SOURCES = [
  /** Top frame is one of our script chunks (same origin). */
  "our-bundle",
  /** A chrome-/moz-/safari-extension:// frame or file. */
  "browser-extension",
  /** The message names a global that only an injected script defines. */
  "injected-global",
  /** "Script error." with no file/line: a cross-origin script hid its detail. */
  "opaque-cross-origin",
  /** A cross-origin script that reported in full (crossorigin attribute). */
  "third-party-script",
  /** Inline script, page document, or no usable location. */
  "inline-or-unknown",
] as const;

export type ErrorSource = (typeof ERROR_SOURCES)[number];

/**
 * Classes that are never our code: their reports group across routes (the
 * route stays on the row as metadata, it just doesn't split the fingerprint).
 */
export const FOREIGN_ERROR_SOURCES: ReadonlySet<ErrorSource> = new Set([
  "browser-extension",
  "injected-global",
  "opaque-cross-origin",
]);

/** True for an `errorSource` metadata value naming a foreign class. */
export function isForeignErrorSource(value: string | undefined): boolean {
  return FOREIGN_ERROR_SOURCES.has(
    ERROR_SOURCES.find((source) => source === value) ?? "our-bundle",
  );
}

export function scriptProxyFromFrame(
  topFrameUrl: string | null | undefined,
): "hammerhead" | "rewritten-script-url" | null {
  if (!topFrameUrl) {
    return null;
  }
  try {
    const { pathname } = new URL(topFrameUrl);
    if (pathname === "/rh-svc/hammerhead") {
      return "hammerhead";
    }
    // Proxies can encode the original script behind a session and resource
    // descriptor, sometimes rewriting the embedded protocol too.
    return /^\/[^/!]+!s![\w-]+\/(?:https?|_\w+):\/\//i.test(pathname)
      ? "rewritten-script-url"
      : null;
  } catch {
    return null;
  }
}

/** A bounded diagnostic for extension errors that have distinct causes. */
export function browserExtensionFailureKind(message: string): string | null {
  if (
    /Cannot read properties of (?:undefined|null) \(reading ['"]onMessage['"]\)/i.test(
      message,
    )
  ) {
    return "runtime-on-message-unavailable";
  }
  if (/\bExtension context invalidated\b/i.test(message)) {
    return "extension-context-invalidated";
  }
  return null;
}

/**
 * Globals that only injected scripts define, with who injects them. Matched
 * as a whole identifier in the error message. Keep this list small: only
 * names seen in our prod error log or documented injectors.
 */
export const INJECTED_GLOBALS: readonly {
  readonly name: string;
  readonly injector: string;
}[] = [
  {
    name: "__firefox__",
    injector: "Firefox for iOS (reader mode / page scripts)",
  },
  { name: "__gCrWeb", injector: "Chrome for iOS (WKWebView bridge)" },
  { name: "ethereum", injector: "crypto wallet extension (window.ethereum)" },
  { name: "DarkReader", injector: "Dark Reader extension" },
  {
    name: "webkit.messageHandlers",
    injector: "iOS in-app browser (WKWebView)",
  },
];

/**
 * Well-known browser extension IDs seen in prod error logs or widely installed
 * browser tooling. Used only for human-readable attribution alongside the raw
 * `extensionOrigin` (never to suppress or drop a report).
 */
export const KNOWN_BROWSER_EXTENSIONS: Readonly<Record<string, string>> = {
  nkbihfbeogaeaoehlefnkodbefgpgknn: "MetaMask",
  eppiocemhmnlbhjplcgkofciiegomcon: "Urban VPN Proxy",
  bfnaelmomeimhlpmgjnjophhpkkoljpa: "Phantom",
  acmacodkjbdgmoleebolmdjonilkdbch: "Rabby Wallet",
  hnfanknocfeofbddgcijnmhnfnkdnaad: "Coinbase Wallet",
  kbfnbcaeplbcioakkpcpgfkobkghlhen: "Grammarly",
  nngceckbapebfimnlniiiahkandclblb: "Bitwarden",
  aeblfdkhhhdcdjpifhhbdiojplfjncoa: "1Password",
  hdokiejnpimakedhajhdlcegeplioahd: "LastPass",
  eimadpbcbfnmbkopoojfekhnkhdbieeh: "Dark Reader",
  cfhdojbkjhnklbpkdaibdccddilifddb: "Adblock Plus",
  cjpalhdlnbpafiamejdnhcphjbkeiagm: "uBlock Origin",
};

export interface ErrorSourceInput {
  message: string;
  /** ErrorEvent.filename (may be empty). */
  filename?: string | null;
  /** ErrorEvent.lineno (0 when unknown). */
  lineno?: number | null;
  stack?: string | null;
  /** Origin of the page (e.g. "https://unbottled.ai"). */
  pageOrigin: string;
  /** Full URL of the current page, to recognise inline/document frames. */
  pageUrl?: string | null;
  iosBrave?: boolean;
  iosGlassiu?: boolean;
  xIosEmbeddedBrowser?: boolean;
  chromeIosGoogleTranslateFrame?: "present" | "seen-on-document";
}

type ChromeIosTranslationFailure = "startup" | "rejection" | "recursion";

export interface ErrorSourceResult {
  errorSource: ErrorSource;
  /** The injected global the message names (injected-global only). */
  injectedGlobal: string | null;
  /** Who injects it, human-readable (injected-global only). */
  injectedBy: string | null;
  /** Extension origin (browser-extension only). */
  extensionOrigin: string | null;
  /** Extension URL scheme (e.g. "chrome-extension", "moz-extension"). */
  extensionScheme: string | null;
  /** Which event field supplied the extension URL. */
  extensionUrlEvidence: "stack-url" | "event-filename" | null;
  /** Human-readable extension name when the ID is known (browser-extension only). */
  extensionName: string | null;
  /** Top stack frame URL (or the event file) the classification used. */
  topFrameUrl: string | null;
  /** Confirmed Chrome iOS page translator script signature. */
  chromeIosTranslationFailure?: ChromeIosTranslationFailure;
  /** Whether the translator frame is still present in this document. */
  chromeIosGoogleTranslateFrame?: ErrorSourceInput["chromeIosGoogleTranslateFrame"];
}

const EXTENSION_URL =
  /(((?:chrome|moz|safari|safari-web|ms-browser)-extension):\/\/([^/\s)]+))/;
/** First http(s) URL with :line:col in a V8 / JSC / SpiderMonkey stack. */
const STACK_FRAME_URL = /(https?:\/\/[^\s()@]+?):\d+(?::\d+)?/;
const SCRIPT_PATH =
  /(?:^\/_next\/|^\/@fs\/|^\/@vite\/|^\/@id\/|^\/node_modules\/|^\/src\/|\.(?:m?js|tsx?|jsx)$)/;
const MISSING_WEBVIEW_BRIDGE =
  /^(?:WebViewJavascriptBridge is not defined|Can't find variable: WebViewJavascriptBridge)$/;
export const X_IOS_CONFIG_INJECTOR = "X iOS embedded browser user script";
const WEBKIT_GAP_FILLER_STACK =
  /^updateGapFiller@(https?:\/\/[^\s]+):\d+:\d+\r?\nupdateFooterPositions@\1:\d+:\d+\r?\n@user-script:\d+:\d+:\d+\s*$/;
export const BRAVE_IOS_READER_INJECTOR = "Brave for iOS reader script";
const BRAVE_IOS_READER_ERRORS = new Set([
  "undefined is not an object (evaluating 'window.__firefox__.reader')",
  "Can't find variable: __firefox__",
]);
const WEBKIT_GLOBAL_DOCUMENT_FRAME =
  /^global code@(https?:\/\/[^\s]+):\d+:\d+\s*$/;
const GLASSIU_USERSCRIPT_INJECTOR = "Glassiu iOS userscript bridge";
const GLASSIU_MENU_TIMEOUT = "sparkGM timeout: GM.registerMenuCommand";
const WEBKIT_ANONYMOUS_DOCUMENT_FRAME = /^@(https?:\/\/[^\s]+):\d+:\d+\s*$/;
const CHROME_IOS_TRANSLATOR_STARTUP =
  /^uh@\r?\nth@\r?\nYr@\r?\nAs@\r?\n@\r?\n@\r?\nanonymous@\r?\n@(https?:\/\/[^\s]+):\d+:\d+\s*$/;
const CHROME_IOS_TRANSLATOR_REJECTION =
  /^@\r?\n@\r?\n@\r?\nEi@\r?\n@\r?\n@\r?\nPromise@\[native code\]\r?\nHi@\r?\nNx@(?:\r?\n@){4}\s*$/;
const CHROME_IOS_TRANSLATOR_NESTED_REJECTION =
  /^(?:@\r?\nEi@\r?\n@\r?\n@\r?\nPromise@\[native code\]\r?\nHi@\r?\n){3}Nx@(?:\r?\n@){4}\s*$/;
const CHROME_IOS_TRANSLATOR_SHORT_REJECTION = /^@\r?\nEi@\r?\n@\s*$/;
const CHROME_IOS_TRANSLATOR_RECURSION =
  /^@(?:\r?\n@){2,3}(?:\r?\nDk@\r?\nBk@){4,}(?:\r?\nDk@)?\s*$/;
const TRANSLATOR_PROPERTY_ERROR =
  "undefined is not an object (evaluating 'a.L')";

export function isChromeIosTranslationMessage(message: string): boolean {
  return (
    message === "ra" ||
    message === "Maximum call stack size exceeded." ||
    message === "Error: Na" ||
    message === "Error: Ma`prod" ||
    message === TRANSLATOR_PROPERTY_ERROR ||
    message === `TypeError: ${TRANSLATOR_PROPERTY_ERROR}`
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const INJECTED_GLOBAL_PATTERNS = INJECTED_GLOBALS.map((global) => ({
  ...global,
  pattern: new RegExp(`(?<![\\w$])${escapeRegExp(global.name)}(?![\\w$])`),
}));

function findInjectedGlobal(
  message: string,
): (typeof INJECTED_GLOBALS)[number] | null {
  for (const global of INJECTED_GLOBAL_PATTERNS) {
    if (global.pattern.test(message)) {
      return global;
    }
  }
  return null;
}

function parseUrl(raw: string, base: string): URL | null {
  try {
    return new URL(raw, base);
  } catch {
    return null;
  }
}

function stripHash(url: string): string {
  const hash = url.indexOf("#");
  return hash === -1 ? url : url.slice(0, hash);
}

function chromeIosTranslationFailure(
  input: ErrorSourceInput,
  stack: string,
  filename: string,
): ChromeIosTranslationFailure | undefined {
  if (!input.chromeIosGoogleTranslateFrame) {
    return undefined;
  }
  const eventFile = filename ? parseUrl(filename, input.pageOrigin) : null;
  if (
    eventFile &&
    (eventFile.origin !== input.pageOrigin ||
      SCRIPT_PATH.test(eventFile.pathname))
  ) {
    return undefined;
  }
  if (input.message === "ra") {
    const startupFrame = CHROME_IOS_TRANSLATOR_STARTUP.exec(stack)?.[1];
    const documentUrl = startupFrame
      ? parseUrl(startupFrame, input.pageOrigin)
      : null;
    if (
      documentUrl?.origin === input.pageOrigin &&
      !SCRIPT_PATH.test(documentUrl.pathname) &&
      stripHash(documentUrl.href) === stripHash(eventFile?.href ?? "")
    ) {
      return "startup";
    }
  }
  if (
    ((input.message === TRANSLATOR_PROPERTY_ERROR ||
      input.message === `TypeError: ${TRANSLATOR_PROPERTY_ERROR}`) &&
      CHROME_IOS_TRANSLATOR_REJECTION.test(stack)) ||
    (input.message === "Error: Na" &&
      CHROME_IOS_TRANSLATOR_SHORT_REJECTION.test(stack)) ||
    (input.message === "Error: Ma`prod" &&
      CHROME_IOS_TRANSLATOR_NESTED_REJECTION.test(stack))
  ) {
    return "rejection";
  }
  if (
    input.message === "Maximum call stack size exceeded." &&
    CHROME_IOS_TRANSLATOR_RECURSION.test(stack)
  ) {
    return "recursion";
  }
  return undefined;
}

/** Classify where an uncaught browser error came from. */
export function classifyErrorSource(
  input: ErrorSourceInput,
): ErrorSourceResult {
  const filename = input.filename ?? "";
  const stack = input.stack ?? "";
  const frameUrl = STACK_FRAME_URL.exec(stack)?.[1] ?? null;
  const topFrameUrl = frameUrl ?? (filename || null);
  const base: ErrorSourceResult = {
    errorSource: "inline-or-unknown",
    injectedGlobal: null,
    injectedBy: null,
    extensionOrigin: null,
    extensionScheme: null,
    extensionUrlEvidence: null,
    extensionName: null,
    topFrameUrl,
  };

  const extensionStackMatch = EXTENSION_URL.exec(stack);
  const extensionMatch = extensionStackMatch ?? EXTENSION_URL.exec(filename);
  if (extensionMatch?.[1]) {
    const scheme = extensionMatch[2] ?? null;
    const extensionId = extensionMatch[3]?.toLowerCase() ?? "";
    const extensionName = KNOWN_BROWSER_EXTENSIONS[extensionId] ?? null;
    return {
      ...base,
      errorSource: "browser-extension",
      extensionOrigin: extensionMatch[1],
      extensionScheme: scheme,
      extensionUrlEvidence: extensionStackMatch
        ? "stack-url"
        : "event-filename",
      extensionName,
    };
  }

  const translationFailure = chromeIosTranslationFailure(
    input,
    stack,
    filename,
  );
  if (translationFailure) {
    return {
      ...base,
      errorSource: "third-party-script",
      chromeIosTranslationFailure: translationFailure,
      chromeIosGoogleTranslateFrame: input.chromeIosGoogleTranslateFrame,
    };
  }

  if (input.iosGlassiu && input.message === GLASSIU_MENU_TIMEOUT) {
    const frame = WEBKIT_ANONYMOUS_DOCUMENT_FRAME.exec(stack)?.[1];
    const documentUrl = frame ? parseUrl(frame, input.pageOrigin) : null;
    const page = input.pageUrl
      ? parseUrl(input.pageUrl, input.pageOrigin)
      : null;
    if (
      documentUrl?.origin === input.pageOrigin &&
      !SCRIPT_PATH.test(documentUrl.pathname) &&
      stripHash(documentUrl.href) === stripHash(page?.href ?? "")
    ) {
      return {
        ...base,
        errorSource: "injected-global",
        injectedGlobal: "sparkGM",
        injectedBy: GLASSIU_USERSCRIPT_INJECTOR,
      };
    }
  }

  // Both functions report the original document URL even after client
  // navigation. The third frame identifies the WebKit user-script caller.
  if (input.message === "Can't find variable: CONFIG") {
    const gapFillerDocument = WEBKIT_GAP_FILLER_STACK.exec(stack)?.[1];
    if (gapFillerDocument) {
      const documentUrl = parseUrl(gapFillerDocument, input.pageOrigin);
      const eventUrl = filename ? parseUrl(filename, input.pageOrigin) : null;
      if (
        documentUrl?.origin === input.pageOrigin &&
        !SCRIPT_PATH.test(documentUrl.pathname) &&
        (!filename ||
          stripHash(eventUrl?.href ?? "") === stripHash(documentUrl.href))
      ) {
        return {
          ...base,
          errorSource: "injected-global",
          injectedGlobal: "CONFIG",
          injectedBy: input.xIosEmbeddedBrowser
            ? X_IOS_CONFIG_INJECTOR
            : "WebKit user script",
        };
      }
    }
  }

  // Before the location checks: iOS in-app scripts report the page URL (our
  // origin) as their file, so the location alone would look like ours.
  const injected = findInjectedGlobal(input.message);
  if (injected) {
    let injectedBy = injected.injector;
    if (injected.name === "__firefox__" && input.iosBrave) {
      // The Firefox-compatible global by itself does not identify which
      // script accessed it. Brave's reader failure has one document frame.
      const documentFrame = WEBKIT_GLOBAL_DOCUMENT_FRAME.exec(stack)?.[1];
      const documentUrl = documentFrame
        ? parseUrl(documentFrame, input.pageOrigin)
        : null;
      const eventUrl = filename ? parseUrl(filename, input.pageOrigin) : null;
      injectedBy =
        BRAVE_IOS_READER_ERRORS.has(input.message) &&
        documentUrl?.origin === input.pageOrigin &&
        !SCRIPT_PATH.test(documentUrl.pathname) &&
        stripHash(eventUrl?.href ?? "") === stripHash(documentUrl.href)
          ? BRAVE_IOS_READER_INJECTOR
          : "Brave for iOS (Firefox-compatible reader global)";
    }
    return {
      ...base,
      errorSource: "injected-global",
      injectedGlobal: injected.name,
      injectedBy,
    };
  }

  if (
    !filename &&
    !frameUrl &&
    !input.lineno &&
    /^script error\.?$/i.test(input.message.trim())
  ) {
    return { ...base, errorSource: "opaque-cross-origin" };
  }

  if (!topFrameUrl) {
    return base;
  }
  const url = parseUrl(topFrameUrl, input.pageOrigin);
  if (!url) {
    return base;
  }
  if (url.origin !== input.pageOrigin) {
    return { ...base, errorSource: "third-party-script" };
  }
  if (
    input.pageUrl &&
    stripHash(url.href) ===
      stripHash(parseUrl(input.pageUrl, input.pageOrigin)?.href ?? "")
  ) {
    // In-app hosts inject this native bridge into the document. An explicit
    // bundle or third-party frame still follows the normal location checks.
    if (MISSING_WEBVIEW_BRIDGE.test(input.message)) {
      return {
        ...base,
        errorSource: "injected-global",
        injectedGlobal: "WebViewJavascriptBridge",
        injectedBy: "In-app browser WebView bridge",
      };
    }
    return base;
  }
  return SCRIPT_PATH.test(url.pathname)
    ? { ...base, errorSource: "our-bundle" }
    : base;
}

/** Record whether a masked Flight error can be joined to a server render row. */
export function serverRenderErrorEvidence(error: Error):
  | {
      digest?: string;
      serverRenderDigestStatus: "numeric" | "empty" | "unattached" | "redacted";
    }
  | undefined {
  if (!error.message.startsWith("Minified React error #441;")) {
    return undefined;
  }
  // The decoder attaches the digest property for an error chunk. A serialized
  // Error value can produce the same message without attaching that property.
  if (!("digest" in error) || !Object.hasOwn(error, "digest")) {
    return { serverRenderDigestStatus: "unattached" };
  }
  const digest = error.digest;
  if (digest === undefined || digest === null || digest === "") {
    return { serverRenderDigestStatus: "empty" };
  }
  if (typeof digest === "string" && /^\d{1,12}$/.test(digest)) {
    return { digest, serverRenderDigestStatus: "numeric" };
  }
  // Non-numeric values can carry redirect paths.
  return { serverRenderDigestStatus: "redacted" };
}

/** "Uncaught error [injected-global: __firefox__]: ..." style message tag. */
export function errorSourceTag(result: ErrorSourceResult): string | null {
  switch (result.errorSource) {
    case "injected-global": {
      const name = result.injectedGlobal ?? "?";
      if (result.injectedBy === X_IOS_CONFIG_INJECTOR) {
        return `[injected-global: ${name} (X iOS)]`;
      }
      if (result.injectedBy === BRAVE_IOS_READER_INJECTOR) {
        return `[injected-global: ${name} (Brave iOS reader)]`;
      }
      if (result.injectedBy === GLASSIU_USERSCRIPT_INJECTOR) {
        return `[injected-global: ${name} (Glassiu iOS)]`;
      }
      return `[injected-global: ${name}]`;
    }
    case "browser-extension": {
      const origin = result.extensionOrigin ?? "?";
      return result.extensionName
        ? `[browser-extension: ${result.extensionName} (${origin})]`
        : `[browser-extension: ${origin}]`;
    }
    case "opaque-cross-origin":
      return "[opaque-cross-origin]";
    case "third-party-script":
      return result.chromeIosTranslationFailure
        ? "[third-party-script: Google Translate for Chrome iOS]"
        : null;
    case "our-bundle":
    case "inline-or-unknown":
      return null;
    default: {
      const exhaustive: never = result.errorSource;
      return exhaustive;
    }
  }
}
