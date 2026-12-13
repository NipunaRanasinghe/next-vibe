/**
 * Admission for anonymous page renders in the Bun proxy.
 *
 * The Next.js renderer is one JavaScript thread. 2026-12-08 06:19-06:22 a
 * distributed Chrome-posing scraper (Tencent/Alibaba cloud ranges, ~800 /24s,
 * 1,473 new guest leads in 4 minutes) held 362 page renders open at once on
 * one node. Every render waited for the 7-connection guest-lead pool (147
 * waiters), the renderer's own health probe queued behind them, and the node
 * answered real visitors with 503s for minutes.
 *
 * Anonymous page renders (no session cookie) are therefore capped per client
 * network and in total. A request over either cap is answered at once with
 * the proxy's auto-retrying 503 page: it costs no render, no lead and no
 * database connection. Signed-in users, API calls, assets and internal probes
 * are never capped. The caps sit far above normal traffic (single digits of
 * concurrent anonymous renders per node), so a visitor only meets the retry
 * page while a burst is running.
 *
 * The fixed caps alone did not protect the database: 2026-12-08 11:32-11:34
 * the same cohort came back from three /16s. The network cap shed 7,939
 * renders, yet the 24 it admitted (8 per /16, far under the node cap of 48)
 * kept S2's 8-connection pool busy, and guest lead checkouts queued past
 * their 1,500 ms budget by the hundred (lead failures, API 503s for real
 * visitors). The node limit therefore follows the renderer's guest-lead
 * checkout delay (AIMD, like TCP congestion control): a delay at or above a
 * quarter of the lead budget halves the limit from the renders in flight,
 * at most once per lead budget; every page answered below that delay raises
 * it by 1/limit, back up to the fixed cap. The per-network limit shrinks
 * with it, so one network keeps at most a quarter of the reduced capacity.
 *
 * A slow checkout only cuts the limit while anonymous renders fill at least
 * half of it. 2026-12-11 18:47 S1 came back from a deploy drain: its first
 * pages (warm-up probes and signed-in renders, 0-1 anonymous renders in
 * flight) met a cold lead pool, and min(limit, inFlight) / 2 dropped the
 * limit straight from 48 to the floor of 4 (one per network). Three minutes
 * later S1 was the only origin while S2 drained, and a visitor's page
 * prefetches were shed 29 times at 1-3 renders in flight. With so few
 * anonymous renders running they are not what holds the pool, and shedding
 * them relieves nothing.
 */

import { AUTH_TOKEN_COOKIE_NAME, LEAD_ID_COOKIE_NAME } from "@/env/constants";

import { OperationalOutcome } from "../../logger/operational-outcomes";
import {
  sanitizeRoutePath,
  userAgentFamily,
} from "../../logger/request-diagnostics";
import type { EndpointLogger } from "../../logger/types";
import {
  GUEST_LEAD_DB_BUDGET_MS,
  LEAD_CONGESTION_DELAY_MS,
} from "../core/proxy-timing";

/** Concurrent anonymous renders one IPv4 /16 or IPv6 /48 may hold. */
export const ANONYMOUS_RENDERS_PER_NETWORK = 8;
/** Concurrent anonymous renders the node holds in total. */
export const ANONYMOUS_RENDERS_TOTAL = 48;
/** Seconds the shed response asks the client to wait. */
export const ANONYMOUS_RENDER_RETRY_AFTER_S = 5;
/**
 * `X-HA-Readiness` on a shed answer. Both edges log it with every 503, and
 * the edge 503 reporter (ha/edge-lb/edge-503-report.py) leaves these out:
 * the shed is counted here as ANONYMOUS_RENDER_SHED, not an edge failure.
 */
export const ANONYMOUS_RENDER_SHED_READINESS = "v1-anonymous-render-capacity";
/** Floor of the adaptive node limit: anonymous pages never stop entirely. */
export const ANONYMOUS_RENDERS_MIN_TOTAL = 4;

