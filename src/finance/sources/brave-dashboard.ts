/* eslint-disable i18next/no-literal-string */

/**
 * Brave Search API dashboard reader (api-dashboard.search.brave.com).
 *
 * Brave has no balance or usage API for the account, so this signs in the way
 * the browser does and reads the dashboard's own data:
 *  1. GET /login: a SvelteKit page that embeds a CSRF token and a proof-of-work
 *     challenge (argon2id, the same algorithm the page's worker runs).
 *  2. POST /login with the solved challenge -> redirect to /verify-otp.
 *  3. Brave mails a 6-digit code to the account address (forwarded to Thea's
 *     mailbox). The code is fetched from IMAP, marked seen, and POSTed to
 *     /verify-otp -> redirect to /app/dashboard.
 *  4. GET /app/dashboard embeds `subscriptionUsages` (month-to-date and
 *     previous-month cost and requests per plan, prepaid balance when a
 *     prepaid plan exists).
 * The session cookie is a browser-session cookie with no fixed lifetime, so it
 * is cached in memory and reused until the dashboard bounces to /login.
 * Everything fails soft: a missing env, mailbox or code turns into a reason.
 */

import "server-only";

import { randomBytes } from "node:crypto";

import { hashRaw } from "@node-rs/argon2";
import { z } from "zod";

import { resolveSystemMailboxConfig } from "@/messenger/system-mailbox/config";
import { systemMailboxEnv } from "@/messenger/system-mailbox/env";
import { takeNewestUnseenMail } from "@/messenger/system-mailbox/imap-ops";

import type { ProviderResult } from "./types";

const BASE = "https://api-dashboard.search.brave.com";
const CODE_WAIT_MS = 120_000;
const CODE_POLL_MS = 4_000;
const RETRY_AFTER_FAILURE_MS = 15 * 60_000;

// ─── Web transport (cookies + HTML, unlike the JSON-only FinanceHttp) ────────

export interface WebRequest {
  url: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  /** application/x-www-form-urlencoded body */
  form?: Record<string, string>;
}

export interface WebResponse {
  status: number;
  text: string;
  setCookies: string[];
  location: string | null;
}

export type WebClient = (request: WebRequest) => Promise<WebResponse>;

export const liveWebClient: WebClient = async (request) => {
  // Third-party dashboard of our own account, not an own-endpoint call.
  // oxlint-disable-next-line restricted/no-raw-fetch -- external API
  const response = await fetch(request.url, {
    method: request.method,
    headers: {
      ...request.headers,
      ...(request.form
        ? { "content-type": "application/x-www-form-urlencoded" }
        : {}),
    },
    body: request.form ? new URLSearchParams(request.form) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(30_000),
  });
  return {
    status: response.status,
    text: await response.text(),
    setCookies: response.headers.getSetCookie(),
    location: response.headers.get("location"),
  };
};

class CookieJar {
  private readonly cookies = new Map<string, string>();

