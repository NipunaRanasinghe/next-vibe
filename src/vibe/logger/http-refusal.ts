import { decodeJwt } from "jose/jwt/decode";
import type { NextRequest } from "next-vibe/ui/lib/request";

import {
  AUTH_TOKEN_COOKIE_NAME,
  BEARER_LEAD_ID_SEPARATOR,
  LEAD_ID_COOKIE_NAME,
} from "@/env/constants";

import { coreEnv } from "../core/env";
import type { CountryLanguage } from "../core/i18n/core/config";
import type { VerifiedCrawlerId } from "../identity/middleware/lead-id/verified-crawler";
import { serverSystemEnv } from "../platforms/web/env";
import { hashHttpRefusalGroup } from "./fingerprint-identity";
import {
  forwardedHttpClientIp,
  readProxyCallerAddress,
} from "./http-client-address";
import { OperationalOutcome } from "./operational-outcomes";
import { PAGE_BUILD_HEADER_NAME, readPageBuildId } from "./page-build-header";
import { userAgentFamily } from "./request-diagnostics";
import type { EndpointLogger, LoggerMetadata } from "./types";

const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const SESSION_JWT = /^[\w-]+\.[\w-]+\.[\w-]+$/;
const SERVER_GROUP = Symbol.for("next-vibe.logger.http-refusal-group");

type CallerOrigin =
  | "app"
  | "extension"
  | "other-web"
  | "opaque"
  | "other"
  | null;

type CallerIdentity = { userId: string | null; leadId: string | null };
export type HttpCaller = CallerIdentity & {
  ip: string | null;
  ipSource: "ha-edge" | "proxy-peer" | "unavailable" | "forwarded";
  presentedLeadId: string | null;
  userAgentFamily: string;
  userAgentPresent?: boolean;
  cookieHeaderPresent: boolean;
  sessionCookiePresent: boolean;
  leadCookiePresent: boolean;
  authorizationPresent: boolean;
  reportedPageBuildId: string | null;
  requestContext?: {
    origin: CallerOrigin;
    referer: CallerOrigin;
    fetchSite: string | null;
    fetchMode: string | null;
    fetchDestination: string | null;
    edgeClientHint: boolean;
    electronUserAgent: boolean;
    /** The user agent names a general-purpose HTTP tool ({@link HTTP_TOOL_USER_AGENT}). */
    httpToolUserAgent?: boolean;
    /**
     * An API credential other than our session token: a Bearer token that is
     * not a session JWT, or an `x-api-key` header. The OpenAI/Anthropic
     * compatible API's customers send their key this way from curl or
     * python-requests.
     */
    apiCredentialPresent?: boolean;
  };
};
export type HttpRefusalLog = {
  [SERVER_GROUP]: string;
  httpRefusalGroup: string;
  httpRefusalClass: string;
  httpCaller: HttpCaller;
  presentedLeadTag?: string;
};

/** Browsers that attach Sec-Fetch-* metadata to every HTTPS request they send. */
const FETCH_METADATA_BROWSER_FAMILIES = new Set([
  "chrome",
  "chrome-mobile",
  "edge",
  "edge-mobile",
  "opera",
  "opera-mobile",
  "firefox",
  "firefox-mobile",
]);

/** True for user agent families that always send Sec-Fetch-* over HTTPS. */
export function sendsFetchMetadata(family: string): boolean {
  return FETCH_METADATA_BROWSER_FAMILIES.has(family);
}

/**
 * A caller whose user agent claims Chromium or Firefox but whose request has
 * none of the fetch metadata those browsers attach to every HTTPS request
 * and no page build header (our web client sends it on every same-origin
 * call). No first-party client sends this: the native app, CLI and remote
 * instances do not claim a browser user agent. It is a script reusing a
 * browser user agent (prod `frD_eY1kXDUEfdZa` GET `chat/threads/1`,
 * `I0tkwHRmfVL67Qj0` urlencoded login POST). A copied Origin or Referer does
 * not make it a browser: prod `tjRQnJXc890zc0xT`, `YY8d1aGxN0MsRw2D` and
 * `UHSeZQDbi0XF6yWP` (2026-12-11 01:28-01:38) were one session replaying
 * ai-stream and thread reads with a Chrome user agent, our Origin and
 * Referer, a stale CSRF header and no fetch metadata or build header.
 */
export function isBrowserImpersonatingScript(caller: HttpCaller): boolean {
  const context = caller.requestContext;
  return (
    context !== undefined &&
    FETCH_METADATA_BROWSER_FAMILIES.has(caller.userAgentFamily) &&
    caller.reportedPageBuildId === null &&
    context.fetchSite === null &&
    context.fetchMode === null &&
    context.fetchDestination === null &&
    !context.electronUserAgent
  );
}

