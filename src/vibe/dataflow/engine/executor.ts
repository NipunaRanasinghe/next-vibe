/**
 * Vibe Sense - Node Executor
 *
 * All nodes are endpoint nodes dispatched via RouteExecutionExecutor.
 * No switch on node type - single execution path for everything.
 */

import "server-only";

import { makeHeadlessContext } from "next-vibe/core/execution-context";

import { getEndpoint } from "@/generated/endpoints/endpoint";

import { getFullPath } from "../../core/core-utils/path";
import { Methods } from "../../core/definition/enums";
import { defaultLocale } from "../../core/i18n/core/config";
import type { ResponseType } from "../../core/route/response.schema";
import type { WidgetData } from "../../core/utils/json";
import { RouteExecutionExecutor } from "../../execute-tool/repository/core";
import type { JwtPayloadType } from "../../identity/auth/types";
import { UserPermissionRole } from "../../identity/roles/enum";
import type { createEndpointLogger } from "../../logger/server";
import { Platform } from "../../platforms/platforms";
import { RunningTaskRegistry } from "../../tasks/watchdog/registry";
import { GraphResolution } from "../enum";
import type { GraphNodeConfig } from "../graph/schema";
import type { GraphEdge } from "../graph/types";
import {
  type DataPoint,
  DataPointSchema,
  type Resolution,
  type SignalEvent,
  type TimeRange,
} from "../shared/fields";
import {
  needsScaleUp,
  onlyClosedBuckets,
  scaleUpSeries,
} from "../shared/range";
import { readDatapoints, writeDatapoints } from "../store/datapoints";
import { writeSignals } from "../store/signals";
import { alertContext, freshFiredAlertSignal } from "./alert";

// ─── System Constants ─────────────────────────────────────────────────────────

const VIBE_SENSE_SYSTEM_USER: JwtPayloadType = {
  id: "system-vibe-sense",
  leadId: "system-vibe-sense-lead",
  isPublic: false,
  roles: [UserPermissionRole.ADMIN],
};

const VIBE_SENSE_ABORT_CONTROLLER = new AbortController();

const VIBE_SENSE_STREAM_CONTEXT = makeHeadlessContext(
  VIBE_SENSE_ABORT_CONTROLLER.signal,
  // Vibe-sense runs live — never under fixtures.
  undefined,
  // no user context — UTC (dates not user-facing here)
  "UTC",
);

// ─── Execution Context ────────────────────────────────────────────────────────

export interface ExecutionContext {
  requestedRange: TimeRange;
  nodeRanges: Map<string, TimeRange>;
  logger: ReturnType<typeof createEndpointLogger>;
  graphId: string;
  /** Graph slug, when the caller has it — only used to label log lines. */
  graphSlug?: string;
  graphNodes: Record<string, GraphNodeConfig>;
  graphEdges: GraphEdge[];
  /**
   * Resolved output series. Keyed by "nodeId" for the default output field,
   * or "nodeId:fieldName" for named output fields (multi-output nodes).
   */
  resolvedSeries: Map<string, DataPoint[]>;
  resolvedSignals: Map<string, SignalEvent[]>;
  unavailableNodes: Set<string>;
  nodeResolutions: Map<string, Resolution>;
  graphResolution?: Resolution;
  backtestRunId?: string;
  replayResolution?: Resolution;
  readOnly?: boolean;
  displayResolution?: Resolution;
}

// ─── Execute Node ─────────────────────────────────────────────────────────────

/**
 * Execute a single node. All nodes dispatch via their endpoint alias.
 * Populates ctx.resolvedSeries / ctx.resolvedSignals.
 */