  absorb(setCookies: readonly string[]): void {
    for (const raw of setCookies) {
      const pair = raw.split(";")[0] ?? "";
      const at = pair.indexOf("=");
      if (at <= 0) {
        continue;
      }
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1);
      if (/max-age=0/i.test(raw) || value === "") {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

// ─── Proof-of-work challenge ─────────────────────────────────────────────────

export interface PowChallenge {
  setToken: string;
  tokens: string[];
  zeroCount: number;
  iterations: number;
  memorySizeKib: number;
  hashLength: number;
  parallelism: number;
  solutionLimit: number;
}

export type RawHasher = (
  token: string,
  salt: string,
  challenge: PowChallenge,
) => Promise<Buffer>;

/** argon2id over the token with a hex-string salt, raw digest (as the page's worker). */
export const argon2Hasher: RawHasher = async (token, salt, challenge) =>
  await hashRaw(token, {
    // The @node-rs/argon2 binding defaults to Argon2id (2) and Version 0x13 (1).
    salt: Buffer.from(salt),
    memoryCost: challenge.memorySizeKib,
    timeCost: challenge.iterations,
    parallelism: challenge.parallelism,
    outputLen: challenge.hashLength,
  });

/**
 * For every token find a random 16-byte hex salt whose argon2id digest starts
 * with `zeroCount` zero hex digits. Returns the captchaSolution form value, or
 * null when a token has no solution within the limit.
 */
export async function solveChallenge(
  challenge: PowChallenge,
  hasher: RawHasher = argon2Hasher,
  now: () => number = () => performance.now(),
): Promise<string | null> {
  const started = now();
  const solutions: Record<string, string> = {};
  const prefix = "0".repeat(challenge.zeroCount);
  for (const token of challenge.tokens) {
    let solved = false;
    for (let attempt = 0; attempt < challenge.solutionLimit; attempt += 1) {
      const salt = randomBytes(16).toString("hex");
      const digest = await hasher(token, salt, challenge);
      if (digest.toString("hex").startsWith(prefix)) {
        solutions[token] = salt;
        solved = true;
        break;
      }
    }
    if (!solved) {
      return null;
    }
  }
  return JSON.stringify({
    set_token: challenge.setToken,
    solutions,
    taken_time: Math.round(now() - started),
  });
}

/** The page embeds `challengeSet:{set_token:"..",tokens:[..],zero_count:1,hash_function_params:{..},solution_limit:5000}`. */
export function parseChallenge(html: string): PowChallenge | null {
  const start = html.indexOf("challengeSet:{");
  if (start < 0) {
    return null;
  }
  const block = html.slice(start, start + 20_000);
  const setToken = /set_token:"([^"]+)"/.exec(block)?.[1];
  const tokenList = /tokens:\[([^\]]*)\]/.exec(block)?.[1];
  const num = (key: string): number | null => {
    const value = new RegExp(`${key}:(\\d+)`).exec(block)?.[1];
    return value === undefined ? null : Number(value);
  };
  const zeroCount = num("zero_count");
  const iterations = num("iterations");
  const memorySizeKib = num("memory_size");
  const hashLength = num("hash_length");
  const parallelism = num("parallelism");
  const solutionLimit = num("solution_limit");
  if (
    !setToken ||
    tokenList === undefined ||
    zeroCount === null ||
    iterations === null ||
    memorySizeKib === null ||
    hashLength === null ||
    parallelism === null ||
    solutionLimit === null
  ) {
    return null;
  }
  const tokens = [...tokenList.matchAll(/"([^"]+)"/g)].flatMap((m) =>
    m[1] ? [m[1]] : [],
  );
  return {
    setToken,
    tokens,
    zeroCount,
    iterations,
    memorySizeKib,
    hashLength,
    parallelism,
    solutionLimit,
  };
}

// ─── Pages ───────────────────────────────────────────────────────────────────

export function parseCsrf(html: string): string | null {
  return /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? null;
}

/** The 6-digit code in Brave's "Your Verification Code" mail. */
export function parseVerificationCode(body: string): string | null {
  const text = body.replace(/<style[\s\S]*?<\/style>/gi, " ");
  const flat = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  return (
    /sign-in process:\s*(\d{6})\b/i.exec(flat)?.[1] ??
    /verification code[^0-9]{0,80}(\d{6})\b/i.exec(flat)?.[1] ??
    null
  );
}

const usageWindow = z.object({
  requests: z.number(),
  cost: z.number(),
});
const planUsage = z.object({
  name: z.string(),
  billingModel: z.string(),
  prepaidRemainingCents: z.number().nullable(),
  previousMonthUsage: usageWindow,
  currentMonthUsage: usageWindow,
});
const planUsages = z.array(planUsage);

export interface BraveDashboardReading {
  /** Month-to-date cost over all plans, USD */
  monthCostUsd: number;
  monthRequests: number;
  previousMonthCostUsd: number;
  /** Sum of prepaid plan balances, null when no prepaid plan exists */
  prepaidBalanceUsd: number | null;
  plans: string[];
}

