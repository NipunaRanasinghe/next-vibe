/**
 * A browser can lose its HTTP and WebSocket connections together while
 * navigator.onLine stays true. Keep a bounded history in this page so the
 * closest independent observation survives later traffic and retry reports.
 */
const NEARBY_FAILURE_MS = 10_000;
const TRANSPORT_SAMPLE_LIMIT = 8;

type Transport = "http" | "websocket";
interface Failure {
  requestId: string;
  at: number;
}
const failures: Record<Transport, Failure[]> = { http: [], websocket: [] };

interface EdgeResponse {
  at: number;
  requestId: string;
  edgeRequestId: string | null;
  node: string;
  status: number;
  /** Endpoint path + method of the call that got this edge answer. */
  endpoint?: string;
}

const edgeResponses: EdgeResponse[] = [];

type RequestAbortEvidence = {
  endpoint: string;
  requestId: string;
  phase: string | null;
  responseStatus: number | null;
};

const requestAborts = new WeakMap<Error, RequestAbortEvidence[]>();

/** Match an unhandled abort by the actual AbortSignal reason, never by timing. */
export function recordBrowserRequestAbort(
  reason: Error,
  receipt: RequestAbortEvidence,
): void {
  const receipts = requestAborts.get(reason);
  if (!receipts) {
    requestAborts.set(reason, [receipt]);
    return;
  }
  if (
    receipts.length < TRANSPORT_SAMPLE_LIMIT &&
    !receipts.some(({ requestId }) => requestId === receipt.requestId)
  ) {
    receipts.push(receipt);
  }
}

export function browserRequestAbortEvidence(
  reason: Error,
): readonly RequestAbortEvidence[] | undefined {
  return requestAborts.get(reason);
}

function recordSample<T extends Failure>(samples: T[], sample: T): void {
  const previous = samples.findIndex(
    ({ requestId }) => requestId === sample.requestId,
  );
  if (previous >= 0) {
    samples.splice(previous, 1);
  }
  samples.push(sample);
  if (samples.length > TRANSPORT_SAMPLE_LIMIT) {
    samples.shift();
  }
}

function nearestSample<T extends Failure>(
  samples: readonly T[],
  at: number,
  excludeRequestId?: string | ReadonlySet<string>,
): T | undefined {
  let nearest: T | undefined;
  let nearestDistance = NEARBY_FAILURE_MS;
  for (const sample of samples) {
    const excluded =
      typeof excludeRequestId === "string"
        ? sample.requestId === excludeRequestId
        : excludeRequestId?.has(sample.requestId) === true;
    const distance = Math.abs(sample.at - at);
    if (!excluded && distance <= nearestDistance) {
      nearest = sample;
      nearestDistance = distance;
    }
  }
  return nearest;
}

export function recordBrowserEdgeResponse(response: EdgeResponse): void {
  recordSample(edgeResponses, response);
}

function nearbyBrowserEdgeResponse(
  at: number,
  excludeRequestId?: string,
  side?: "before" | "at-or-after",
): (Omit<EdgeResponse, "at"> & { offsetMs: number }) | undefined {
  const samples = side
    ? edgeResponses.filter((sample) =>
        side === "before" ? sample.at < at : sample.at >= at,
      )
    : edgeResponses;
  const response = nearestSample(samples, at, excludeRequestId);
  if (!response) {
    return undefined;
  }
  const { at: responseAt, ...details } = response;
  return { ...details, offsetMs: responseAt - at };
}

export function browserTransportComparison(
  transport: Transport,
  at: number,
  excludeRequestId?: string,
):
  | (Partial<NonNullable<ReturnType<typeof nearbyBrowserTransportFailure>>> & {
      edgeResponse?: NonNullable<ReturnType<typeof nearbyBrowserEdgeResponse>>;
      precedingEdgeResponse?: NonNullable<
        ReturnType<typeof nearbyBrowserEdgeResponse>
      >;
      followingEdgeResponse?: NonNullable<
        ReturnType<typeof nearbyBrowserEdgeResponse>
      >;
    })
  | undefined {
  const failure = nearbyBrowserTransportFailure(
    transport,
    at,
    excludeRequestId,
  );
  const edgeResponse = nearbyBrowserEdgeResponse(at, excludeRequestId);
  if (!edgeResponse) {
    return failure;
  }
  // A receipt just before the drop does not say whether another request
  // still reached the edge afterward. Keep the nearest receipt on that side.
  const opposite = nearbyBrowserEdgeResponse(
    at,
    excludeRequestId,
    edgeResponse.offsetMs < 0 ? "at-or-after" : "before",
  );
  return {
    ...failure,
    edgeResponse,
    ...(opposite
      ? edgeResponse.offsetMs < 0
        ? { followingEdgeResponse: opposite }
        : { precedingEdgeResponse: opposite }
      : {}),
  };
}

interface ApplicationScriptFailure {
  [key: string]: string | number | null;
  resource: string | null;
  edgeRequestId: string | null;
  responseStatus: number | null;
  timingPhase: string | null;
}

let latestApplicationScriptFailure:
  | { at: number; evidence: ApplicationScriptFailure }
  | undefined;

export function recordApplicationScriptFailure(
  evidence: ApplicationScriptFailure,
  at: number,
): void {
  latestApplicationScriptFailure = { at, evidence };
}

export function recordBrowserTransportFailure(
  transport: Transport,
  requestId: string,
  at: number,
): void {
  recordSample(failures[transport], { requestId, at });
}

export function nearbyBrowserTransportFailure(
  transport: Transport,
  at: number,
  excludeRequestId?: string | ReadonlySet<string>,
): { transport: Transport; requestId: string; offsetMs: number } | undefined {
  const failure = nearestSample(failures[transport], at, excludeRequestId);
  return failure
    ? { transport, requestId: failure.requestId, offsetMs: failure.at - at }
    : undefined;
}

/** Test hook: clear recorded transport evidence between isolated test cases. */
export function resetBrowserTransportEvidenceForTests(): void {
  failures.http.length = 0;
  failures.websocket.length = 0;
  edgeResponses.length = 0;
  latestApplicationScriptFailure = undefined;
}

export function routeRenderTransportEvidence(at: number): {
  script: (ApplicationScriptFailure & { offsetMs: number }) | null;
  http: NonNullable<ReturnType<typeof nearbyBrowserTransportFailure>> | null;
  websocket: NonNullable<
    ReturnType<typeof nearbyBrowserTransportFailure>
  > | null;
} {
  const failure = latestApplicationScriptFailure;
  const offsetMs = failure ? failure.at - at : 0;
  return {
    script:
      failure && Math.abs(offsetMs) <= NEARBY_FAILURE_MS
        ? { ...failure.evidence, offsetMs }
        : null,
    http: nearbyBrowserTransportFailure("http", at) ?? null,
    websocket: nearbyBrowserTransportFailure("websocket", at) ?? null,
  };
}