/**
 * User agents of general-purpose HTTP tools that none of our clients send:
 * the web app runs in a browser and sends the page build header, the native
 * app sends okhttp or CFNetwork, the CLI and remote instances send Bun's.
 */
const HTTP_TOOL_USER_AGENT =
  /^(?:curl|wget|python-requests|python-urllib|python-httpx|aiohttp|go-http-client|libwww-perl|httpie|postmanruntime|insomnia|apache-httpclient|java|scrapy|guzzlehttp|ruby)\//i;

/**
 * A caller that reports browser fetch metadata for a same-origin script
 * request (`fetch()`/XHR: mode cors, destination empty) but lacks the page
 * build header. Every own-endpoint call of the web client goes through
 * `callApi` (raw `fetch()` is banned), and `callApi` adds that header to each
 * same-origin request, so a request without it was not made by our client
 * code: someone replays or forges the request from another tool with browser
 * headers. Images, documents and beacons (no-cors / navigate) cannot carry
 * custom headers and are not matched. Prod 2026-12-09 05:55 and 06:07: two
 * ai-stream POSTs with `threadId: null` and with only `threadId` and
 * `userMessageId`, same IP, a fresh lead per request (the first request of
 * the context, no page load before it).
 */
export function isForgedBrowserScriptRequest(caller: HttpCaller): boolean {
  const context = caller.requestContext;
  return (
    context !== undefined &&
    FETCH_METADATA_BROWSER_FAMILIES.has(caller.userAgentFamily) &&
    caller.reportedPageBuildId === null &&
    context.fetchSite === "same-origin" &&
    context.fetchMode === "cors" &&
    context.fetchDestination === "empty" &&
    context.origin === "app" &&
    !context.electronUserAgent
  );
}

/**
 * A caller whose user agent names curl, wget, python-requests or a similar
 * HTTP tool, without our page build header. A cookie or a session token does
 * not make it ours: such a script keeps the lead cookie we set on its first
 * call and may hold the session of an account it created (prod 2026-12-07
 * 185.228.3.0/24: curl walking chat, credits, newsletter and login routes
 * with a cookie jar and a fresh account). Its rejected request got the
 * correct 400/403 answer, so it is counted, not logged as our failure.
 * An API key does: customers of the OpenAI/Anthropic compatible API call it
 * from exactly these tools, and their rejected requests stay visible.
 */
export function isThirdPartyHttpToolCaller(caller: HttpCaller): boolean {
  const context = caller.requestContext;
  return (
    context?.httpToolUserAgent === true &&
    context.apiCredentialPresent !== true &&
    caller.reportedPageBuildId === null &&
    !context.electronUserAgent
  );
}

/**
 * The counted outcome for a rejected request from a caller that is provably
 * not one of our clients, or null when the rejection may concern our own
 * client and keeps its error or warning.
 */
export function foreignScriptRejectionOutcome(
  caller: HttpCaller | undefined,
):
  | typeof OperationalOutcome.BROWSER_IMPERSONATING_SCRIPT_REJECTED
  | typeof OperationalOutcome.HTTP_TOOL_REQUEST_REJECTED
  | null {
  if (caller === undefined) {
    return null;
  }
  if (
    isBrowserImpersonatingScript(caller) ||
    isForgedBrowserScriptRequest(caller)
  ) {
    return OperationalOutcome.BROWSER_IMPERSONATING_SCRIPT_REJECTED;
  }
  return isThirdPartyHttpToolCaller(caller)
    ? OperationalOutcome.HTTP_TOOL_REQUEST_REJECTED
    : null;
}

/**
 * A customer's API key call from an HTTP tool (curl, python-requests: never
 * our Bun CLI or remote instances) to the OpenAI-compatible surface (`v1/*`)
 * whose JSON body is an empty object. API key rejections stay visible because a
 * wrong field name can mean our docs are wrong; an empty body names no field
 * at all, so its 400 (which lists the required fields) is the whole answer
 * (prod `6Y_9Ban-z1RB6wng` 2026-12-09: v1/music with `{}` from a new key).
 */
export function emptyApiKeyBodyRejectionOutcome(
  caller: HttpCaller | undefined,
  endpointPath: string,
  bodyIsEmptyObject: boolean,
): typeof OperationalOutcome.API_KEY_EMPTY_BODY_REJECTED | null {
  return bodyIsEmptyObject &&
    caller?.requestContext?.apiCredentialPresent === true &&
    caller.requestContext.httpToolUserAgent === true &&
    caller.reportedPageBuildId === null &&
    endpointPath.startsWith("v1/")
    ? OperationalOutcome.API_KEY_EMPTY_BODY_REJECTED
    : null;
}