/** `subscriptionUsages:[...]` is a JS object literal (unquoted keys, `.58`). */
export function parseDashboard(html: string): BraveDashboardReading | null {
  const marker = "subscriptionUsages:";
  const at = html.indexOf(marker);
  if (at < 0) {
    return null;
  }
  const open = at + marker.length;
  if (html[open] !== "[") {
    return null;
  }
  let depth = 0;
  let inString = false;
  let end = -1;
  for (let i = open; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (ch === "\\") {
        i += 1;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "[" || ch === "{") {
      depth += 1;
    } else if (ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) {
    return null;
  }
  const json = html
    .slice(open, end + 1)
    .replace(/([{,])([A-Za-z_]\w*):/g, '$1"$2":')
    .replace(/:\.(\d)/g, ":0.$1");
  let parsed: ReturnType<typeof planUsages.safeParse>;
  try {
    parsed = planUsages.safeParse(JSON.parse(json));
  } catch {
    return null;
  }
  if (!parsed.success) {
    return null;
  }
  const prepaid = parsed.data.filter((p) => p.prepaidRemainingCents !== null);
  return {
    monthCostUsd: parsed.data.reduce(
      (sum, p) => sum + p.currentMonthUsage.cost,
      0,
    ),
    monthRequests: parsed.data.reduce(
      (sum, p) => sum + p.currentMonthUsage.requests,
      0,
    ),
    previousMonthCostUsd: parsed.data.reduce(
      (sum, p) => sum + p.previousMonthUsage.cost,
      0,
    ),
    prepaidBalanceUsd:
      prepaid.length === 0
        ? null
        : prepaid.reduce((sum, p) => sum + (p.prepaidRemainingCents ?? 0), 0) /
          100,
    plans: parsed.data.map((p) => p.name),
  };
}

// ─── Sign-in ─────────────────────────────────────────────────────────────────

export interface BraveCredentials {
  email: string;
  password: string;
}

export interface BraveDeps {
  web: WebClient;
  /** Newest unconsumed Brave code mail at/after `notBefore`; marks it seen. */
  fetchCodeMail(notBefore: Date): Promise<string | null>;
  hasher: RawHasher;
  now(): number;
  sleep(ms: number): Promise<void>;
}

interface Session {
  jar: CookieJar;
}

type LoginResult =
  | { session: Session; reason: null }
  | { session: null; reason: string };

const formHeaders = (jar: CookieJar): Record<string, string> => ({
  cookie: jar.header(),
  origin: BASE,
  accept: "application/json",
  "x-sveltekit-action": "true",
});

const actionResult = z.object({
  type: z.string(),
  location: z.string().optional(),
});

function actionOf(response: WebResponse): { type: string; location?: string } {
  try {
    const parsed = actionResult.safeParse(JSON.parse(response.text));
    return parsed.success ? parsed.data : { type: "unknown" };
  } catch {
    return { type: "unknown" };
  }
}

async function loadPage(
  deps: BraveDeps,
  jar: CookieJar,
  path: string,
): Promise<WebResponse> {
  const response = await deps.web({
    url: `${BASE}${path}`,
    method: "GET",
    headers: { cookie: jar.header() },
  });
  jar.absorb(response.setCookies);
  return response;
}

async function captchaFor(
  deps: BraveDeps,
  html: string,
): Promise<{ value: string } | { value: null; reason: string }> {
  const challenge = parseChallenge(html);
  if (!challenge) {
    return { value: "" };
  }
  const solved = await solveChallenge(challenge, deps.hasher, () => deps.now());
  return solved === null
    ? { value: null, reason: "Brave captcha had no solution within its limit" }
    : { value: solved };
}

async function signIn(
  deps: BraveDeps,
  credentials: BraveCredentials,
): Promise<LoginResult> {
  const jar = new CookieJar();
  const page = await loadPage(deps, jar, "/login");
  const csrf = parseCsrf(page.text);
  if (page.status !== 200 || !csrf) {
    return {
      session: null,
      reason: `Brave login page unavailable (HTTP ${page.status})`,
    };
  }
  const captcha = await captchaFor(deps, page.text);
  if (captcha.value === null) {
    return { session: null, reason: captcha.reason };
  }
  const startedAt = new Date();
  const login = await deps.web({
    url: `${BASE}/login`,
    method: "POST",
    headers: formHeaders(jar),
    form: {
      csrf,
      captchaSolution: captcha.value,
      username: credentials.email,
      password: credentials.password,
    },
  });
  jar.absorb(login.setCookies);
  const loginAction = actionOf(login);
  if (loginAction.type === "failure") {
    return {
      session: null,
      reason: "Brave sign-in rejected (check credentials or captcha)",
    };
  }
  if (loginAction.type !== "redirect") {
    return {
      session: null,
      reason: `Brave sign-in response unexpected (HTTP ${login.status})`,
    };
  }
  if (loginAction.location?.startsWith("/verify-otp")) {
    return await verifyCode(deps, jar, startedAt);
  }
  return { session: { jar }, reason: null };
}

async function verifyCode(
  deps: BraveDeps,
  jar: CookieJar,
  startedAt: Date,
): Promise<LoginResult> {
  const notBefore = new Date(startedAt.getTime() - 60_000);
  const otpPage = await loadPage(deps, jar, "/verify-otp");
  const csrf = parseCsrf(otpPage.text);
  if (otpPage.status !== 200 || !csrf) {
    return {
      session: null,
      reason: `Brave code page unavailable (HTTP ${otpPage.status})`,
    };
  }
  const captcha = await captchaFor(deps, otpPage.text);
  if (captcha.value === null) {
    return { session: null, reason: captcha.reason };
  }
  let code: string | null = null;
  const deadline = Date.now() + CODE_WAIT_MS;
  while (code === null && Date.now() < deadline) {
    const body = await deps.fetchCodeMail(notBefore);
    code = body === null ? null : parseVerificationCode(body);
    if (code === null) {
      await deps.sleep(CODE_POLL_MS);
    }
  }
  if (code === null) {
    return {
      session: null,
      reason:
        "Brave verification code mail did not arrive in Thea's inbox within 2 minutes",
    };
  }
  const verify = await deps.web({
    url: `${BASE}/verify-otp?/verify`,
    method: "POST",
    headers: formHeaders(jar),
    form: { csrf, captchaSolution: captcha.value, otp: code },
  });
  jar.absorb(verify.setCookies);
  const action = actionOf(verify);
  return action.type === "redirect"
    ? { session: { jar }, reason: null }
    : { session: null, reason: "Brave rejected the verification code" };
}

// ─── Cached read ─────────────────────────────────────────────────────────────

interface AccountCache {
  session: Session | null;
  retryAt: number;
  pending: Promise<LoginResult> | null;
}

const accounts = new Map<string, AccountCache>();

export function resetBraveSessionCache(): void {
  accounts.clear();
}

async function readDashboard(
  deps: BraveDeps,
  session: Session,
): Promise<BraveDashboardReading | "signed-out" | null> {
  const page = await loadPage(deps, session.jar, "/app/dashboard");
  if (page.status >= 300 && page.status < 400) {
    return "signed-out";
  }
  if (page.status !== 200) {
    return null;
  }
  return parseDashboard(page.text) ?? "signed-out";
}

export type BraveDashboardResult =
  | { status: "ok"; reading: BraveDashboardReading }
  | { status: "failed"; reason: string };

/** Sign in when needed (cached per account), read the dashboard, re-login once if the session died. */
export async function readBraveDashboard(
  deps: BraveDeps,
  credentials: BraveCredentials,
): Promise<BraveDashboardResult> {
  const cache = accounts.get(credentials.email) ?? {
    session: null,
    retryAt: 0,
    pending: null,
  };
  accounts.set(credentials.email, cache);
  if (cache.retryAt > Date.now()) {
    return {
      status: "failed",
      reason: "Brave dashboard sign-in is paused after a failed attempt",
    };
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!cache.session) {
      cache.pending ??= signIn(deps, credentials)
        .catch((): LoginResult => ({
          session: null,
          reason: "Brave sign-in request failed",
        }))
        .finally(() => {
          cache.pending = null;
        });
      const login = await cache.pending;
      if (!login.session) {
        cache.retryAt = Date.now() + RETRY_AFTER_FAILURE_MS;
        return { status: "failed", reason: login.reason };
      }
      cache.session = login.session;
    }
    const reading = await readDashboard(deps, cache.session).catch(() => null);
    if (reading === "signed-out") {
      cache.session = null;
      continue;
    }
    if (reading === null) {
      return { status: "failed", reason: "Brave dashboard request failed" };
    }
    return { status: "ok", reading };
  }
  cache.retryAt = Date.now() + RETRY_AFTER_FAILURE_MS;
  return { status: "failed", reason: "Brave dashboard kept signing out" };
}

export function braveReadingToResult(
  reading: BraveDashboardReading,
): ProviderResult {
  const prepaid = reading.prepaidBalanceUsd;
  return {
    status: "ok",
    balanceUsd: prepaid,
    balanceNative: prepaid,
    unit: "usd",
    cumulativeUsageUsd: reading.monthCostUsd,
    note: `${prepaid === null ? "postpaid plans, no prepaid balance" : "prepaid balance from the dashboard"}; month to date $${reading.monthCostUsd.toFixed(2)} over ${reading.monthRequests} requests, previous month $${reading.previousMonthCostUsd.toFixed(2)}`,
  };
}

/** Live dependencies, or null when Thea's mailbox env is not configured. */
export function liveBraveDeps(): BraveDeps | null {
  const mailbox = resolveSystemMailboxConfig(null, {
    THEA_MAIL_ADDRESS: systemMailboxEnv.THEA_MAIL_ADDRESS,
    THEA_MAIL_HOST: systemMailboxEnv.THEA_MAIL_HOST,
    THEA_MAIL_PASSWORD: systemMailboxEnv.THEA_MAIL_PASSWORD,
  });
  if (!mailbox) {
    return null;
  }
  return {
    web: liveWebClient,
    async fetchCodeMail(notBefore) {
      const mail = await takeNewestUnseenMail(mailbox.imap, {
        fromIncludes: "brave.com",
        notBefore,
      }).catch(() => null);
      return mail ? mail.bodyText : null;
    },
    hasher: argon2Hasher,
    now: () => performance.now(),
    sleep: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      }),
  };
}