const SHED_REPORT_BATCH_MS = 1000;

export interface AnonymousRenderSlot {
  /** Set once the slot belongs to a streaming upstream body. */
  bodyBound: boolean;
  release: () => void;
}

export type AnonymousRenderAdmission =
  | { admitted: true; slot: AnonymousRenderSlot }
  | {
      admitted: false;
      scope: "network" | "total";
      network: string;
      networkInFlight: number;
      totalInFlight: number;
    };

type RefusedRender = Extract<AnonymousRenderAdmission, { admitted: false }>;
type AdmittedRender = Extract<AnonymousRenderAdmission, { admitted: true }>;

interface WaitingRender {
  headers: Headers;
  finish: (admission: AnonymousRenderAdmission) => void;
}

const networkInFlight = new Map<string, number>();
const waitingNavigations = new Set<WaitingRender>();
const waitingBackground = new Set<WaitingRender>();
let totalInFlight = 0;
let backgroundInFlight = 0;
/** Adaptive node limit (fractional so additive increase can be 1/limit). */
let totalLimit = ANONYMOUS_RENDERS_TOTAL;
let lastDecreaseAt = Number.NEGATIVE_INFINITY;

function currentTotalLimit(): number {
  return Math.floor(totalLimit);
}

function currentNetworkLimit(): number {
  return Math.min(
    ANONYMOUS_RENDERS_PER_NETWORK,
    Math.max(1, Math.floor(totalLimit / 4)),
  );
}

/**
 * Feed the renderer's guest-lead checkout delay (from a page response) into
 * the node limit. Responses that left the renderer before an earlier
 * decrease took effect still report the old load, so the limit is halved at
 * most once per lead budget.
 */
export function reportAnonymousRenderLeadDelay(
  delayMs: number,
  now = performance.now(),
): void {
  if (delayMs >= LEAD_CONGESTION_DELAY_MS) {
    if (
      totalInFlight * 2 >= currentTotalLimit() &&
      now - lastDecreaseAt >= GUEST_LEAD_DB_BUDGET_MS
    ) {
      totalLimit = Math.max(
        ANONYMOUS_RENDERS_MIN_TOTAL,
        Math.min(totalLimit, totalInFlight) / 2,
      );
      lastDecreaseAt = now;
    }
    return;
  }
  totalLimit = Math.min(ANONYMOUS_RENDERS_TOTAL, totalLimit + 1 / totalLimit);
  admitWaitingRenders();
}

/** Current admission limits (for shed reports and tests). */
export function anonymousRenderLimits(): { total: number; network: number } {
  return { total: currentTotalLimit(), network: currentNetworkLimit() };
}

/** Test hook: restore the fixed caps. */
export function resetAnonymousRenderLimit(): void {
  totalLimit = ANONYMOUS_RENDERS_TOTAL;
  lastDecreaseAt = Number.NEGATIVE_INFINITY;
}

function expandIpv6(address: string): string[] | undefined {
  const [head = "", tail, extra] = address.split("::");
  if (extra !== undefined) {
    return undefined;
  }
  const headGroups = head === "" ? [] : head.split(":");
  const tailGroups = tail === undefined || tail === "" ? [] : tail.split(":");
  const missing = 8 - headGroups.length - tailGroups.length;
  if (tail === undefined ? missing !== 0 : missing < 1) {
    return undefined;
  }
  const groups = [
    ...headGroups,
    ...Array.from({ length: tail === undefined ? 0 : missing }, () => "0"),
    ...tailGroups,
  ];
  return groups.every((group) => /^[0-9a-f]{1,4}$/i.test(group))
    ? groups.map((group) => group.toLowerCase().replace(/^0+(?=.)/, ""))
    : undefined;
}