/** User agents no browser sends: HTTP libraries and unknown tools. */
const NON_BROWSER_FAMILIES = new Set(["script", "other"]);

/**
 * A caller that is not a client of ours: a script posing as Chromium or
 * Firefox ({@link isBrowserImpersonatingScript}), or a client without any
 * browser user agent that presents no credentials at all (no cookie, no
 * Authorization) and no fetch metadata, origin, referer or page build header.
 * Every browser names Chrome, Firefox or Safari in its user agent and our
 * pages send the build header; the native app, CLI and remote instances
 * present Authorization or a cookie. So neither shape is one of our clients
 * (prod `_tYrq77lkma1gUnS` / `j0n461orP0hAqWSU`: a scanner walking API routes).
 */
export function isNonBrowserScriptCaller(caller: HttpCaller): boolean {
  if (isBrowserImpersonatingScript(caller)) {
    return true;
  }
  const context = caller.requestContext;
  return (
    context !== undefined &&
    NON_BROWSER_FAMILIES.has(caller.userAgentFamily) &&
    !caller.cookieHeaderPresent &&
    !caller.authorizationPresent &&
    caller.reportedPageBuildId === null &&
    context.fetchSite === null &&
    context.fetchMode === null &&
    context.fetchDestination === null &&
    context.origin === null &&
    context.referer === null &&
    !context.electronUserAgent
  );
}

function loggableId(value: string | undefined | null): string | null {
  return value && ID.test(value) ? value.toLowerCase() : null;
}

/** Link refused requests across peer addresses using the asserted cookie. */
export function presentedLeadDiagnosticTag(
  caller: HttpCaller | undefined,
): string | undefined {
  const leadId = loggableId(caller?.presentedLeadId);
  return leadId
    ? hashHttpRefusalGroup("presented-lead-cookie", [leadId])
    : undefined;
}

function classifyCallerOrigin(
  value: string | null,
  appOrigin: string | undefined,
): CallerOrigin {
  if (value === null) {
    return null;
  }
  if (value === "null") {
    return "opaque";
  }
  const parsed = URL.parse(value);
  if (parsed?.protocol === "http:" || parsed?.protocol === "https:") {
    return parsed.origin === appOrigin ? "app" : "other-web";
  }
  if (
    parsed?.protocol === "chrome-extension:" ||
    parsed?.protocol === "moz-extension:" ||
    parsed?.protocol === "safari-web-extension:"
  ) {
    return "extension";
  }
  return "other";
}

function hasApiCredential(headers: Headers): boolean {
  if (headers.has("x-api-key")) {
    return true;
  }
  const authorization = headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return false;
  }
  const token = authorization.slice(7).split(BEARER_LEAD_ID_SEPARATOR, 1)[0];
  return token !== undefined && token.length > 0 && !SESSION_JWT.test(token);
}

export function describeHttpCaller(
  request: NextRequest,
  identity?: CallerIdentity,
): HttpCaller {
  const leadCookie = request.cookies.get(LEAD_ID_COOKIE_NAME)?.value;
  const address: Pick<HttpCaller, "ip" | "ipSource"> =
    serverSystemEnv.HA_DB_ADMISSION && !serverSystemEnv.VIBE_DISABLE_PROXY
      ? readProxyCallerAddress(request.headers)
      : { ip: forwardedHttpClientIp(request.headers), ipSource: "forwarded" };
  const headers = request.headers;
  const userAgent = headers.get("user-agent");
  const appOrigin = URL.parse(coreEnv.NEXT_PUBLIC_APP_URL)?.origin;
  const fetchSite = headers.get("sec-fetch-site");
  const fetchMode = headers.get("sec-fetch-mode");
  const fetchDestination = headers.get("sec-fetch-dest");
  return {
    ip: address.ip,
    ipSource: address.ipSource,
    userId: loggableId(identity?.userId),
    leadId: loggableId(identity?.leadId),
    // A cookie alone is an assertion, even if its format is valid.
    presentedLeadId: loggableId(leadCookie),
    userAgentFamily: userAgentFamily(userAgent),
    userAgentPresent: Boolean(userAgent?.trim()),
    cookieHeaderPresent: headers.has("cookie"),
    sessionCookiePresent: request.cookies.has(AUTH_TOKEN_COOKIE_NAME),
    leadCookiePresent: request.cookies.has(LEAD_ID_COOKIE_NAME),
    authorizationPresent: headers.has("authorization"),
    reportedPageBuildId: readPageBuildId(headers.get(PAGE_BUILD_HEADER_NAME)),
    // These are client-supplied hints. Keep only fixed categories and never
    // use them to grant access or to change the refusal fingerprint.
    requestContext: {
      origin: classifyCallerOrigin(headers.get("origin"), appOrigin),
      referer: classifyCallerOrigin(headers.get("referer"), appOrigin),
      fetchSite:
        ["same-origin", "same-site", "cross-site", "none"].find(
          (site) => site === fetchSite,
        ) ?? null,
      fetchMode:
        ["cors", "navigate", "no-cors", "same-origin", "websocket"].find(
          (mode) => mode === fetchMode,
        ) ?? null,
      fetchDestination:
        ["empty", "document", "iframe", "image", "script", "worker"].find(
          (destination) => destination === fetchDestination,
        ) ?? null,
      edgeClientHint: (headers.get("sec-ch-ua") ?? "").includes(
        '"Microsoft Edge"',
      ),
      electronUserAgent: /\bElectron\//.test(userAgent ?? ""),
      httpToolUserAgent: HTTP_TOOL_USER_AGENT.test(userAgent ?? ""),
      apiCredentialPresent: hasApiCredential(headers),
    },
  };
}

