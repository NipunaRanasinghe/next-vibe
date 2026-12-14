/**
 * Next-Vibe Middleware System
 *
 * This file exports the middleware system for Next.js applications.
 */
import { createHash } from "node:crypto";

import type { NextRequest, NextResponse } from "next-vibe/ui/lib/request";
import { NextResponse as NextResponseClass } from "next-vibe/ui/lib/request";

import {
  AUTH_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  CSRF_TOKEN_HEADER_NAME,
  LEAD_ID_COOKIE_NAME,
  REQUEST_ID_HEADER_NAME,
} from "@/env/constants";
import { configScopedTranslation } from "@/env/i18n";
import { compareCanonicalRedirectPath } from "@/seo/compare-canonical-redirect";
import { legacyRedirectPath, pathAfterLocale } from "@/seo/legacy-routes";
import { authPageHref } from "@/user/public/login/callback-url";

import {
  DOWNLOAD_NAME_PARAM,
  sanitizeDownloadName,
} from "../../../agent/chat/storage/download-name";
import {
  parseStorageFileRef,
  repairMangledStorageUrl,
} from "../../../agent/chat/storage/storage-url";
import {
  CORTEX_DOWNLOAD_PARAM,
  cortexDownloadUrl,
} from "../../../agent/cortex/_shared/document-download";
import { SKILL_AVATAR_STORAGE_NAMESPACE } from "../../../agent/skills/constants";
import { coreEnv } from "../../../core/env";
import {
  type CountryLanguage,
  CountryLanguageValues,
} from "../../../core/i18n/core/config";
import { canonicalSeoLocale } from "../../../core/i18n/core/seo-locales";
import { scopedTranslation as sharedTranslation } from "../../../core/i18n/shared";
import { matchesAppOrigin } from "../../../core/route/csrf";
import {
  recordHttpRefusal,
  refusalGuardEvidence,
  refusalGuardIp,
  refusalGuardResponse,
  refusalGuardRetryAfter,
  reportBlockedPageRequest,
} from "../../../core/route/refusal-guard";
import { ErrorResponseTypes, fail } from "../../../core/route/response.schema";
import { parseError } from "../../../core/utils/parse-error";
import { Environment, VibeMode } from "../../../env/env-util";
import { SetupStatusRepository } from "../../../env/settings/setup-status";
import { isGoogleUserTriggeredFetcher } from "../../../identity/middleware/lead-id/crawler-ranges";
import {
  checkLeadId,
  createLeadId,
  getLeadIdFromRequest,
  isLeadIdValid,
  leadFailureResponse,
  LeadIdCheckResult,
  redeemExchangeToken,
  updateLeadLocale,
  UUID_REGEX,
} from "../../../identity/middleware/lead-id/index";
import {
  matchDeclaredCrawler,
  verifyCrawler,
} from "../../../identity/middleware/lead-id/verified-crawler";
import {
  DOCUMENT_LEAD_HEADER,
  getVisitorTelemetryEndpoint,
  readDocumentLeadState,
  readTelemetryProxyCookieState,
  TELEMETRY_PROXY_COOKIE_HEADER,
} from "../../../logger/document-lead-timing";
import {
  describeHttpCaller,
  httpRefusalMetadata,
  isBrowserImpersonatingScript,
  isThirdPartyHttpToolCaller,
  readSessionTokenState,
  verifyHttpCallerSession,
} from "../../../logger/http-refusal";
import { OperationalOutcome } from "../../../logger/operational-outcomes";
import { PAGE_BUILD_HEADER_NAME } from "../../../logger/page-build-header";
import {
  identifyBrowserAutomation,
  sanitizeRoutePath,
  userAgentFamily,
  userAgentProduct,
} from "../../../logger/request-diagnostics";
import { createEndpointLogger } from "../../../logger/server";
import {
  DOCUMENT_EDGE_REQUEST_HEADER,
  GUEST_LEAD_DB_BUDGET_MS,
  readEdgeRequestId,
} from "../../../realtime/core/proxy-timing";
import { VIBE_FRAME_MOUNT_API_PATH } from "../../vibe-frame/mount/constants";
import {
  isRendererWarmupRequest,
  RENDERER_WARMUP_HEADER,
} from "../renderer-warmup-token";
import type { LanguageMiddlewareOptions } from "./language/index";
import { buildLocaleRedirectPath, detectLocale } from "./language/index";
import { isPublicDocumentPath } from "./public-document";
import { matchRegisteredApiRoute } from "./registered-api-route";
import {
  extractLocaleFromPath,
  isPublicRootDocumentPath,
  isPublicStatusApiRead,
  shouldSkipPath,
  V1_API_PATH_REGEX,
} from "./utils";
import {
  firstPageTouch,
  isVisitMeasurementPage,
  landingTouch,
} from "./visit-measurement";

/**
 * HTTP stacks of our own non-browser clients: the native app (iOS CFNetwork,
 * Android okhttp, Dart) and the CLI / remote instances (Bun). A
 * credentialless write from them may be our own client failing to carry its
 * identity, so it is never counted as a script.
 */
const FIRST_PARTY_HTTP_STACK_USER_AGENT = /\b(?:CFNetwork|okhttp|Dart|Bun)\b/i;

/**
 * Add CORS headers to API responses so cross-origin clients (e.g. a local
 * instance connecting to the cloud) can read the response body and headers.
 */
function addCorsHeaders(
  request: NextRequest,
  response: NextResponse,
  path: string,
): void {
  if (!path.startsWith("/api/")) {
    return;
  }
  const origin = request.headers.get("origin") ?? "*";
  response.headers.set("Access-Control-Allow-Origin", origin);
  response.headers.set(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  );
  response.headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-CSRF-Token, X-CSRF-Retry, X-Request-Id",
  );
  response.headers.set("Access-Control-Allow-Credentials", "true");
}

/**
 * Ensure a CSRF double-submit cookie is present on every page/API response.
 * The cookie is NOT HttpOnly so client-side JS can read it and echo it as the
 * X-CSRF-Token request header. The server validates header === cookie.
 *
 * We reuse an existing token if valid; otherwise mint a fresh one.
 */
function stampCsrfCookie(request: NextRequest, response: NextResponse): void {
  const existing = request.cookies.get(CSRF_TOKEN_COOKIE_NAME)?.value;
  const token =
    existing && existing.length >= 32
      ? existing
      : crypto.randomUUID().replaceAll("-", "");

  response.cookies.set({
    name: CSRF_TOKEN_COOKIE_NAME,
    value: token,
    httpOnly: false, // Must be readable by JS for the double-submit pattern
    path: "/",
    secure:
      coreEnv.NODE_ENV === Environment.PRODUCTION && !coreEnv.IS_PREVIEW_MODE,
    sameSite: "strict" as const,
    maxAge: 24 * 60 * 60, // 1 day - refreshed on every request
  });
}

/**
 * Main middleware function that handles both language detection and leadId tracking
 *
 * @param request The incoming request
 * @param options Language middleware options
 * @returns Response with appropriate redirects and cookies set
 */