/** IPv4 /16 or IPv6 /48 of an address, undefined when it is not an IP. */
export function clientNetworkKey(ip: string): string | undefined {
  const address = ip.trim().replace(/^\[|\]$/g, "");
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address)?.[1];
  const v4 = mapped ?? address;
  const octets = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(v4);
  if (octets) {
    const [, a = "", b = ""] = octets;
    return Number(a) <= 255 && Number(b) <= 255
      ? `${a}.${b}.0.0/16`
      : undefined;
  }
  const groups = expandIpv6(address.split("%")[0] ?? "");
  return groups ? `${groups.slice(0, 3).join(":")}::/48` : undefined;
}

function hasCookie(cookieHeader: string | null, name: string): boolean {
  return (
    cookieHeader?.split(";").some((pair) => {
      const trimmed = pair.trimStart();
      return trimmed.startsWith(`${name}=`) && trimmed.length > name.length + 1;
    }) ?? false
  );
}

/**
 * A request from one of our own pages: the browser sends same-origin fetch
 * metadata and the guest lead cookie our first response set. Router
 * prefetches of every visible link arrive this way, several at once (prod
 * 2026-12-08 09:01: a real Chrome loading the story pages on three edges
 * from one address had its prefetches of /story/framework, /story/self-host,
 * /story/earn ... shed by the network cap). The 06:20 scraper sent neither
 * fetch metadata nor cookies. Such requests still count toward the node cap.
 */
function isInAppRequest(headers: Headers): boolean {
  return (
    headers.get("sec-fetch-site") === "same-origin" &&
    hasCookie(headers.get("cookie"), LEAD_ID_COOKIE_NAME)
  );
}

function isBackgroundRender(headers: Headers): boolean {
  const family = userAgentFamily(headers.get("user-agent"));
  return (
    family.startsWith("bot") ||
    family.startsWith("script") ||
    headers.get("next-router-prefetch") === "1" ||
    headers.has("next-router-segment-prefetch") ||
    headers.get("purpose") === "prefetch" ||
    headers.get("sec-purpose")?.includes("prefetch") === true
  );
}

/**
 * Admit an anonymous page render, refuse it, or return undefined when the
 * request is not subject to admission (signed in, or no edge-forwarded
 * client address, i.e. an internal probe).
 */
export function admitAnonymousRender(
  headers: Headers,
): AnonymousRenderAdmission | undefined {
  if (hasCookie(headers.get("cookie"), AUTH_TOKEN_COOKIE_NAME)) {
    return undefined;
  }
  const clientIp = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const network = clientIp ? clientNetworkKey(clientIp) : undefined;
  if (!network) {
    return undefined;
  }
  const countsForNetwork = !isInAppRequest(headers);
  const background = isBackgroundRender(headers);
  const inNetwork = networkInFlight.get(network) ?? 0;
  const networkFull = countsForNetwork && inNetwork >= currentNetworkLimit();
  // Leave one network's worth of the adaptive budget available to navigations.
  const backgroundFull =
    background &&
    backgroundInFlight >=
      Math.max(1, currentTotalLimit() - currentNetworkLimit());
  if (networkFull || backgroundFull || totalInFlight >= currentTotalLimit()) {
    return {
      admitted: false,
      scope: networkFull ? "network" : "total",
      network,
      networkInFlight: inNetwork,
      totalInFlight,
    };
  }
  if (countsForNetwork) {
    networkInFlight.set(network, inNetwork + 1);
  }
  totalInFlight++;
  if (background) {
    backgroundInFlight++;
  }
  let released = false;
  const slot: AnonymousRenderSlot = {
    bodyBound: false,
    release: (): void => {
      if (released) {
        return;
      }
      released = true;
      totalInFlight--;
      if (background) {
        backgroundInFlight--;
      }
      if (countsForNetwork) {
        const remaining = (networkInFlight.get(network) ?? 1) - 1;
        if (remaining > 0) {
          networkInFlight.set(network, remaining);
        } else {
          networkInFlight.delete(network);
        }
      }
      admitWaitingRenders();
    },
  };
  return { admitted: true, slot };
}