/**
 * Why a presented session token did not verify, read from the token alone
 * without trusting it: `expired` (its `exp` lies in the past: a browser drops
 * the cookie at the same moment, a script's cookie jar replays it), `malformed`
 * (not a JWT) or `unverified` (well formed and unexpired, yet the signature or
 * payload failed: forged or signed by another instance).
 */
export type SessionTokenState =
  | "absent"
  | "malformed"
  | "expired"
  | "unverified";

export function readSessionTokenState(
  request: NextRequest,
  nowMs: number = Date.now(),
): SessionTokenState {
  const token = request.cookies.get(AUTH_TOKEN_COOKIE_NAME)?.value;
  if (!token) {
    return "absent";
  }
  if (token.length > 4096 || !SESSION_JWT.test(token)) {
    return "malformed";
  }
  try {
    const { exp } = decodeJwt(token);
    return typeof exp === "number" && exp * 1000 <= nowMs
      ? "expired"
      : "unverified";
  } catch {
    return "malformed";
  }
}

/** Early refusals happen before route auth. Verify a session without any DB or cookie writes. */
export async function verifyHttpCallerSession(
  request: NextRequest,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<CallerIdentity | undefined> {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ")
    ? authorization.slice(7).split(BEARER_LEAD_ID_SEPARATOR, 1)[0]
    : request.cookies.get(AUTH_TOKEN_COOKIE_NAME)?.value;
  if (!token || token.length > 4096 || !SESSION_JWT.test(token)) {
    return undefined;
  }
  const auth = await import("../identity/auth/repository").catch(
    () => undefined,
  );
  if (!auth) {
    return undefined;
  }
  const verified = await auth.AuthRepository.verifyJwt(token, logger, locale);
  return verified.success
    ? { userId: verified.data.id, leadId: verified.data.leadId }
    : undefined;
}

export function httpRefusalMetadata(
  refusalClass: string,
  caller: HttpCaller,
  cohort?: "source-ip" | { verifiedTelemetryCrawler: VerifiedCrawlerId | null },
  /**
   * Stable request shape (route, reason, client family). When given it
   * replaces the caller in the group, so one refusal class on one route is one
   * row however many callers hit it. The caller stays in the stored sample.
   */
  shape?: readonly (string | number | boolean | null)[],
): HttpRefusalLog {
  const callerKey =
    cohort === "source-ip"
      ? ["ip", caller.ip]
      : cohort
        ? ["bot-telemetry", cohort.verifiedTelemetryCrawler]
        : shape !== undefined
          ? ["shape", ...shape]
          : caller.userId
            ? ["user", caller.userId]
            : caller.leadId
              ? ["lead", caller.leadId]
              : caller.ip
                ? ["ip", caller.ip]
                : ["unattributed", caller.userAgentFamily];
  const group = hashHttpRefusalGroup(refusalClass, callerKey);
  return {
    [SERVER_GROUP]: group,
    httpRefusalGroup: group,
    httpRefusalClass: refusalClass,
    httpCaller: caller,
    presentedLeadTag: presentedLeadDiagnosticTag(caller),
  };
}

/** Client-log reports may supply arbitrary metadata. Only use server groups. */
export function httpRefusalFingerprint(
  metadata: readonly LoggerMetadata[],
): string | undefined {
  for (const entry of metadata) {
    if (entry && typeof entry === "object" && SERVER_GROUP in entry) {
      const key = entry[SERVER_GROUP];
      if (typeof key === "string") {
        return key;
      }
    }
  }
  return undefined;
}
