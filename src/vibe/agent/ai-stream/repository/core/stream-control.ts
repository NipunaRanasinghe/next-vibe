/**
 * StreamControl — the `stream-control` signal for a running AI stream, keyed by
 * threadId. Cancellation reaches the stream in WHATEVER process/instance runs it.
 *
 * A thin wrapper over KeyedRemoteSignal (the one WS-hub + bridge primitive):
 *   - DELIVER (cancel endpoint): publishes a `stream-control` event to the
 *     thread's channel. Set `targetInstanceId` to reach a stream on another
 *     instance (a remote-folder loop).
 *   - SUBSCRIBE (the running stream): subscribes to the same channel and aborts
 *     its own controller when a signal for its threadId arrives.
 *
 * The primitive spans PROCESSES (proxy ↔ app) and, with a targetInstanceId,
 * INSTANCES — in local mode too, not only redis. Channel + event name are
 * DERIVED from the ai-stream POST definition. NO in-memory map, NO DB.
 */

import "server-only";

import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { WsWireMessage } from "next-vibe/realtime/core/types";
import {
  KeyedRemoteSignal,
  type KeyedSignalSubscription,
} from "next-vibe/realtime/server/keyed-signal";

import streamDefinition from "../../stream/definition";

/** Extensible; only `cancel` today (add e.g. `pause` later if needed). */
export type StreamControlAction = "cancel";

interface StreamControlSignal {
  source: "replacement" | "watchdog" | "cancel-request" | "legacy-control";
}

type StreamControlDelivery =
  | { source: "replacement"; replacingRunId: string; replacedRunId?: string }
  | { source: "watchdog" | "cancel-request" };

const STREAM_CONTROL_EVENT = "stream-control" as const;

/** A delayed replacement signal can reach the subscription it just created. */
export function parseStreamControl(
  payload: WsWireMessage["data"]["payload"],
  threadId: string,
  streamRunId: string,
): StreamControlSignal | null {
  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    payload instanceof Date ||
    payload.threadId !== threadId ||
    payload.action !== "cancel"
  ) {
    return null;
  }
  if (payload.source === "replacement") {
    if (typeof payload.replacedRunId === "string") {
      return payload.replacedRunId === streamRunId
        ? { source: "replacement" }
        : null;
    }
    return payload.replacingRunId === streamRunId
      ? null
      : { source: "replacement" };
  }
  if (payload.source === "watchdog") {
    return { source: "watchdog" };
  }
  if (payload.source === "cancel-request") {
    return { source: "cancel-request" };
  }
  return { source: "legacy-control" };
}

export class StreamControl {
  /**
   * Subscribe to the next control signal for a threadId. Resolves when a
   * `stream-control` event for THIS thread arrives (from whatever
   * process/instance emitted it). The running stream races `signal` against its
   * own lifetime; `cancel()` tears the subscription down when the stream ends.
   */
  static subscribe(
    threadId: string,
    streamRunId: string,
    user: JwtPayloadType,
    logger: EndpointLogger,
  ): KeyedSignalSubscription<StreamControlSignal> {
    return KeyedRemoteSignal.subscribe({
      ref: {
        endpoint: streamDefinition.POST,
        eventName: STREAM_CONTROL_EVENT,
        key: threadId,
      },
      user,
      parse: (payload) => parseStreamControl(payload, threadId, streamRunId),
      logger,
    });
  }

  /**
   * Emit a `stream-control` event to a thread's channel. Set `targetInstanceId`
   * to reach a stream running on another instance. Fire-and-forget: a thread not
   * being streamed anywhere simply has no reactor.
   */
  static deliver(
    threadId: string,
    action: StreamControlAction,
    user: JwtPayloadType,
    logger: EndpointLogger,
    targetInstanceId?: string,
    delivery: StreamControlDelivery = { source: "cancel-request" },
  ): void {
    KeyedRemoteSignal.deliver({
      ref: {
        endpoint: streamDefinition.POST,
        eventName: STREAM_CONTROL_EVENT,
        key: threadId,
      },
      payload: { threadId, action, ...delivery },
      user,
      ...(targetInstanceId ? { targetInstanceId } : {}),
      logger,
    });
  }
}