function admitWaitingRenders(): void {
  for (const queue of [waitingNavigations, waitingBackground]) {
    for (const waiter of queue) {
      const admission = admitAnonymousRender(waiter.headers);
      if (admission?.admitted) {
        waiter.finish(admission);
      }
    }
  }
}

/** Hold a bounded burst without taking a renderer slot or opening a DB query. */
export function waitForAnonymousRender(
  headers: Headers,
  refusal: RefusedRender,
  signal: AbortSignal,
): Promise<AdmittedRender | RefusedRender> {
  const background = isBackgroundRender(headers);
  const queue = background ? waitingBackground : waitingNavigations;
  if (
    signal.aborted ||
    waitingNavigations.size + waitingBackground.size >=
      ANONYMOUS_RENDERS_TOTAL ||
    (background &&
      waitingBackground.size >=
        ANONYMOUS_RENDERS_TOTAL - ANONYMOUS_RENDERS_PER_NETWORK)
  ) {
    return Promise.resolve(refusal);
  }
  return new Promise((resolve) => {
    const waiter: WaitingRender = {
      headers,
      finish: (admission): void => {
        queue.delete(waiter);
        signal.removeEventListener("abort", cancel);
        resolve(admission);
      },
    };
    const cancel = (): void => waiter.finish(refusal);
    queue.add(waiter);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export function anonymousRendersInFlight(): number {
  return totalInFlight;
}

interface ShedBatch {
  count: number;
  byScope: Record<"network" | "total", number>;
  networks: Map<string, number>;
  paths: Map<string, number>;
  maxTotalInFlight: number;
}

let shedBatch: ShedBatch | undefined;

function topEntries(counts: Map<string, number>, limit: number): string {
  return [...counts]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, count]) => `${key} x${String(count)}`)
    .join(", ");
}

/**
 * Count one shed render. Sheds within a second land as one counted outcome
 * line (a burst sheds hundreds per second; one log line each would be noise).
 */
export function recordAnonymousRenderShed(
  refusal: Extract<AnonymousRenderAdmission, { admitted: false }>,
  pathname: string,
  logger: EndpointLogger,
): void {
  if (!shedBatch) {
    const batch: ShedBatch = {
      count: 0,
      byScope: { network: 0, total: 0 },
      networks: new Map(),
      paths: new Map(),
      maxTotalInFlight: 0,
    };
    shedBatch = batch;
    setTimeout(() => {
      shedBatch = undefined;
      logger.info(OperationalOutcome.ANONYMOUS_RENDER_SHED, {
        outcomeCount: batch.count,
        networkCapShed: batch.byScope.network,
        totalCapShed: batch.byScope.total,
        maxTotalInFlight: batch.maxTotalInFlight,
        perNetworkLimit: currentNetworkLimit(),
        totalLimit: currentTotalLimit(),
        fixedPerNetworkLimit: ANONYMOUS_RENDERS_PER_NETWORK,
        fixedTotalLimit: ANONYMOUS_RENDERS_TOTAL,
        lastLimitCutAgoMs: Number.isFinite(lastDecreaseAt)
          ? Math.round(performance.now() - lastDecreaseAt)
          : null,
        topNetworks: topEntries(batch.networks, 5),
        topPaths: topEntries(batch.paths, 5),
      });
    }, SHED_REPORT_BATCH_MS);
  }
  shedBatch.count++;
  shedBatch.byScope[refusal.scope]++;
  shedBatch.maxTotalInFlight = Math.max(
    shedBatch.maxTotalInFlight,
    refusal.totalInFlight,
  );
  shedBatch.networks.set(
    refusal.network,
    (shedBatch.networks.get(refusal.network) ?? 0) + 1,
  );
  const route = sanitizeRoutePath(pathname);
  shedBatch.paths.set(route, (shedBatch.paths.get(route) ?? 0) + 1);
}
