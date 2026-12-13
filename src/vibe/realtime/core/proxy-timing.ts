export const PROXY_TIMING_METRIC = "vibe-proxy";
export const EDGE_TIMING_METRIC = "vibe-edge";
export const EDGE_REQUEST_TIMING_METRIC = "vibe-edge-request";
export const DOCUMENT_EDGE_REQUEST_HEADER = "x-vibe-document-edge-request";
const LEAD_TIMING_METRIC = "vibe-lead";

/** Time the middleware may spend on a guest lead's database work. */
export const GUEST_LEAD_DB_BUDGET_MS = 1500;

/**
 * Guest-lead checkout delay that marks the lead pool as congested. The Bun
 * proxy shrinks anonymous render admission above it; the lead middleware
 * serves public pages without provisioning a lead above it.
 */
export const LEAD_CONGESTION_DELAY_MS = GUEST_LEAD_DB_BUDGET_MS / 4;

/**
 * Internal response header from the renderer to the Bun proxy: the current
 * guest-lead pool checkout delay in ms (oldest queued checkout, or the
 * longest checkout wait in the last second). The proxy reads it to size its
 * anonymous render admission and strips it before the response leaves.
 */
export const LEAD_CHECKOUT_DELAY_HEADER = "x-vibe-lead-checkout-delay";
/** Internal renderer diagnosis, stripped by the proxy. */
export const LEAD_DATABASE_PHASE_HEADER = "x-vibe-lead-database-phase";

const leadDatabasePhases = new Set([
  "pool-unavailable",
  "before-checkout",
  "checkout",
  "lookup",
  "begin",
  "provision",
  "find-reusable-guest",
  "insert-guest",
  "link-guest-pool",
  "commit",
  "driver",
]);

export function readLeadDatabasePhaseHeader(value: string | null): {
  phase: string;
  rendererStallMs?: number;
} | null {
  const [phase, stall] = value?.split(";", 2) ?? [];
  return phase && leadDatabasePhases.has(phase)
    ? { phase, rendererStallMs: readLeadCheckoutDelayHeader(stall ?? null) ?? undefined }
    : null;
}

/**
 * Internal response header from the app to the Bun proxy: this 5xx is an
 * outcome the app already logged and counted (value names which one), so the
 * proxy counts it instead of logging "[Proxy] Upstream returned an HTTP
 * failure". Stripped before the response leaves.
 */
export const HANDLED_OUTCOME_HEADER = "x-vibe-handled-outcome";
/** A /v1 call refused while our provider account is held (spend cap, balance). */
export const HANDLED_OUTCOME_PROVIDER_ACCOUNT_HOLD = "provider-account-hold";
/**
 * An API answer typed EXTERNAL_SERVICE_ERROR (a scraper, provider or peer
 * failed): the app logged it as "API Error" with the cause, and the failing
 * call logged its own evidence where it failed.
 */
export const HANDLED_OUTCOME_EXTERNAL_SERVICE_ERROR = "external-service-error";

export function readLeadCheckoutDelayHeader(
  value: string | null,
): number | null {
  return value && /^\d{1,6}$/.test(value) ? Number(value) : null;
}

type LeadFailurePhase = "lookup" | "crawler-policy" | "geo" | "provision";

export function leadFailureTimingHeader(phase: LeadFailurePhase): string {
  return `${LEAD_TIMING_METRIC};desc="${phase}"`;
}

export function readLeadFailureTimingHeader(
  header: string | null,
): LeadFailurePhase | null {
  const phase = readTimingDescription(header, LEAD_TIMING_METRIC);
  return phase === "lookup" ||
    phase === "crawler-policy" ||
    phase === "geo" ||
    phase === "provision"
    ? phase
    : null;
}

export type ProxyTimingStage =
  | "anonymous-render-capacity"
  | "database-unavailable"
  | "request-body-read-failed"
  | "upstream-response"
  | "upstream-timeout"
  | "upstream-unavailable";

export function proxyTimingHeader(stage: ProxyTimingStage): string {
  return `${PROXY_TIMING_METRIC};desc="${stage}"`;
}

export function readProxyTimingStage(
  value: string | undefined,
): ProxyTimingStage | null {
  return value === "anonymous-render-capacity" ||
    value === "database-unavailable" ||
    value === "request-body-read-failed" ||
    value === "upstream-response" ||
    value === "upstream-timeout" ||
    value === "upstream-unavailable"
    ? value
    : null;
}

export function readProxyTimingHeader(
  header: string | null,
): ProxyTimingStage | null {
  return readProxyTimingStage(
    readTimingDescription(header, PROXY_TIMING_METRIC),
  );
}

export function readEdgeTimingNode(
  value: string | undefined,
): "s1" | "s2" | null {
  return value === "s1" || value === "s2" ? value : null;
}

export function readEdgeTimingHeader(
  header: string | null,
): "s1" | "s2" | null {
  return readEdgeTimingNode(readTimingDescription(header, EDGE_TIMING_METRIC));
}

export function readEdgeRequestId(value: string | undefined): string | null {
  return value && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)
    ? value
    : null;
}

export function readEdgeRequestTimingHeader(
  header: string | null,
): string | null {
  return readEdgeRequestId(
    readTimingDescription(header, EDGE_REQUEST_TIMING_METRIC),
  );
}

function readTimingDescription(
  header: string | null,
  name: string,
): string | undefined {
  const metric = header
    ?.split(",")
    .find((part) => part.trimStart().startsWith(`${name};desc="`));
  return metric?.split('"')[1];
}