export async function executeNode(
  nodeId: string,
  nodeConfig: GraphNodeConfig,
  ctx: ExecutionContext,
): Promise<{ error: string } | { blocked: true } | undefined> {
  const { requestedRange, graphId, readOnly } = ctx;
  const replaying = ctx.backtestRunId !== undefined;
  const writeLive = !replaying && !readOnly;
  if (replaying && nodeConfig.endpointPath) {
    const kind = await getReplayEndpointKind(nodeConfig.endpointPath);
    if (kind === "action") {
      return { blocked: true };
    }
    if (kind === "unsupported") {
      return { error: "Endpoint is not approved for historical replay" };
    }
  }
  const resolution =
    ctx.replayResolution ??
    nodeConfig.resolution ??
    ctx.graphResolution ??
    GraphResolution.ONE_DAY;
  const incomingEdges = ctx.graphEdges.filter((e) => e.to === nodeId);
  const upstreamResolution = incomingEdges
    .map((edge) => ctx.nodeResolutions.get(edge.from))
    .find((r): r is Resolution => r !== undefined);
  // Indicators and transformers do not resample; their output points keep the
  // upstream bucket length. Only readOnly display coarsening changes it.
  const seriesResolution = upstreamResolution ?? resolution;
  const effectiveResolution =
    readOnly &&
    ctx.displayResolution &&
    needsScaleUp(seriesResolution, ctx.displayResolution)
      ? ctx.displayResolution
      : seriesResolution;

  ctx.nodeResolutions.set(nodeId, effectiveResolution);

  // Gated nodes (downstream of a signal): only run when signal fired
  if (!replaying && isGatedByEvaluator(nodeId, ctx)) {
    if (readOnly) {
      return undefined;
    }
    const fired = findGatingSignals(nodeId, ctx).filter((s) => s.fired);
    if (fired.length === 0) {
      return undefined;
    }
  }

  // ReadOnly + cached: serve from store when available
  const fetchRange = ctx.nodeRanges.get(nodeId) ?? requestedRange;
  if (readOnly && !replaying && nodeConfig.persist === "always") {
    const stored = await readDatapoints(nodeId, graphId, requestedRange);
    if (stored.length > 0) {
      ctx.resolvedSeries.set(
        nodeId,
        maybeScaleUp(stored, seriesResolution, ctx),
      );
      return undefined;
    }
  }

  // Build inputs: standard fields + params + edge-wired series
  const inputs: Record<string, MappedValue> = {
    range: { from: fetchRange.from, to: fetchRange.to },
    resolution,
    lookback: nodeConfig.lookback ?? 0,
    ...(nodeConfig.params ?? {}),
  };

  // Wire upstream series via edge handles (fromHandle → toHandle)
  for (const edge of incomingEdges) {
    const fromField = edge.fromHandle ?? "result";
    const toField = edge.toHandle ?? "source";
    const seriesKey =
      fromField === "result" ? edge.from : `${edge.from}:${fromField}`;
    const upstream = ctx.resolvedSeries.get(seriesKey);
    if (upstream) {
      inputs[toField] = upstream;
    }
  }

  if (
    incomingEdges.some(
      (edge) =>
        ctx.unavailableNodes.has(edge.from) &&
        !((edge.toHandle ?? "source") in inputs),
    )
  ) {
    return replaying
      ? { error: "Upstream input is unavailable for historical replay" }
      : { blocked: true };
  }

  // If this node expects upstream series (has incoming edges) but none resolved,
  // skip execution - calling the endpoint with missing source would fail validation.
  if (incomingEdges.length > 0 && !("source" in inputs)) {
    const hasAnyInput = incomingEdges.some((e) => {
      const toField = e.toHandle ?? "source";
      return toField in inputs;
    });
    if (!hasAnyInput) {
      return replaying
        ? { error: "Upstream input is unavailable for historical replay" }
        : undefined;
    }
  }

  if (!nodeConfig.endpointPath) {
    ctx.logger.debug("[vibe-sense] Node has no endpointPath, skipping", {
      nodeId,
      graphId,
    });
    return undefined;
  }

  if (replaying) {
    // Historical bounds and resolution come from the run, even if a saved
    // node's input overrides or edge handles also supply those fields.
    inputs["range"] = { from: fetchRange.from, to: fetchRange.to };
    inputs["resolution"] = resolution;
  }

  const result = await callEndpoint(
    nodeConfig.endpointPath,
    inputs,
    nodeId,
    ctx,
  );
  if (!result.success) {
    return { error: result.message };
  }
  const response = result.data;

  // Extract result series from response (chunked with macrotask yields so
  // large series validation never blocks the shared request event loop).
  const outputField = nodeConfig.outputField ?? "result";
  const raw = response[outputField];
  const points: DataPoint[] = Array.isArray(raw)
    ? await parseDataPointsYielding(raw)
    : [];

  // Extract signals if response has them
  const rawSignals = response["signals"];
  if (Array.isArray(rawSignals)) {
    const parsedSignals: SignalEvent[] = rawSignals.flatMap((item) => {
      if (
        item !== null &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        "timestamp" in item &&
        "fired" in item
      ) {
        const ts = item.timestamp;
        const f = item.fired;
        const parsedTs =
          ts instanceof Date
            ? ts
            : typeof ts === "string" || typeof ts === "number"
              ? new Date(ts)
              : new Date(Number.NaN);
        const signal: SignalEvent = {
          timestamp: parsedTs,
          fired: Boolean(f),
        };
        if (
          "meta" in item &&
          item.meta !== null &&
          typeof item.meta === "object" &&
          !Array.isArray(item.meta) &&
          !(item.meta instanceof Date)
        ) {
          const cleanMeta: Record<string, string | number | boolean | null> =
            {};
          for (const [k, v] of Object.entries(item.meta)) {
            if (
              typeof v === "string" ||
              typeof v === "number" ||
              typeof v === "boolean" ||
              v === null
            ) {
              cleanMeta[k] = v;
            }
          }
          signal.meta = cleanMeta;
        }
        return [signal];
      }
      return [];
    });
    // Evaluators only score closed buckets: the running bucket is partial
    // (a day at 06:00 holds a quarter of its total) and would fire false
    // drops / threshold misses. It is scored on the first run after it closes.
    // Signal timestamps are the scored series' bucket starts, so the bucket
    // length is the upstream series' resolution (falls back to this node's).
    const now = new Date();
    const scoreThrough =
      replaying && requestedRange.to < now ? requestedRange.to : now;
    const signals = onlyClosedBuckets(
      parsedSignals,
      seriesResolution,
      scoreThrough,
    );
    if (writeLive) {
      await writeSignals(nodeId, graphId, signals);
      if (nodeConfig.alert === true) {
        const fired = freshFiredAlertSignal(
          signals,
          seriesResolution,
          new Date(),
        );
        if (fired) {
          const upstreamId = incomingEdges[0]?.from;
          ctx.logger.error(
            `[sense] Alert fired: ${ctx.graphSlug ?? graphId}/${nodeId}`,
            alertContext(
              graphId,
              fired,
              upstreamId === undefined
                ? undefined
                : ctx.resolvedSeries.get(upstreamId),
            ),
          );
        }
      }
    }
    ctx.resolvedSignals.set(nodeId, signals);
  }

  if (
    points.length > 0 ||
    (replaying && Array.isArray(raw) && raw.length === 0)
  ) {
    const persist = nodeConfig.persist ?? "always";
    if (writeLive && persist === "always") {
      await writeDatapoints(nodeId, graphId, points);
    }
    // Store the full (extended) series in resolvedSeries so downstream nodes
    // (indicators, transformers) see warm-up data even when requestedRange is
    // shorter than one resolution period (e.g. 6h cron with 1d resolution).
    // Trimming to requestedRange is only needed for display/UI, not pipeline use.
    ctx.resolvedSeries.set(nodeId, maybeScaleUp(points, seriesResolution, ctx));
  } else if (nodeConfig.outputField !== undefined) {
    // Scalar output - store single datapoint at range end
    const scalar = response[nodeConfig.outputField];
    const numVal =
      typeof scalar === "number"
        ? scalar
        : typeof scalar === "string"
          ? parseFloat(scalar)
          : NaN;
    if (!isNaN(numVal)) {
      const point: DataPoint = { timestamp: requestedRange.to, value: numVal };
      ctx.resolvedSeries.set(nodeId, [point]);
      if (writeLive && nodeConfig.persist === "always") {
        await writeDatapoints(nodeId, graphId, [point]);
      }
    }
  }

  // Store named output fields for multi-output nodes (e.g. bollinger: upper, middle, lower)
  // Any response field that parses as a TimeSeries gets stored as "nodeId:fieldName"
  for (const [fieldName, fieldValue] of Object.entries(response)) {
    if (
      fieldName === outputField ||
      fieldName === "signals" ||
      fieldName === "meta"
    ) {
      continue;
    }
    if (!Array.isArray(fieldValue)) {
      continue;
    }
    const parsed = await parseDataPointsYielding(fieldValue);
    if (parsed.length > 0 || (replaying && fieldValue.length === 0)) {
      ctx.resolvedSeries.set(
        `${nodeId}:${fieldName}`,
        maybeScaleUp(parsed, seriesResolution, ctx),
      );
    }
  }
  return undefined;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export const DATA_POINT_PARSE_SLICE = 200;

/**
 * Parse a raw datapoint array with macrotask yields between slices so large
 * time-series responses never hold the shared server event loop in one burst.
 */
export async function parseDataPointsYielding(
  raw: readonly WidgetData[],
  sliceSize = DATA_POINT_PARSE_SLICE,
): Promise<DataPoint[]> {
  const points: DataPoint[] = [];
  const boundedSlice = Math.max(1, Math.floor(sliceSize));
  for (let index = 0; index < raw.length; index++) {
    if (index > 0 && index % boundedSlice === 0) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
    const parsed = DataPointSchema.safeParse(raw[index]);
    if (parsed.success) {
      points.push(parsed.data);
    }
  }
  return points;
}

function maybeScaleUp(
  series: DataPoint[],
  nodeResolution: Resolution,
  ctx: ExecutionContext,
): DataPoint[] {
  if (
    ctx.readOnly &&
    ctx.displayResolution &&
    needsScaleUp(nodeResolution, ctx.displayResolution)
  ) {
    return scaleUpSeries(series, nodeResolution, ctx.displayResolution);
  }
  return series;
}

function isGatedByEvaluator(
  targetNodeId: string,
  ctx: ExecutionContext,
): boolean {
  return ctx.graphEdges.some((e) => {
    if (e.to !== targetNodeId) {
      return false;
    }
    const src = ctx.graphNodes[e.from];
    if (!src) {
      return false;
    }
    // Evaluator endpoints have path containing "evaluators"
    return (src.endpointPath ?? "").includes("evaluator");
  });
}

function findGatingSignals(
  targetNodeId: string,
  ctx: ExecutionContext,
): SignalEvent[] {
  for (const edge of ctx.graphEdges) {
    if (edge.to !== targetNodeId) {
      continue;
    }
    const signals = ctx.resolvedSignals.get(edge.from);
    if (signals && signals.length > 0) {
      return signals;
    }
  }
  return [];
}

// ─── Types ───────────────────────────────────────────────────────────────────

type MappedScalar = string | number | boolean | null | Date;
type MappedValue = MappedScalar | DataPoint[] | Record<string, MappedScalar>;

// ─── Endpoint Dispatch ────────────────────────────────────────────────────────

async function getReplayEndpointKind(
  endpointId: string,
): Promise<"compute" | "action" | "unsupported"> {
  const registeredEndpoint = getFullPath(endpointId);
  if (typeof registeredEndpoint !== "string") {
    return "unsupported";
  }
  const endpoint = await getEndpoint(registeredEndpoint);
  if (!endpoint) {
    return "unsupported";
  }

  // Both script nodes execute supplied JavaScript. Only registered Sense
  // computation routes can run during replay.
  switch (endpoint.path.at(-2)) {
    case "data-sources":
    case "indicators":
    case "transformers":
    case "evaluators":
      return endpoint.method === Methods.POST &&
        endpoint.path.at(-1) !== "script"
        ? "compute"
        : "unsupported";
    default:
      return "action";
  }
}

async function callEndpoint(
  endpointId: string,
  input: Record<string, MappedValue>,
  nodeId: string,
  ctx: ExecutionContext,
): Promise<ResponseType<Record<string, WidgetData>>> {
  const { logger } = ctx;
  const toolName = endpointId;

  const data: Record<string, WidgetData> = {};
  for (const [k, v] of Object.entries(input)) {
    data[k] = coerce(v);
  }

  // Use only the registered name. An unresolved node can carry arbitrary
  // text from saved graph configuration.
  const registeredEndpoint = getFullPath(toolName);
  const endDispatch = RunningTaskRegistry.beginPhase(
    typeof registeredEndpoint === "string"
      ? `dataflow-dispatch:${registeredEndpoint}`
      : "dataflow-dispatch:unresolved",
  );
  const result = await RouteExecutionExecutor.executeGenericHandler<
    Record<string, WidgetData>
  >({
    toolName,
    data,
    user: VIBE_SENSE_SYSTEM_USER,
    locale: defaultLocale,
    logger,
    platform: Platform.MCP,
    toolExecutionContext: VIBE_SENSE_STREAM_CONTEXT,
  }).finally(endDispatch);

  if (result.success) {
    return result;
  }

  logger.error(`[vibe-sense] Endpoint call failed: ${toolName}`, {
    error: result.message,
    errorType:
      "errorType" in result && result.errorType
        ? result.errorType.errorKey
        : undefined,
    errorCode:
      "errorType" in result && result.errorType
        ? result.errorType.errorCode
        : undefined,
    nodeId,
    graphId: ctx.graphId,
    graphSlug: ctx.graphSlug,
    inputKeys: Object.keys(data).join(", "),
    inputSample: JSON.stringify(data).slice(0, 500),
  });
  return result;
}

function coerce(val: MappedValue): WidgetData {
  if (val instanceof Date) {
    return val.toISOString();
  }
  if (Array.isArray(val)) {
    return val.map((dp): WidgetData => ({
      timestamp:
        dp.timestamp instanceof Date
          ? dp.timestamp.toISOString()
          : String(dp.timestamp),
      value: dp.value,
      ...(dp.meta ? { meta: dp.meta } : {}),
    }));
  }
  if (val !== null && typeof val === "object") {
    const out: Record<string, WidgetData> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = v instanceof Date ? v.toISOString() : v;
    }
    return out;
  }
  return val;
}