export async function middleware(
  request: NextRequest,
  options: LanguageMiddlewareOptions,
): Promise<NextResponse> {
  const path = request.nextUrl.pathname;

  // Public root documents have their own handlers and need no locale or lead.
  if (isPublicRootDocumentPath(path)) {
    return NextResponseClass.next();
  }

  // Reconstruct the public origin from proxy headers so redirects in TanStack
  // dev mode point to port 3000 (proxy) rather than port 3100 (internal Vite).
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") ?? "http";
  const publicOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : new URL(request.url).origin;

  // Models mangle chat-file links by dropping the /files segment
  // (/threads/{threadId}/{fileId}.mp3). Send those to the real file route,
  // which runs the existing/permission checks itself (strict pattern: UUIDs
  // + media extension, so no real thread route can match).
  const repairedFilePath = repairMangledStorageUrl(path);
  if (repairedFilePath) {
    return NextResponseClass.redirect(
      new URL(`${repairedFilePath}${request.nextUrl.search}`, publicOrigin),
      308,
    );
  }

  // Skip for static files — Next.js serves these directly.
  // For bare-root paths with a file extension (e.g. /favicon.png, /logo.jpg) that
  // have no locale prefix, return 404 immediately: they matched the [locale] catch-all
  // only because no real static file exists at that path. Routes under a locale
  // (e.g. /en-US/files/thread/image.png) start with a locale segment and never
  // reach this branch. API routes carry the locale after /api/: chat files are
  // served at /api/{locale}/vibe/agent/chat/threads/files/{threadId}/{id}.png,
  // and without the /api/ form here every png/jpg/svg chat file got an empty
  // 404 from this line on the Next.js build (prod 2026-11-14/15: generated and
  // uploaded images never loaded, while .mp3/.webp files reached the handler).
  // Vite handles source modules before application routing. A missing module
  // can still reach us during HMR, and redirecting it to a locale cannot find it.
  const devSourceModule =
    coreEnv.NODE_ENV === Environment.DEVELOPMENT &&
    path.startsWith("/src/") &&
    /\.(?:[cm]?ts|tsx|jsx|[cm]js)$/.test(path);
  if (shouldSkipPath(path) || devSourceModule) {
    const hasFileExtension = /\.[a-zA-Z0-9]{2,5}$/.test(path);
    const hasLocalePrefix = /^\/(?:api\/)?[a-z]{2}-[A-Z]+\//.test(path);
    if (hasFileExtension && !hasLocalePrefix) {
      return new NextResponseClass(null, { status: 404 });
    }
    return NextResponseClass.next();
  }

  // CORS preflight for API routes - needed so cross-origin clients (e.g. a
  // local instance calling the cloud login endpoint) can complete the request.
  if (request.method === "OPTIONS" && path.startsWith("/api/")) {
    return new NextResponseClass(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods":
          "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization, X-CSRF-Token, X-CSRF-Retry, X-Request-Id, Cookie",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  // Guests on the web build land on the story page, never on a bare locale.
  const storyHome =
    coreEnv.NEXT_PUBLIC_VIBE_MODE !== VibeMode.AGENT &&
    !request.cookies.has(AUTH_TOKEN_COOKIE_NAME) &&
    !SetupStatusRepository.isPending();
  const redirectOptions = {
    storyHome,
    retiredSkillPreviews:
      coreEnv.NODE_ENV === Environment.PRODUCTION &&
      (request.method === "GET" || request.method === "HEAD"),
  };
  const isApiPath = path === "/api" || path.startsWith("/api/");
  const publicBaseUrl = configScopedTranslation
    .scopedT("en-GLOBAL")
    .t("websiteUrl")
    .replace(/\/+$/, "");

  const withCanonicalHeader = (
    response: NextResponse,
    canonicalPath: string,
  ): NextResponse => {
    response.headers.set(
      "Link",
      `<${publicBaseUrl}${canonicalPath}>; rel="canonical"`,
    );
    return response;
  };

  const redirectComparePair = (
    locale: CountryLanguage,
    target: string,
    status: 301 | 307,
  ): NextResponse => {
    const url = new URL(`/${locale}${target}`, publicOrigin);
    url.search = request.nextUrl.search;
    return withCanonicalHeader(
      NextResponseClass.redirect(url, status),
      `/${canonicalSeoLocale(locale)}${target}`,
    );
  };

  // Step 1: Locale redirect. A locale-shaped first segment (/en/, /fr-FR/,
  // /en-us/) is REPLACED by the negotiated locale, any other path is prefixed.
  // One redirect, query string kept (?ref= track links survive).
  const localeRedirect = detectLocale(request, options);
  if (localeRedirect) {
    const destination = buildLocaleRedirectPath(path, localeRedirect);
    // `/` negotiates the visitor's locale (cookie, browser, country): a
    // temporary redirect, straight to that language's canonical SEO story page.
    if (path === "/") {
      const targetPath = storyHome
        ? `/${canonicalSeoLocale(localeRedirect.locale)}/story`
        : destination;
      const rootUrl = new URL(targetPath, publicOrigin);
      rootUrl.search = request.nextUrl.search;
      const response = NextResponseClass.redirect(rootUrl);
      return storyHome ? withCanonicalHeader(response, targetPath) : response;
    }
    const destinationRest = pathAfterLocale(destination, localeRedirect.locale);
    if (!isApiPath) {
      const compareTarget = await compareCanonicalRedirectPath(destinationRest);
      if (compareTarget !== null) {
        return redirectComparePair(
          localeRedirect.locale,
          compareTarget,
          localeRedirect.permanent ? 301 : 307,
        );
      }
    }

    // Old routes and bare locales resolve in this same hop. The redirect is
    // permanent when the target no longer depends on negotiation: a casing
    // fix or a bare language (/de -> /de-DE), or a canonical-locale target
    // for a supported language (/de-us/about-us -> /de-DE/story/about-us).
    const legacyTarget = isApiPath
      ? null
      : legacyRedirectPath(
          localeRedirect.locale,
          destinationRest,
          redirectOptions,
        );
    const sameLanguage =
      localeRedirect.replaceSegment &&
      localeRedirect.locale.split("-")[0] ===
        (path.split("/").find(Boolean) ?? "").slice(0, 2).toLowerCase();
    const canonicalPrefix = `/${canonicalSeoLocale(localeRedirect.locale)}/`;
    const isCanonicalTarget =
      legacyTarget !== null && legacyTarget.startsWith(canonicalPrefix);
    const permanent =
      localeRedirect.permanent || (sameLanguage && isCanonicalTarget);
    const targetPath = legacyTarget ?? destination;
    const redirectUrl = new URL(targetPath, publicOrigin);
    redirectUrl.search = request.nextUrl.search;
    const response = NextResponseClass.redirect(
      redirectUrl,
      permanent ? 308 : 307,
    );
    return isCanonicalTarget
      ? withCanonicalHeader(response, targetPath)
      : response;
  }

  // Step 2: Extract locale from path for leadId middleware
  const extractedLocale = extractLocaleFromPath(path);
  const locale =
    (extractedLocale
      ? Object.values(CountryLanguageValues).find((v) => v === extractedLocale)
      : undefined) ?? options.defaultLocale;
  const guardIp = isApiPath ? refusalGuardIp(request) : null;
  const retryAfter = refusalGuardRetryAfter(guardIp);
  if (retryAfter) {
    reportBlockedPageRequest(
      request,
      sanitizeRoutePath(path).split("/").slice(3).join("/"),
      retryAfter,
      createEndpointLogger(false, locale),
    );
    const response = refusalGuardResponse(
      retryAfter,
      readEdgeRequestId(
        request.headers.get(REQUEST_ID_HEADER_NAME) ?? undefined,
      ),
      locale,
    );
    addCorsHeaders(request, response, path);
    return response;
  }

  // Old routes (/<locale>/about-us, /<locale>/login, /<locale>/story/compare)
  // and bare locale roots (/de-DE, /en-US -> canonical /story): one permanent
  // hop to the canonical target.
  const restAfterLocale = pathAfterLocale(path, locale);
  const legacyTarget = isApiPath
    ? null
    : legacyRedirectPath(locale, restAfterLocale, redirectOptions);
  if (legacyTarget !== null && legacyTarget !== path) {
    const response = NextResponseClass.redirect(
      new URL(`${legacyTarget}${request.nextUrl.search}`, publicOrigin),
      308,
    );
    const canonicalPrefix = `/${canonicalSeoLocale(locale)}/`;
    return legacyTarget.startsWith(canonicalPrefix)
      ? withCanonicalHeader(response, legacyTarget)
      : response;
  }

  if (!isApiPath) {
    const compareTarget = await compareCanonicalRedirectPath(restAfterLocale);
    if (compareTarget !== null) {
      return redirectComparePair(locale, compareTarget, 301);
    }
  }

  // Step 3: Frame routes - redeem exchange token (?et=) before any lead check.
  // The embed script called the config API (credentials: include), which minted
  // a short-lived token encoding lead_id + optional auth JWT. We redeem it here,
  // set the real httpOnly cookies, then pass through - no redirect needed.
  if (path.includes("/frame/")) {
    const et = request.nextUrl.searchParams.get("et");
    if (et) {
      const payload = await redeemExchangeToken(et);
      if (payload) {
        const response = NextResponseClass.next();
        // Only set leadId cookie if the token carried one.
        // If leadId is null, fall through - the leadId check below creates a new lead.
        if (payload.leadId) {
          response.cookies.set({
            name: LEAD_ID_COOKIE_NAME,
            value: payload.leadId,
            httpOnly: true,
            path: "/",
            secure:
              coreEnv.NODE_ENV === Environment.PRODUCTION &&
              !coreEnv.IS_PREVIEW_MODE,
            sameSite: "none" as const, // Required for cross-origin iframes
            maxAge: 365 * 24 * 60 * 60 * 10,
          });
        }
        if (payload.authToken) {
          response.cookies.set({
            name: AUTH_TOKEN_COOKIE_NAME,
            value: payload.authToken,
            httpOnly: true,
            path: "/",
            secure:
              coreEnv.NODE_ENV === Environment.PRODUCTION &&
              !coreEnv.IS_PREVIEW_MODE,
            sameSite: "none" as const, // Required for cross-origin iframes
            maxAge: 30 * 24 * 60 * 60, // 30 days
          });
        }
        // If we set a leadId cookie, we're done - skip the leadId check
        if (payload.leadId) {
          stampCsrfCookie(request, response);
          return response;
        }
        // No leadId in token - fall through to lead creation below
      }
      // Invalid/expired token or missing leadId - fall through to normal lead creation below
    }
  }

  // Step 4: Handle leadId tracking
  const deadlineMs = performance.now() + GUEST_LEAD_DB_BUDGET_MS;
  const lookupFailure = (error: Error): NextResponse => {
    const response = leadFailureResponse(
      request,
      createEndpointLogger(false, locale),
      error,
      deadlineMs,
      locale,
      "lookup",
    );
    addCorsHeaders(request, response, path);
    return response;
  };
  let leadIdCheck: LeadIdCheckResult;
  try {
    leadIdCheck = await checkLeadId(request, deadlineMs);
  } catch (error) {
    return lookupFailure(error instanceof Error ? error : parseError(error));
  }

  if (leadIdCheck === LeadIdCheckResult.SKIP) {
    const res = NextResponseClass.next();
    stampCsrfCookie(request, res);
    addCorsHeaders(request, res, path);
    return res;
  }

  if (
    request.method === "POST" &&
    isVisitMeasurementPage(path) &&
    request.nextUrl.searchParams.get("visit-measurement") === "stop"
  ) {
    const origin = request.headers.get("origin");
    const site = request.headers.get("sec-fetch-site");
    if (
      matchesAppOrigin(origin, publicOrigin) !== true ||
      (site !== null && site !== "same-origin")
    ) {
      return new NextResponseClass(null, { status: 403 });
    }
    const leadId = getLeadIdFromRequest(request);
    if (leadIdCheck === LeadIdCheckResult.VALID && leadId) {
      try {
        const { GrowthJourneyRepository } =
          await import("@/leads/growth/repository");
        if (await GrowthJourneyRepository.stopVisitMeasurement(leadId)) {
          const response = NextResponseClass.redirect(
            new URL(`${path}#visit-measurement`, publicOrigin),
            303,
          );
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }
      } catch (error) {
        createEndpointLogger(false, locale).error(
          "Could not save the visit measurement objection",
          parseError(error),
        );
      }
    }
    const { scopedTranslation } =
      await import("@/_pages/story/privacy-policy/i18n");
    return new NextResponseClass(
      scopedTranslation.scopedT(locale).t("sections.visitMeasurement.error"),
      {
        status: 503,
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": "text/plain; charset=utf-8",
        },
      },
    );
  }

  const recordLanding = async (leadId: string | undefined): Promise<void> => {
    const touch = leadId ? landingTouch(request, publicOrigin) : null;
    // Not an acquisition (internal navigation): still the first page of a
    // lead whose arrival was never measured.
    const firstPage =
      leadId && !touch ? firstPageTouch(request, publicOrigin) : null;
    if (!leadId || (!touch && !firstPage)) {
      return;
    }
    // The write always starts, also when provisioning the lead used the
    // whole guest budget: skipping it lost the referrer and campaign of
    // exactly the first request that carried them. The ordinary document
    // response never waits beyond its guest budget; a late write finishes
    // in the background.
    const work = import("@/leads/growth/repository")
      .then(({ GrowthJourneyRepository }) =>
        touch
          ? GrowthJourneyRepository.recordTouch(
              leadId,
              touch,
              createEndpointLogger(false, locale),
            )
          : firstPage
            ? GrowthJourneyRepository.recordFirstTouchIfMissing(
                leadId,
                firstPage,
                createEndpointLogger(false, locale),
                () => Promise.resolve(null),
              )
            : undefined,
      )
      .catch((error: Error) => {
        createEndpointLogger(false, locale).error(
          "Could not load visit measurement",
          parseError(error),
        );
      });
    if (performance.now() >= deadlineMs) {
      return;
    }
    const remaining = Promise.withResolvers<void>();
    const timer = setTimeout(
      remaining.resolve,
      Math.max(0, deadlineMs - performance.now()),
    );
    try {
      await Promise.race([work, remaining.promise]);
    } finally {
      clearTimeout(timer);
    }
  };

  if (
    leadIdCheck === LeadIdCheckResult.INVALID ||
    leadIdCheck === LeadIdCheckResult.MISSING
  ) {
    const isApiRoute = path.startsWith("/api/");

    if (isApiRoute) {
      // If the request carries a Bearer token, the leadId is embedded either
      // in the JWT payload or as a "####<leadId>" suffix after the token.
      // The route handler extracts both - pass through without cookie check.
      const authHeader = request.headers.get("authorization");
      if (authHeader?.startsWith("Bearer ")) {
        const bearerResp = NextResponseClass.next();
        stampCsrfCookie(request, bearerResp);
        addCorsHeaders(request, bearerResp, path);
        return bearerResp;
      }

      // The vibe-frame mount endpoint is called by the embed script from
      // third-party pages: no cookies, identity travels in the POST body.
      if (path.endsWith(VIBE_FRAME_MOUNT_API_PATH)) {
        const mountResp = NextResponseClass.next();
        addCorsHeaders(request, mountResp, path);
        return mountResp;
      }

      // RFC 8058 one-click unsubscribe: the mailbox provider POSTs with no
      // cookies and no browser session. The signed token in the path is the
      // only credential - never demand a lead identity here.
      if (path.includes("/newsletter/unsubscribe/oneclick/")) {
        const oneClickResp = NextResponseClass.next();
        addCorsHeaders(request, oneClickResp, path);
        return oneClickResp;
      }

      // OpenAI-compatible API (/api/<locale>/v1/*): server-to-server callers
      // with no cookies. The API key in the Authorization header is the only
      // credential (resolved in the handler, answered with OpenAI-shaped
      // errors) - never demand a lead identity here.
      if (V1_API_PATH_REGEX.test(path)) {
        const v1Resp = NextResponseClass.next();
        addCorsHeaders(request, v1Resp, path);
        return v1Resp;
      }

      if (isPublicStatusApiRead(path, request.method)) {
        const statusResponse = NextResponseClass.next();
        addCorsHeaders(request, statusResponse, path);
        return statusResponse;
      }

      const vitalsReferer = request.headers.get("referer");
      const vitalsFetchMode = request.headers.get("sec-fetch-mode");
      if (
        request.method === "POST" &&
        path === `/api/${locale}/analytics/web-vitals` &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.cookies.has(AUTH_TOKEN_COOKIE_NAME) &&
        readDocumentLeadState(request.headers.get(DOCUMENT_LEAD_HEADER)) ===
          "degraded" &&
        request.headers.get("sec-fetch-site") === "same-origin" &&
        (vitalsFetchMode === "cors" || vitalsFetchMode === "same-origin") &&
        request.headers.get("sec-fetch-dest") === "empty" &&
        matchesAppOrigin(
          request.headers.get("origin"),
          coreEnv.NEXT_PUBLIC_APP_URL,
        ) === true &&
        vitalsReferer !== null &&
        matchesAppOrigin(vitalsReferer, coreEnv.NEXT_PUBLIC_APP_URL) === true &&
        isPublicDocumentPath(URL.parse(vitalsReferer)?.pathname ?? "")
      ) {
        // The degraded public document served HTML before it could provision
        // a lead. Its own first vitals POST can recover that guest identity.
        const vitalsResponse = await createLeadId(request, locale, deadlineMs);
        if (vitalsResponse.cookies.has(LEAD_ID_COOKIE_NAME)) {
          stampCsrfCookie(request, vitalsResponse);
        }
        addCorsHeaders(request, vitalsResponse, path);
        return vitalsResponse;
      }

      // Imported character avatars are public-read for every viewer (including
      // verified search crawlers without cookies), regardless of extension.
      if (
        (request.method === "GET" || request.method === "HEAD") &&
        parseStorageFileRef(path)?.threadId === SKILL_AVATAR_STORAGE_NAMESPACE
      ) {
        const avatarResp = NextResponseClass.next();
        addCorsHeaders(request, avatarResp, path);
        return avatarResp;
      }

      // The public login endpoint must work without a pre-existing lead_id
      // (cross-origin remote-connect clients have no cookie). Create one on
      // the fly and pass through - do NOT redirect (that would drop the body).
      if (path.includes("/user/public/login")) {
        const newLead = await createLeadId(request, locale, deadlineMs);
        if (!newLead.ok) {
          addCorsHeaders(request, newLead, path);
          return newLead;
        }
        const newLeadId = newLead.cookies.get(LEAD_ID_COOKIE_NAME)?.value;
        const loginResp = NextResponseClass.next();
        if (newLeadId) {
          loginResp.cookies.set({
            name: LEAD_ID_COOKIE_NAME,
            value: newLeadId,
            httpOnly: true,
            path: "/",
            secure:
              coreEnv.NODE_ENV === Environment.PRODUCTION &&
              !coreEnv.IS_PREVIEW_MODE,
            sameSite: "lax" as const,
            maxAge: 365 * 24 * 60 * 60 * 10,
          });
        }
        stampCsrfCookie(request, loginResp);
        addCorsHeaders(request, loginResp, path);
        return loginResp;
      }

      // Cookie carries a well-formed leadId whose lead is confirmed gone (DB
      // reset, deleted lead). Pass through: the route's auth resolution
      // (AuthRepository.getAuthenticatedUser) mints a live lead and rewrites
      // the cookie for guests, or uses the user's linked lead when signed in.
      // A 401 here stranded the SPA until a full page load.
      if (
        leadIdCheck === LeadIdCheckResult.INVALID &&
        UUID_REGEX.test(getLeadIdFromRequest(request) ?? "")
      ) {
        const staleResp = NextResponseClass.next();
        stampCsrfCookie(request, staleResp);
        addCorsHeaders(request, staleResp, path);
        return staleResp;
      }

      const logger = createEndpointLogger(false, locale);
      const verifiedSession = await verifyHttpCallerSession(
        request,
        logger,
        locale,
      );
      if (verifiedSession?.leadId && UUID_REGEX.test(verifiedSession.leadId)) {
        // The signed session carries its own lead. The handler still validates
        // the live web session, checks roles and resolves that user's live lead.
        const sessionResp = NextResponseClass.next();
        stampCsrfCookie(request, sessionResp);
        addCorsHeaders(request, sessionResp, path);
        return sessionResp;
      }

      // Requests without a usable lead or signed session still need a refusal.
      const requestId = readEdgeRequestId(
        request.headers.get(REQUEST_ID_HEADER_NAME) ?? undefined,
      );
      const fetchSite = request.headers.get("sec-fetch-site");
      const fetchMode = request.headers.get("sec-fetch-mode");
      const fetchDestination = request.headers.get("sec-fetch-dest");
      const userAgent = request.headers.get("user-agent");
      const referer = request.headers.get("referer");
      const origin = request.headers.get("origin");
      const originMatchesPublicApp = matchesAppOrigin(
        origin,
        coreEnv.NEXT_PUBLIC_APP_URL,
      );
      const refererMatchesPublicApp = matchesAppOrigin(
        referer,
        coreEnv.NEXT_PUBLIC_APP_URL,
      );
      const refererPage =
        referer && refererMatchesPublicApp
          ? (/^\/(?:[a-z]{2}-[A-Z]+\/)?(threads|story|models|skills|pricing|signup|login|tools|frame|docs)(?:\/|$)/.exec(
              sanitizeRoutePath(referer),
            )?.[1] ?? "other")
          : null;
      const routeSegments = path.split("/").filter(Boolean).slice(2);
      const routePath = routeSegments.join("/");
      const safePath = sanitizeRoutePath(path);
      const route = safePath.split("/").slice(3).join("/");
      // Files have a per-file endpoint at threads/files/{threadId}/{filename}.
      // The observed threads/{threadId}/files link names no downloadable file.
      const missingAttachmentListRoute =
        routeSegments.length === 6 &&
        routePath.startsWith("vibe/agent/chat/threads/") &&
        routeSegments[5] === "files";
      const missingCreditsHistoryRoute =
        path === `/api/${locale}/vibe/agent/credits/history`;
      // No route serves this path (or this method on it). Identity cannot
      // change that: the route layer would answer 404/405 for a signed-in
      // caller too. Only for credentialless callers that are not our own
      // pages (a page fetch carries the build header; a first-party call to a
      // missing route is our bug and keeps the warning below). Prod
      // 2026-12-07 15:45: a scanner from two residential IPs walked
      // /api/en-GLOBAL, /graphql, /translate and GET /contact (POST-only)
      // and each new path landed in "API identity rejected in middleware".
      const routeMatch = matchRegisteredApiRoute(routeSegments, request.method);
      // `vibe start`'s own warm-up loads the POST-only chat stream route with
      // a GET before the node takes traffic. It carries this boot's token:
      // the route layer answers it (405), no probe row is written.
      if (
        routeMatch.kind === "method-not-allowed" &&
        isRendererWarmupRequest(request.headers.get(RENDERER_WARMUP_HEADER))
      ) {
        return NextResponseClass.next();
      }
      if (
        routeMatch.kind !== "registered" &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.headers.has("cookie") &&
        !request.headers.has(PAGE_BUILD_HEADER_NAME)
      ) {
        const caller = describeHttpCaller(request, verifiedSession);
        const guardEvidence = refusalGuardEvidence(guardIp, route);
        void recordHttpRefusal(guardIp, route, caller, logger, requestId);
        const headers = {
          "Cache-Control": "private, no-store",
          ...(requestId ? { [REQUEST_ID_HEADER_NAME]: requestId } : {}),
        };
        let response: NextResponse;
        if (routeMatch.kind === "method-not-allowed") {
          // Same answer as the route layer for an unexported method.
          response = new NextResponseClass(null, {
            status: 405,
            headers: { ...headers, Allow: routeMatch.allow.join(", ") },
          });
        } else if (request.method === "HEAD") {
          response = new NextResponseClass(null, { status: 404, headers });
        } else {
          const { t } = sharedTranslation.scopedT(locale);
          response = NextResponseClass.json(
            fail({
              message: t("errorTypes.not_found"),
              errorType: ErrorResponseTypes.NOT_FOUND,
            }),
            { status: 404, headers },
          );
        }
        addCorsHeaders(request, response, path);
        logger.info(
          routeMatch.kind === "method-not-allowed"
            ? OperationalOutcome.UNSUPPORTED_METHOD_PROBE
            : missingAttachmentListRoute
              ? OperationalOutcome.UNREGISTERED_THREAD_FILES_LIST
              : missingCreditsHistoryRoute
                ? OperationalOutcome.UNREGISTERED_CREDITS_HISTORY_READ
                : OperationalOutcome.UNREGISTERED_PROBE_READ,
          {
            requestId,
            route,
            method: request.method,
            httpCaller: caller,
            refusalGuardEvidence: guardEvidence,
          },
        );
        return response;
      }
      if (
        path === `/api/${locale}/credits` &&
        request.method === "GET" &&
        guardIp !== null &&
        (origin === null || originMatchesPublicApp === true) &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        referer === null &&
        fetchSite === null &&
        fetchMode === null &&
        fetchDestination === null &&
        !request.headers.has("cookie") &&
        !request.headers.has("accept-language") &&
        !request.headers.has("sec-ch-ua") &&
        !request.headers.has("sec-ch-ua-mobile") &&
        !request.headers.has(PAGE_BUILD_HEADER_NAME) &&
        !request.headers.has(DOCUMENT_EDGE_REQUEST_HEADER)
      ) {
        // A direct HTTP read can omit Origin entirely. Without a wallet
        // identity, give the caller the same bootstrap path as an explicit
        // app-origin probe and keep the edge refusal guard in force.
        const caller = describeHttpCaller(request, verifiedSession);
        const guardEvidence = refusalGuardEvidence(guardIp, route);
        void recordHttpRefusal(guardIp, route, caller, logger, requestId);
        logger.info(OperationalOutcome.CREDENTIALLESS_CREDITS_READ, {
          requestId,
          httpCaller: caller,
          refusalGuardEvidence: guardEvidence,
        });
        const { t } = sharedTranslation.scopedT(locale);
        const response = NextResponseClass.json(
          {
            ...fail({
              message: t("errorTypes.unauthorized"),
              errorType: ErrorResponseTypes.AUTH_ERROR,
            }),
            error: "invalid_identity",
            reason: "missing_credentials",
            recoveryPath: `/${locale}/`,
          },
          { status: 401 },
        );
        response.headers.set("Cache-Control", "private, no-store");
        if (requestId) {
          response.headers.set(REQUEST_ID_HEADER_NAME, requestId);
        }
        addCorsHeaders(request, response, path);
        return response;
      }
      // A read that no first-party client sends: no lead, session, API key or
      // cookie, no fetch metadata, client hints, origin, referer or page
      // build header. Browsers carry fetch metadata and cookies, the CLI and
      // remote instances carry Authorization or the bootstrap lead cookie.
      const credentiallessShapeAnyOrigin =
        (request.method === "GET" || request.method === "HEAD") &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.headers.has("cookie") &&
        referer === null &&
        fetchSite === null &&
        fetchMode === null &&
        fetchDestination === null &&
        !request.headers.has("sec-ch-ua") &&
        !request.headers.has(PAGE_BUILD_HEADER_NAME) &&
        !request.headers.has(DOCUMENT_EDGE_REQUEST_HEADER);
      const credentiallessScriptShape =
        credentiallessShapeAnyOrigin && origin === null;
      // The same read carrying a session cookie that did not verify and no
      // lead cookie. A valid session was forwarded above (its signed token
      // names the user's lead), so the cookie is expired, forged or not a
      // token. A browser keeps the 10-year lead cookie beside the session and
      // drops the session cookie when its token expires, and it always sends
      // fetch metadata; a script's cookie jar replays whatever it captured
      // (prod 2026-12-07 22:39 _tYrq77lkma1gUnS: a Chrome user agent from
      // a datacenter address read api-keys with only a session cookie, after a
      // throwaway-inbox signup and a CSRF-less api-keys POST).
      const sessionTokenState =
        verifiedSession === undefined
          ? readSessionTokenState(request)
          : "absent";
      const unverifiedSessionShapeAnyOrigin =
        (request.method === "GET" || request.method === "HEAD") &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        sessionTokenState !== "absent" &&
        !request.cookies.has(LEAD_ID_COOKIE_NAME) &&
        referer === null &&
        fetchSite === null &&
        fetchMode === null &&
        fetchDestination === null &&
        !request.headers.has("sec-ch-ua") &&
        !request.headers.has(PAGE_BUILD_HEADER_NAME) &&
        !request.headers.has(DOCUMENT_EDGE_REQUEST_HEADER);
      const unverifiedSessionScriptShape =
        unverifiedSessionShapeAnyOrigin && origin === null;
      // Same 401 body as every identity refusal, and the edge refusal guard
      // still admits it.
      const refuseCredentiallessScript = (
        scriptCaller: ReturnType<typeof describeHttpCaller>,
        unverifiedSession = false,
        outcome:
          | typeof OperationalOutcome.CREDENTIALLESS_SCRIPT_READ
          | typeof OperationalOutcome.CREDENTIALLESS_HTTP_TOOL_REQUEST
          | typeof OperationalOutcome.CREDENTIALLESS_SCRIPT_WRITE
          | typeof OperationalOutcome.API_ADDRESS_OPENED_WITHOUT_IDENTITY = OperationalOutcome.CREDENTIALLESS_SCRIPT_READ,
      ): NextResponse => {
        const guardEvidence = refusalGuardEvidence(guardIp, route);
        void recordHttpRefusal(guardIp, route, scriptCaller, logger, requestId);
        logger.info(
          unverifiedSession
            ? OperationalOutcome.UNVERIFIED_SESSION_SCRIPT_READ
            : outcome,
          {
            requestId,
            route,
            method: request.method,
            httpCaller: scriptCaller,
            refusalGuardEvidence: guardEvidence,
            ...(unverifiedSession && { sessionTokenState }),
          },
        );
        const { t } = sharedTranslation.scopedT(locale);
        const headers = {
          "Cache-Control": "private, no-store",
          ...(requestId ? { [REQUEST_ID_HEADER_NAME]: requestId } : {}),
        };
        const response =
          request.method === "HEAD"
            ? new NextResponseClass(null, { status: 401, headers })
            : NextResponseClass.json(
                {
                  ...fail({
                    message: t("errorTypes.auth_error"),
                    errorType: ErrorResponseTypes.AUTH_ERROR,
                  }),
                  error: "invalid_identity",
                },
                { status: 401, headers },
              );
        addCorsHeaders(request, response, path);
        return response;
      };
      const callerFamily = userAgentFamily(userAgent);
      if (
        (credentiallessShapeAnyOrigin || unverifiedSessionShapeAnyOrigin) &&
        (callerFamily === "script" || callerFamily === "other")
      ) {
        // An HTTP library (curl, python, node, ...) or a tool whose user
        // agent names no browser (prod 2026-12-06 16:32: a hand-typed
        // /agent/models URL curled from the operator's own address;
        // 2026-12-07 _tYrq77lkma1gUnS / j0n461orP0hAqWSU: a scanner sending
        // a bare "Mozilla/5.0"). An Origin header does not make it a page:
        // browsers that send Origin over HTTPS also send fetch metadata, and
        // this one has none, so the script set it itself (prod 2026-12-07
        // 19:20 _tYrq77lkma1gUnS: curl reading credits with a foreign
        // Origin).
        return refuseCredentiallessScript(
          describeHttpCaller(request, verifiedSession),
          !credentiallessShapeAnyOrigin,
        );
      }
      if (
        request.method !== "GET" &&
        request.method !== "HEAD" &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.headers.has("cookie") &&
        origin === null &&
        referer === null &&
        fetchSite === null &&
        fetchMode === null &&
        fetchDestination === null &&
        !request.headers.has("sec-ch-ua") &&
        !request.headers.has(PAGE_BUILD_HEADER_NAME) &&
        !request.headers.has(DOCUMENT_EDGE_REQUEST_HEADER) &&
        (callerFamily === "script" || callerFamily === "other") &&
        !FIRST_PARTY_HTTP_STACK_USER_AGENT.test(userAgent ?? "")
      ) {
        // The write twin of the read above: a POST/PUT/PATCH/DELETE with no
        // cookie, Authorization, Origin, Referer, fetch metadata, client hints
        // or page build header, from a user agent that names no browser.
        // Browsers send Origin and fetch metadata on every write, our pages
        // the build header, the CLI and remote instances Authorization. Our
        // own non-browser stacks (native app, Bun) are excluded so a client
        // of ours without identity stays a warning (prod 2026-12-11
        // 03:16 j2vjoA_KH5zLqFn9: ai-stream POST from a datacenter address
        // that had already walked 14 routes without identity, UA family
        // "other", accepts neither JSON nor HTML).
        return refuseCredentiallessScript(
          describeHttpCaller(request, verifiedSession),
          false,
          OperationalOutcome.CREDENTIALLESS_SCRIPT_WRITE,
        );
      }
      const cookielessTelemetry = getVisitorTelemetryEndpoint(
        request.method,
        path,
      );
      if (
        (request.method === "GET" ||
          request.method === "HEAD" ||
          cookielessTelemetry !== null) &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.headers.has("cookie") &&
        fetchSite === "same-origin" &&
        // Firefox reports mode "same-origin" for some of the page's own
        // beacons (prod 2026-12-10 13:15 CUkIka1o6I-MdYkE: leads/tracking,
        // build header and document lead state "cookie-set", no Cookie
        // header). Only a document of this origin can issue that mode.
        (fetchMode === "cors" || fetchMode === "same-origin") &&
        refererMatchesPublicApp === true &&
        (request.headers.has(PAGE_BUILD_HEADER_NAME) ||
          (cookielessTelemetry !== null &&
            request.headers.has(DOCUMENT_LEAD_HEADER)))
      ) {
        // A telemetry POST may lack the build header when the page could not
        // read its build id (prod 2026-12-09 08:27 CUkIka1o6I: Edge story page
        // web-vitals, document lead state "cookie-set", no Cookie header, no
        // build header). The document-lead header is stamped by the same
        // client block, so it proves our SPA sent the beacon just as well.
        // Our own SPA (it stamps the page build header on every same-origin
        // call) reading after the browser dropped every cookie of this site.
        // The document that booted the page always set the 10-year lead
        // cookie, so a same-origin read with NO Cookie header at all means the
        // browser cleared or blocks site storage (prod 2026-12-06 17:00: a
        // threads tab fired credits/favorites/messages/folder reads within one
        // second, all cookieless, beside the matching WS 401). No identity
        // exists to recover server-side; the client pauses WS reconnects for
        // the same cause (WS_SESSION_COOKIES_CLEARED). Same 401 body, refusal
        // guard accounting kept. The same page's telemetry POSTs (web
        // vitals, client logs, lead tracking) take this path too: prod
        // 2026-12-06 18:05 (CUkIka1o6I-MdYkE) a Firefox story page whose
        // document reported "cookie-set" sent web-vitals with no Cookie
        // header at all, i.e. the browser refused to store the cookie.
        const caller = describeHttpCaller(request, verifiedSession);
        const guardEvidence = refusalGuardEvidence(guardIp, route);
        void recordHttpRefusal(guardIp, route, caller, logger, requestId);
        logger.info(OperationalOutcome.API_SESSION_COOKIES_CLEARED, {
          requestId,
          route,
          telemetryEndpoint: cookielessTelemetry,
          method: request.method,
          refererPage,
          httpCaller: caller,
          refusalGuardEvidence: guardEvidence,
        });
        const { t } = sharedTranslation.scopedT(locale);
        const headers = {
          "Cache-Control": "private, no-store",
          ...(requestId ? { [REQUEST_ID_HEADER_NAME]: requestId } : {}),
        };
        const response =
          request.method === "HEAD"
            ? new NextResponseClass(null, { status: 401, headers })
            : NextResponseClass.json(
                {
                  ...fail({
                    message: t("errorTypes.auth_error"),
                    errorType: ErrorResponseTypes.AUTH_ERROR,
                  }),
                  error: "invalid_identity",
                },
                { status: 401, headers },
              );
        addCorsHeaders(request, response, path);
        return response;
      }
      const attachmentRequest =
        routePath.startsWith("vibe/agent/chat/threads/files/") &&
        routeSegments.length === 7 &&
        (request.method === "GET" || request.method === "HEAD");
      const attachment = attachmentRequest ? parseStorageFileRef(path) : null;
      const fetchUser = request.headers.get("sec-fetch-user");
      const acceptsHtml = /(?:^|,)\s*text\/html\s*(?:[,;]|$)/i.test(
        request.headers.get("accept") ?? "",
      );
      if (
        attachment &&
        request.method === "GET" &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.cookies.has(AUTH_TOKEN_COOKIE_NAME) &&
        fetchMode === "navigate" &&
        fetchDestination === "document" &&
        (fetchUser === "?1" ||
          // A pasted address or bookmark can have no page initiator or
          // activation header. Let its top-level document reach sign-in.
          (fetchUser === null &&
            fetchSite === "none" &&
            acceptsHtml &&
            referer === null &&
            origin === null &&
            !request.headers.has("cookie"))) &&
        !request.headers.has("range")
      ) {
        const download = sanitizeDownloadName(
          request.nextUrl.searchParams.get(DOWNLOAD_NAME_PARAM) ?? "",
          attachment.filename,
        );
        const callbackPath = download
          ? `${path}?${DOWNLOAD_NAME_PARAM}=${encodeURIComponent(download)}`
          : path;
        const response = NextResponseClass.redirect(
          new URL(authPageHref(locale, "login", callbackPath), publicOrigin),
          307,
        );
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("Referrer-Policy", "no-referrer");
        if (requestId) {
          response.headers.set(REQUEST_ID_HEADER_NAME, requestId);
        }
        void recordHttpRefusal(
          guardIp,
          route,
          describeHttpCaller(request, verifiedSession),
          logger,
          requestId,
        );
        logger.info(OperationalOutcome.ATTACHMENT_LOGIN_REDIRECT, {
          requestId,
        });
        return response;
      }
      const rawCortexPath =
        routePath === "vibe/agent/cortex/read" &&
        request.method === "GET" &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.cookies.has(AUTH_TOKEN_COOKIE_NAME) &&
        fetchMode === "navigate" &&
        fetchDestination === "document" &&
        request.headers.get("sec-fetch-user") === "?1" &&
        request.nextUrl.searchParams.get(CORTEX_DOWNLOAD_PARAM) === "true"
          ? (request.nextUrl.searchParams.get("path")?.trim() ?? "")
          : "";
      if (
        rawCortexPath.length > 0 &&
        rawCortexPath.length <= 512 &&
        // oxlint-disable-next-line no-control-regex -- reject control chars in callback query
        !/[\x00-\x1f\x7f]/.test(rawCortexPath)
      ) {
        const callbackPath = cortexDownloadUrl("", locale, rawCortexPath);
        const response = NextResponseClass.redirect(
          new URL(authPageHref(locale, "login", callbackPath), publicOrigin),
          307,
        );
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("Referrer-Policy", "no-referrer");
        if (requestId) {
          response.headers.set(REQUEST_ID_HEADER_NAME, requestId);
        }
        void recordHttpRefusal(
          guardIp,
          route,
          describeHttpCaller(request, verifiedSession),
          logger,
          requestId,
        );
        logger.info(OperationalOutcome.CORTEX_LOGIN_REDIRECT, {
          requestId,
        });
        return response;
      }
      // Callers that cannot hold our cookies (link-preview and sharing
      // fetchers) asking for a private thread file: the non-cacheable 401
      // is the whole answer and the edge refusal guard stays in force.
      const refuseExternalAttachmentFetcher = (
        fetcher: string,
      ): NextResponse => {
        const externalCaller = describeHttpCaller(request, verifiedSession);
        const guardEvidence = refusalGuardEvidence(guardIp, route);
        void recordHttpRefusal(
          guardIp,
          route,
          externalCaller,
          logger,
          requestId,
        );
        logger.info(OperationalOutcome.EXTERNAL_FETCHER_ATTACHMENT_REFUSED, {
          requestId,
          method: request.method,
          fetcher,
          httpCaller: externalCaller,
          refusalGuardEvidence: guardEvidence,
          attachmentTargetTag: createHash("sha256")
            .update(routeSegments.slice(-2).join("/"))
            .digest("base64url")
            .slice(0, 12),
        });
        const { t } = sharedTranslation.scopedT(locale);
        return NextResponseClass.json(
          {
            ...fail({
              message: t("errorTypes.auth_error"),
              errorType: ErrorResponseTypes.AUTH_ERROR,
            }),
            error: "invalid_identity",
          },
          {
            status: 401,
            headers: {
              "Access-Control-Allow-Origin": origin ?? "*",
              "Access-Control-Allow-Credentials": "true",
              "Cache-Control": "private, no-store",
              ...(requestId ? { [REQUEST_ID_HEADER_NAME]: requestId } : {}),
            },
          },
        );
      };
      if (
        attachment &&
        guardIp !== null &&
        isGoogleUserTriggeredFetcher(guardIp) &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.headers.has("cookie") &&
        referer === null &&
        fetchSite === null &&
        fetchMode === null &&
        fetchDestination === null
      ) {
        // Google user-triggered proxy fetchers (previews, sharing, translate)
        // carry no browser cookies and cannot read private thread files. Keep
        // the non-cacheable 401 refusal and edge refusal guard intact.
        return refuseExternalAttachmentFetcher("google-user-triggered");
      }
      if (
        attachment &&
        userAgentProduct(userAgent) === "Dalvik" &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.headers.has("cookie") &&
        referer === null &&
        origin === null &&
        fetchSite === null &&
        fetchMode === null &&
        fetchDestination === null
      ) {
        // Android's native Dalvik HTTP client (MediaPlayer, DownloadManager,
        // app preview fetchers) cannot hold web session or lead cookies and
        // sends no browser fetch metadata (prod 2026-12-14 01:22, j0n461orP0hAqWSU).
        return refuseExternalAttachmentFetcher("android-dalvik");
      }
      const telemetryEndpoint = getVisitorTelemetryEndpoint(
        request.method,
        path,
      );
      const isTelemetryEndpoint = telemetryEndpoint !== null;
      const identityRequestContext = isTelemetryEndpoint
        ? "telemetry"
        : attachmentRequest
          ? "thread-attachment"
          : fetchMode === "navigate"
            ? "navigation"
            : fetchSite === "same-origin"
              ? "same-origin-api"
              : fetchSite === null && routeSegments.length === 1
                ? "single-segment-api-without-fetch-metadata"
                : "other-api";
      const caller = describeHttpCaller(request, verifiedSession);
      const browserAutomation = identifyBrowserAutomation(userAgent ?? "");
      const botLikeCaller =
        !caller.userId &&
        (browserAutomation !== null ||
          caller.userAgentFamily.startsWith("bot"));
      const verifiedCrawler =
        botLikeCaller && caller.ipSource === "ha-edge"
          ? await verifyCrawler(userAgent, caller.ip)
          : null;
      if (
        attachment &&
        botLikeCaller &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.headers.has("cookie")
      ) {
        // A crawler or link-preview bot (declared by its user agent) opening
        // a private thread file link someone pasted elsewhere: bots never
        // hold a session or lead cookie, so there is nothing of ours to
        // recover (prod j0n461orP0hAqWSU: Meta link-preview fetcher
        // navigating a thread file link, no cookie, first route of its IP).
        return refuseExternalAttachmentFetcher(
          verifiedCrawler?.id ?? browserAutomation ?? caller.userAgentFamily,
        );
      }
      // A self-declared crawler (UA only) reading from one of our pages: the
      // page itself was served without a guest lead (createLeadId declared
      // crawler path), so its API reads have no identity by design. Only
      // reads that carry our page build id qualify; direct API hits from a
      // crawler UA stay warnings.
      const declaredPageCrawler =
        verifiedCrawler === null &&
        !caller.userId &&
        caller.reportedPageBuildId !== null
          ? matchDeclaredCrawler(userAgent)
          : null;
      const reason =
        leadIdCheck === LeadIdCheckResult.MISSING ? "missing" : "malformed";
      if (
        declaredPageCrawler !== null &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.cookies.has(AUTH_TOKEN_COOKIE_NAME)
      ) {
        if (!isTelemetryEndpoint) {
          void recordHttpRefusal(guardIp, route, caller, logger, requestId);
        }
        logger.info(OperationalOutcome.DECLARED_CRAWLER_API_READ, {
          requestId,
          route,
          method: request.method,
          crawler: declaredPageCrawler.crawler,
          botFamily: declaredPageCrawler.botFamily,
          identityRequestContext,
          telemetryEndpoint,
          reportedPageBuildId: caller.reportedPageBuildId,
        });
        const { t } = sharedTranslation.scopedT(locale);
        return NextResponseClass.json(
          {
            ...fail({
              message: t("errorTypes.auth_error"),
              errorType: ErrorResponseTypes.AUTH_ERROR,
            }),
            error: "invalid_identity",
          },
          {
            status: 401,
            headers: {
              "Access-Control-Allow-Origin": origin ?? "*",
              "Access-Control-Allow-Credentials": "true",
              "Cache-Control": "private, no-store",
              ...(requestId ? { [REQUEST_ID_HEADER_NAME]: requestId } : {}),
            },
          },
        );
      }
      if (
        verifiedCrawler !== null &&
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.cookies.has(AUTH_TOKEN_COOKIE_NAME)
      ) {
        // A network-verified search crawler (reverse DNS or published range)
        // rendering one of our pages. Crawler documents are served WITHOUT a
        // lead by design (lead-id createLeadId: markVerifiedCrawlerDocument),
        // so the page's own API reads arrive with no identity. Nothing to
        // recover (prod 2026-12-06 19:37 _tYrq77lkma1gUnS: Google renderer
        // 142.250.32.2, verified, page build header present, GET credits).
        // Same 401 body and refusal accounting, counted instead of warned.
        if (!isTelemetryEndpoint) {
          void recordHttpRefusal(guardIp, route, caller, logger, requestId);
        }
        logger.info(OperationalOutcome.VERIFIED_CRAWLER_API_READ, {
          requestId,
          route,
          method: request.method,
          crawler: verifiedCrawler.id,
          crawlerVerification: verifiedCrawler.method,
          identityRequestContext,
          telemetryEndpoint,
          reportedPageBuildId: caller.reportedPageBuildId,
        });
        const { t } = sharedTranslation.scopedT(locale);
        return NextResponseClass.json(
          {
            ...fail({
              message: t("errorTypes.auth_error"),
              errorType: ErrorResponseTypes.AUTH_ERROR,
            }),
            error: "invalid_identity",
          },
          {
            status: 401,
            headers: {
              "Access-Control-Allow-Origin": origin ?? "*",
              "Access-Control-Allow-Credentials": "true",
              "Cache-Control": "private, no-store",
              ...(requestId ? { [REQUEST_ID_HEADER_NAME]: requestId } : {}),
            },
          },
        );
      }
      if (
        (credentiallessScriptShape || unverifiedSessionScriptShape) &&
        verifiedCrawler === null &&
        !botLikeCaller &&
        isBrowserImpersonatingScript(caller)
      ) {
        // A script posing as Chrome or Firefox: those browsers attach fetch
        // metadata to every HTTPS request. Attested Google fetchers and
        // crawlers were answered above (prod j2vjoA_KH5zLqFn9: a scanner
        // reading public-feed with a Chrome user agent).
        return refuseCredentiallessScript(caller, !credentiallessScriptShape);
      }
      if (
        leadIdCheck === LeadIdCheckResult.MISSING &&
        authHeader === null &&
        !request.headers.has("cookie") &&
        fetchSite === null &&
        fetchMode === null &&
        isThirdPartyHttpToolCaller(caller)
      ) {
        // curl, python-requests and similar HTTP tools with no cookie, no
        // Authorization, no API key and no page build header, for any
        // method, without fetch metadata: none of our clients sends that
        // (pages send the build header, cookies and fetch metadata, the
        // native app okhttp/CFNetwork, the CLI and remote instances Bun with
        // Authorization). The 401 is the whole
        // answer; the script may retry with the lead cookie it now holds
        // (prod 2026-12-09 03:55 j2vjoA_KH5zLqFn9: python-style tool POSTing
        // user/public/signup with a forged app Origin, then scripting five
        // throwaway signups). The OpenAI-compatible v1 surface never gets
        // here: it passed through above to answer with OpenAI-shaped errors.
        return refuseCredentiallessScript(
          caller,
          false,
          OperationalOutcome.CREDENTIALLESS_HTTP_TOOL_REQUEST,
        );
      }
      if (
        request.method === "GET" &&
        reason === "missing" &&
        !isTelemetryEndpoint &&
        !attachmentRequest &&
        fetchMode === "navigate" &&
        fetchDestination === "document" &&
        authHeader === null &&
        !request.headers.has("cookie")
      ) {
        // A person opened an API address in a browser tab (typed, bookmarked
        // or followed from another site), with no cookie at all. The web
        // client reads the API with fetch, never as a document, and a user
        // with a session or lead cookie is never in this branch, so nothing
        // of ours is failing. The JSON 401 is the answer the tab shows (prod
        // kocpdB: Firefox opening /api/en-GLOBAL/credits 33 times from one
        // address since 12-04). Counted by outcome, refusal guard in force.
        return refuseCredentiallessScript(
          caller,
          false,
          OperationalOutcome.API_ADDRESS_OPENED_WITHOUT_IDENTITY,
        );
      }
      logger.warn("API identity rejected in middleware", {
        ...httpRefusalMetadata(
          "middleware-identity",
          caller,
          isTelemetryEndpoint && botLikeCaller
            ? { verifiedTelemetryCrawler: verifiedCrawler?.id ?? null }
            : undefined,
          [reason, identityRequestContext],
        ),
        requestId,
        path: attachmentRequest
          ? safePath.replace(/\/[^/]+\/[^/]+\/?$/, "/:id/:id")
          : safePath,
        method: request.method,
        reason,
        cookieHeaderPresent: request.headers.has("cookie"),
        sessionCookiePresent: request.cookies.has(AUTH_TOKEN_COOKIE_NAME),
        sessionTokenState,
        csrfCookiePresent: request.cookies.has(CSRF_TOKEN_COOKIE_NAME),
        csrfHeaderPresent: request.headers.has(CSRF_TOKEN_HEADER_NAME),
        fetchSite:
          ["same-origin", "same-site", "cross-site", "none"].find(
            (value) => value === fetchSite,
          ) ?? null,
        fetchMode:
          ["cors", "navigate", "no-cors", "same-origin", "websocket"].find(
            (value) => value === fetchMode,
          ) ?? null,
        originMatchesPublicApp,
        refererMatchesPublicApp,
        browserAutomation,
        crawlerVerification: verifiedCrawler
          ? { crawler: verifiedCrawler.id, method: verifiedCrawler.method }
          : botLikeCaller && caller.ipSource === "ha-edge"
            ? "unverified"
            : null,
        refusalGuardEvidence: isTelemetryEndpoint
          ? null
          : refusalGuardEvidence(guardIp, route),
        refusalDetail: {
          client: userAgentFamily(userAgent),
          userAgentProduct: userAgentProduct(userAgent),
          fetchDestination:
            [
              "audio",
              "document",
              "iframe",
              "empty",
              "script",
              "image",
              "video",
              "worker",
            ].find((value) => value === fetchDestination) ??
            (fetchDestination === null ? null : "other"),
          acceptsJson: /(?:^|,)\s*application\/json\s*(?:[,;]|$)/i.test(
            request.headers.get("accept") ?? "",
          ),
          acceptsHtml,
          requestIdPresent: requestId !== null,
          reportedPageBuildId: caller.reportedPageBuildId,
          originHeaderPresent: request.headers.has("origin"),
          refererHeaderPresent: referer !== null,
          authorizationPresent: authHeader !== null,
          leadCookiePresent: request.cookies.has(LEAD_ID_COOKIE_NAME),
          refererPage,
          // Which site linked or embedded the address. Only the host of a
          // foreign referer (browsers send at most the origin cross-site), so
          // a private thread file shown on another site names that site (prod
          // 2026-12-11 21:53: 24 cookieless image loads of thread files with a
          // foreign referer, one Safari via a relay, one Hetzner image proxy).
          refererHost:
            referer !== null && refererMatchesPublicApp === false
              ? (URL.parse(referer)?.host ?? "unparsable")
              : null,
          // Unknown agents ("other") are named by their own words, capped.
          userAgentExcerpt:
            userAgentFamily(userAgent) === "other"
              ? (userAgent ?? "").slice(0, 160)
              : null,
          identityRequestContext,
          telemetryEndpoint,
          // A join hint from the original HTML response. It is client-reported
          // and never participates in admission or fingerprinting.
          reportedDocumentEdgeRequestId:
            fetchSite === "same-origin"
              ? readEdgeRequestId(
                  request.headers.get(DOCUMENT_EDGE_REQUEST_HEADER) ??
                    undefined,
                )
              : null,
          ...(isTelemetryEndpoint && {
            proxyCookieState: readTelemetryProxyCookieState(
              request.headers.get(TELEMETRY_PROXY_COOKIE_HEADER),
            ),
            reportedDocumentLeadState:
              fetchSite === "same-origin"
                ? readDocumentLeadState(
                    request.headers.get(DOCUMENT_LEAD_HEADER),
                  )
                : null,
          }),
          browserClientHintsPresent:
            request.headers.has("sec-ch-ua") ||
            request.headers.has("sec-ch-ua-mobile"),
          acceptLanguagePresent: request.headers.has("accept-language"),
          prefetchRequested:
            request.headers.has("next-router-prefetch") ||
            request.headers.get("sec-purpose")?.includes("prefetch") === true ||
            request.headers.get("purpose") === "prefetch",
          refererPublicDocument:
            refererMatchesPublicApp === true
              ? isPublicDocumentPath(URL.parse(referer ?? "")?.pathname ?? "")
              : null,
          routeSegmentCount: routeSegments.length,
          ...(routePath === "vibe/agent/cortex/read" &&
            request.method === "GET" && {
              cortexRead: {
                pathParameterPresent: request.nextUrl.searchParams.has("path"),
                downloadRequested:
                  request.nextUrl.searchParams.get(CORTEX_DOWNLOAD_PARAM) ===
                  "true",
                userActivatedNavigation:
                  request.headers.get("sec-fetch-user") === "?1",
              },
            }),
          ...(attachmentRequest
            ? {
                rangeHeaderPresent: request.headers.has("range"),
                downloadRequested:
                  request.nextUrl.searchParams.has(DOWNLOAD_NAME_PARAM),
                userActivatedNavigation: fetchUser === "?1",
                fetchUserHeaderPresent: fetchUser !== null,
                attachmentReferenceParsed: attachment !== null,
                // Stable across locale, download names and range values.
                // Keep the storage namespace and filename out of the report.
                attachmentTargetTag: createHash("sha256")
                  .update(routeSegments.slice(-2).join("/"))
                  .digest("base64url")
                  .slice(0, 12),
                conditionalAttachmentRequest:
                  request.headers.has("if-none-match") ||
                  request.headers.has("if-modified-since"),
              }
            : {}),
        },
      });
      if (!isTelemetryEndpoint) {
        void recordHttpRefusal(guardIp, route, caller, logger, requestId);
      }
      const { t } = sharedTranslation.scopedT(locale);
      return NextResponseClass.json(
        {
          ...fail({
            message: t("errorTypes.auth_error"),
            errorType: ErrorResponseTypes.AUTH_ERROR,
          }),
          error: "invalid_identity",
        },
        {
          status: 401,
          headers: {
            "Access-Control-Allow-Origin": origin ?? "*",
            "Access-Control-Allow-Credentials": "true",
            "Cache-Control": "private, no-store",
            ...(requestId ? { [REQUEST_ID_HEADER_NAME]: requestId } : {}),
          },
        },
      );
    }

    // For page routes: check if a valid leadId is provided in the URL query params.
    // This allows email links (e.g. unsubscribe) to restore the lead session
    // without creating a new lead. The leadId must be a valid UUID that exists in DB.
    const urlLeadId = request.nextUrl.searchParams.get("id");
    let restoreUrlLead = false;
    if (urlLeadId && UUID_REGEX.test(urlLeadId)) {
      try {
        restoreUrlLead = await isLeadIdValid(urlLeadId, deadlineMs);
      } catch (error) {
        return lookupFailure(
          error instanceof Error ? error : parseError(error),
        );
      }
    }
    if (urlLeadId && restoreUrlLead) {
      const urlLeadResp = NextResponseClass.next();
      urlLeadResp.cookies.set({
        name: LEAD_ID_COOKIE_NAME,
        value: urlLeadId,
        httpOnly: true,
        path: "/",
        secure:
          coreEnv.NODE_ENV === Environment.PRODUCTION &&
          !coreEnv.IS_PREVIEW_MODE,
        sameSite: "lax" as const,
        maxAge: 365 * 24 * 60 * 60 * 10,
      });
      stampCsrfCookie(request, urlLeadResp);
      addCorsHeaders(request, urlLeadResp, path);
      return urlLeadResp;
    }

    // For page routes (including /frame/ without valid et), create a new leadId.
    // Frame routes: redirect is OK here because the iframe will reload with the
    // cookie set - browser follows the redirect transparently.
    const leadIdResp = await createLeadId(request, locale, deadlineMs);
    const newLeadId = leadIdResp.cookies.get(LEAD_ID_COOKIE_NAME)?.value;
    if (newLeadId) {
      // The first document can make a same-origin POST immediately after paint.
      stampCsrfCookie(request, leadIdResp);
    }
    await recordLanding(newLeadId);
    addCorsHeaders(request, leadIdResp, path);
    return leadIdResp;
  }

  await recordLanding(getLeadIdFromRequest(request));

  // Valid leadId - sync lead locale if it changed
  const leadLocale = request.cookies.get("lead_locale")?.value;
  if (leadLocale !== locale) {
    const leadId = getLeadIdFromRequest(request);
    if (leadId) {
      // Fire-and-forget DB update - don't block the request
      // eslint-disable-next-line no-empty-function -- Fire-and-forget: best-effort locale sync
      void updateLeadLocale(leadId, locale).catch(() => {});
    }
    const response = NextResponseClass.next();
    response.cookies.set("lead_locale", locale, {
      path: "/",
      httpOnly: true,
      sameSite: "lax" as const,
      maxAge: 365 * 24 * 60 * 60 * 10, // 10 years
    });
    stampCsrfCookie(request, response);
    addCorsHeaders(request, response, path);
    return response;
  }

  // Valid leadId and session, continue
  const finalResponse = NextResponseClass.next();
  stampCsrfCookie(request, finalResponse);
  addCorsHeaders(request, finalResponse, path);
  return finalResponse;
}
