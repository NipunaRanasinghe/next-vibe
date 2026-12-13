/**
 * OpenRouter generation attempts, observed at the fetch layer.
 *
 * OpenRouter bills every generation it starts. The SDK only sees the
 * generation id of the request it consumes, and only once a step finishes:
 * a stream cut before its usage chunk, a guard resend (garbled output,
 * malformed tool call), a content_filter finish or a failed turn left
 * OpenRouter charges with no id on our side (trace 2026-12-06: ~5% of the
 * weekly OpenRouter bill).
 *
 * Every chat-completion HTTP attempt is recorded the moment its response
 * headers arrive (`x-generation-id`, before the first chunk), and completed
 * when the body ends, is cancelled or fails: id, status, streamed
 * `usage.cost`, last finish reason. The recorder persists each attempt
 * (provider_generation_attempts); attempts without a streamed cost get a
 * deferred generation-stats lookup there. Users are billed as before.
 *
 * Media and embedding calls (POST /api/v1/images, /videos, /embeddings) go
 * through the same scope: the id comes from the `x-generation-id` header or
 * the JSON body (`generation_id`, `id`), the cost from the body's
 * `usage.cost`. A video job is submitted, then polled: its attempt stays open
 * until a poll (GET /api/v1/videos/<job>) reports a terminal status with the
 * id and cost. A job whose poll never ends keeps no cost here and gets the
 * deferred lookup like a cut-off chat stream.
 *
 * The turn also reads from here:
 * - `latestGenerationIdSince`: the in-flight request's id for a cut-off
 *   step's cost lookup, even when no chunk arrived yet.
 * - `takeResponseGenerationId`: the attempt whose response the SDK used.
 *   Stream guards keep the first attempt's headers on a resend, so the
 *   original response links the step to its tracked request.
 */

import "server-only";

import type { JSONValue } from "ai";

import { isJsonRecord, parseJsonValue } from "./routing";

/** OpenRouter generation ids ("gen-<digits>-<alnum>"). Bounded for logs/URLs. */
const GENERATION_ID = /^gen-[a-z0-9_-]{1,120}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOUNDED_NAME = /^[a-z0-9_./:@ -]{1,160}$/i;

/** Attempts kept in memory for the turn's lookups (older ones are persisted). */
const MAX_TRACKED_ATTEMPTS = 64;
const TRACKED_ATTEMPT_HEADER = "x-unbottled-openrouter-attempt-id";

export function readGenerationId(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  return trimmed && GENERATION_ID.test(trimmed) ? trimmed : null;
}

function boundedName(value: JSONValue | undefined): string | null {
  return typeof value === "string" && BOUNDED_NAME.test(value) ? value : null;
}

/** One HTTP attempt as persisted by the recorder. */
export interface GenerationAttemptRecord {
  id: string;
  generationId: string | null;
  modelId: string | null;
  providerModel: string | null;
  upstreamProvider: string | null;
  threadId: string | null;
  messageId: string | null;
  attempt: number;
  httpStatus: number | null;
  endedBy: "body" | "cancelled" | "body-error" | "http-error" | null;
  finishReason: string | null;
  reportedCostUsd: number | null;
  startedAt: Date;
  endedAt: Date | null;
}

/** Persists attempts. Never rejects (failures are the recorder's to log). */
export interface GenerationAttemptRecorder {
  /** Response headers arrived (the attempt is billed from here on). */
  started(record: Readonly<GenerationAttemptRecord>): Promise<void>;
  /** The body ended, was cancelled or failed. */
  ended(record: Readonly<GenerationAttemptRecord>): Promise<void>;
}

export interface GenerationAttemptContext {
  threadId: string | undefined;
  messageId: string | undefined;
}

interface TrackedResponseMetadata {
  id?: string;
  headers?: Readonly<Record<string, string>>;
}

interface TrackedAttempt extends GenerationAttemptRecord {
  chatRequest: ChatRequest | null;
  isEventStream: boolean;
  startedAtMs: number;
  taken: boolean;
  persisted: Promise<void>;
}

interface ChatRequest {
  latestAttempt: number;
}

function isSuperseded(attempt: TrackedAttempt): boolean {
  return (
    attempt.chatRequest !== null &&
    attempt.attempt < attempt.chatRequest.latestAttempt
  );
}

function requestModel(body: RequestInit["body"]): string | null {
  if (typeof body !== "string") {
    return null;
  }
  const parsed = parseJsonValue(body);
  return isJsonRecord(parsed) ? boundedName(parsed["model"]) : null;
}

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string"
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
}

/** OpenRouter endpoints billed per call that answer with one JSON body. */
const MEDIA_PATH = /^\/api\/v1\/(?:images|videos|embeddings)\/?$/;
/** Video job status poll (not its `/content` download). */
const VIDEO_POLL_PATH = /^\/api\/v1\/videos\/([^/]{1,200})$/;
/** Video job states after which OpenRouter reports no further change. */
const VIDEO_TERMINAL = new Set(["completed", "failed", "cancelled", "expired"]);

type TrackedRequest =
  | { kind: "chat" }
  | { kind: "media" }
  | { kind: "video-poll"; jobId: string };

function classifyRequest(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): TrackedRequest | null {
  const method = init?.method?.toUpperCase() ?? "GET";
  const url = requestUrl(input);
  if (method === "POST" && url.includes("/chat/completions")) {
    return { kind: "chat" };
  }
  const parsed = URL.parse(url);
  if (!parsed || parsed.hostname !== "openrouter.ai") {
    return null;
  }
  if (method === "POST" && MEDIA_PATH.test(parsed.pathname)) {
    return { kind: "media" };
  }
  const poll = method === "GET" ? VIDEO_POLL_PATH.exec(parsed.pathname) : null;
  return poll?.[1] ? { kind: "video-poll", jobId: poll[1] } : null;
}

export class OpenRouterGenerationAttempts {
  private readonly attempts: TrackedAttempt[] = [];
  /** Submitted video jobs whose attempt waits for a terminal poll. */
  private readonly videoJobs = new Map<string, TrackedAttempt>();
  /** Background reads of media and embedding JSON responses. */
  private readonly reads = new Set<Promise<void>>();

  constructor(
    private readonly options: {
      recorder: GenerationAttemptRecorder;
      modelId: string | null;
      context?: () => GenerationAttemptContext;
      now?: () => number;
      newId?: () => string;
    },
  ) {}

  /**
   * Fetch for ONE SDK request: attempts through it are numbered 1, 2, ...
   * (2+ = a resend by the garbled guard or the tool-call buffer). For a
   * media or embedding operation the number counts its billed HTTP calls
   * (a retry without aspect ratio, embedding chunks).
   */
  scope(fetchImpl: typeof globalThis.fetch): typeof globalThis.fetch {
    let attemptNumber = 0;
    const chatRequest: ChatRequest = { latestAttempt: 0 };
    return Object.assign(
      (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const request = classifyRequest(input, init);
        if (request === null) {
          return fetchImpl(input, init);
        }
        if (request.kind === "video-poll") {
          return this.observeVideoPoll(fetchImpl, input, init, request.jobId);
        }
        attemptNumber += 1;
        if (request.kind === "chat") {
          // A replacement may be interrupted before its headers or first chunk.
          chatRequest.latestAttempt = attemptNumber;
          return this.observe(
            fetchImpl,
            input,
            init,
            attemptNumber,
            chatRequest,
          );
        }
        return this.observeMedia(fetchImpl, input, init, attemptNumber);
      },
      { preconnect: fetchImpl.preconnect },
    );
  }

  /**
   * Resolve the step to its SDK request and retire every attempt in it.
   * Stream retries keep the original headers and switch to the new body.
   * A JSON response carries the headers of the attempt actually returned.
   */
  takeResponseGenerationId(
    response: TrackedResponseMetadata | undefined,
  ): string | null | undefined {
    const attemptId = response?.headers?.[TRACKED_ATTEMPT_HEADER];
    const bodyId = readGenerationId(response?.id);
    const headerId = readGenerationId(response?.headers?.["x-generation-id"]);
    const anchor =
      this.attempts.findLast(
        (attempt) => attempt.chatRequest !== null && attempt.id === attemptId,
      ) ??
      this.attempts.findLast(
        (attempt) =>
          attempt.chatRequest !== null &&
          bodyId !== null &&
          attempt.generationId === bodyId,
      ) ??
      this.attempts.findLast(
        (attempt) =>
          attempt.chatRequest !== null &&
          headerId !== null &&
          attempt.generationId === headerId,
      );
    if (!anchor) {
      return undefined;
    }
    let delivered = anchor;
    for (const attempt of this.attempts) {
      if (attempt.chatRequest === anchor.chatRequest) {
        attempt.taken = true;
        if (
          anchor.isEventStream &&
          attempt.isEventStream &&
          attempt.attempt > delivered.attempt
        ) {
          delivered = attempt;
        }
      }
    }
    // A replacement without an ID must not inherit the original header ID.
    return delivered.generationId ?? (delivered !== anchor ? null : undefined);
  }

  /**
   * Generation ID of the in-flight chat request, if available.
   * Use the cached SDK ID only when no chat attempt was tracked for the step.
   */
  latestGenerationIdSince(
    sinceMs: number | undefined,
    untrackedId: string | null = null,
  ): string | null {
    let hasTrackedAttempt = false;
    for (let i = this.attempts.length - 1; i >= 0; i--) {
      const attempt = this.attempts[i];
      if (
        !attempt ||
        attempt.chatRequest === null ||
        (sinceMs !== undefined && attempt.startedAtMs < sinceMs)
      ) {
        continue;
      }
      hasTrackedAttempt = true;
      if (isSuperseded(attempt)) {
        continue;
      }
      if (attempt.taken) {
        return null;
      }
      if (attempt.generationId) {
        return attempt.generationId;
      }
    }
    return hasTrackedAttempt ? null : untrackedId;
  }

  /** Every body read and write started so far has settled (tests, shutdown). */
  async flush(): Promise<void> {
    await Promise.all(this.reads);
    await Promise.all(this.attempts.map((attempt) => attempt.persisted));
  }

  /** Reads a JSON body copy in the background; flush() waits for it. */
  private readInBackground(read: () => Promise<void>): void {
    const pending = read().finally(() => {
      this.reads.delete(pending);
    });
    this.reads.add(pending);
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private async observe(
    fetchImpl: typeof globalThis.fetch,
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    attemptNumber: number,
    chatRequest: ChatRequest,
  ): Promise<Response> {
    const startedAtMs = this.now();
    const response = await fetchImpl(input, init);
    const attempt = this.track(
      response,
      init,
      attemptNumber,
      startedAtMs,
      chatRequest,
    );

    if (!response.ok || !response.body) {
      this.finish(attempt, response.ok ? "body" : "http-error");
      return response;
    }
    attempt.isEventStream =
      response.headers.get("content-type")?.includes("text/event-stream") ??
      false;
    const headers = new Headers(response.headers);
    headers.set(TRACKED_ATTEMPT_HEADER, attempt.id);
    return new Response(
      this.observeChatBody(attempt, response.body, init?.signal),
      {
        status: response.status,
        statusText: response.statusText,
        headers,
      },
    );
  }

  /**
   * Image, video submit or embedding call: one JSON body with the id and
   * `usage.cost`. A submitted video job stays open until its terminal poll.
   */
  private async observeMedia(
    fetchImpl: typeof globalThis.fetch,
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    attemptNumber: number,
  ): Promise<Response> {
    const startedAtMs = this.now();
    const response = await fetchImpl(input, init);
    const attempt = this.track(response, init, attemptNumber, startedAtMs);
    if (!response.ok || !response.body) {
      this.finish(attempt, response.ok ? "body" : "http-error");
      return response;
    }
    const copy = response.clone();
    this.readInBackground(async (): Promise<void> => {
      try {
        const payload = parseJsonValue(await copy.text());
        this.readPayload(attempt, payload);
        const jobId =
          isJsonRecord(payload) && typeof payload["id"] === "string"
            ? payload["id"]
            : null;
        const status =
          isJsonRecord(payload) && typeof payload["status"] === "string"
            ? payload["status"]
            : null;
        if (
          jobId !== null &&
          status !== null &&
          !VIDEO_TERMINAL.has(status) &&
          attempt.reportedCostUsd === null
        ) {
          // Video job accepted: id and cost arrive with its terminal poll.
          this.videoJobs.set(jobId, attempt);
          return;
        }
        this.finish(attempt, "body");
      } catch {
        this.finish(attempt, "body-error");
      }
    });
    return response;
  }

  /** A video job poll: completes the job's attempt on a terminal status. */
  private async observeVideoPoll(
    fetchImpl: typeof globalThis.fetch,
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    jobId: string,
  ): Promise<Response> {
    const response = await fetchImpl(input, init);
    const attempt = this.videoJobs.get(decodeURIComponent(jobId));
    if (!attempt || !response.ok || !response.body) {
      return response;
    }
    const copy = response.clone();
    this.readInBackground(async (): Promise<void> => {
      try {
        const payload = parseJsonValue(await copy.text());
        if (
          !isJsonRecord(payload) ||
          typeof payload["status"] !== "string" ||
          !VIDEO_TERMINAL.has(payload["status"])
        ) {
          return;
        }
        this.readPayload(attempt, payload);
        this.videoJobs.delete(decodeURIComponent(jobId));
        this.finish(attempt, "body");
      } catch {
        // A poll body that cannot be read changes nothing; the next one may.
      }
    });
    return response;
  }

  /** Registers an attempt the moment its response headers arrived. */
  private track(
    response: Response,
    init: RequestInit | undefined,
    attemptNumber: number,
    startedAtMs: number,
    chatRequest: ChatRequest | null = null,
  ): TrackedAttempt {
    const context = this.options.context?.();
    const attempt: TrackedAttempt = {
      id: this.options.newId?.() ?? crypto.randomUUID(),
      generationId: readGenerationId(response.headers.get("x-generation-id")),
      modelId: this.options.modelId,
      providerModel: requestModel(init?.body),
      upstreamProvider: boundedName(
        response.headers.get("x-provider-name") ?? undefined,
      ),
      threadId:
        context?.threadId && UUID.test(context.threadId)
          ? context.threadId
          : null,
      messageId:
        context?.messageId && UUID.test(context.messageId)
          ? context.messageId
          : null,
      attempt: attemptNumber,
      httpStatus: response.status,
      endedBy: null,
      finishReason: null,
      reportedCostUsd: null,
      startedAt: new Date(startedAtMs),
      endedAt: null,
      chatRequest,
      isEventStream: false,
      startedAtMs,
      taken: false,
      persisted: Promise.resolve(),
    };
    this.attempts.push(attempt);
    if (this.attempts.length > MAX_TRACKED_ATTEMPTS) {
      this.attempts.splice(0, this.attempts.length - MAX_TRACKED_ATTEMPTS);
    }
    attempt.persisted = this.options.recorder.started(snapshot(attempt));
    return attempt;
  }

  private observeChatBody(
    attempt: TrackedAttempt,
    source: ReadableStream<Uint8Array>,
    signal: AbortSignal | null | undefined,
  ): ReadableStream<Uint8Array> {
    const reader = source.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const readLines = (chunk: string): void => {
      const text = buffer + chunk;
      let start = 0;
      let newline = text.indexOf("\n");
      while (newline >= 0) {
        const line = text.slice(start, newline).trimEnd();
        start = newline + 1;
        if (line.startsWith("data:")) {
          const data = line.slice(5).trim();
          if (data.length > 0 && data !== "[DONE]") {
            this.readPayload(attempt, parseJsonValue(data));
          }
        }
        newline = text.indexOf("\n", start);
      }
      buffer = text.slice(start);
    };
    let cancelled = false;
    return new ReadableStream<Uint8Array>({
      pull: async (controller): Promise<void> => {
        try {
          const { done, value } = await reader.read();
          if (cancelled) {
            return;
          }
          if (done) {
            const last = decoder.decode();
            if (attempt.isEventStream) {
              readLines(`${last}\n`);
            } else {
              this.readPayload(attempt, parseJsonValue(buffer + last));
            }
            this.finish(attempt, "body");
            controller.close();
            return;
          }
          const decoded = decoder.decode(value, { stream: true });
          if (attempt.isEventStream) {
            readLines(decoded);
          } else {
            buffer += decoded;
          }
          controller.enqueue(value);
        } catch (error) {
          if (!cancelled) {
            // An aborted request signal (stop, guard resend) is a cancel.
            this.finish(attempt, signal?.aborted ? "cancelled" : "body-error");
            controller.error(error);
          }
        }
      },
      cancel: async (reason): Promise<void> => {
        cancelled = true;
        this.finish(attempt, "cancelled");
        await reader.cancel(reason);
      },
    });
  }

  private readPayload(
    attempt: TrackedAttempt,
    payload: JSONValue | undefined,
  ): void {
    if (!isJsonRecord(payload)) {
      return;
    }
    if (typeof payload["generation_id"] === "string") {
      attempt.generationId ??= readGenerationId(payload["generation_id"]);
    }
    if (typeof payload["id"] === "string") {
      attempt.generationId ??= readGenerationId(payload["id"]);
    }
    attempt.upstreamProvider =
      boundedName(payload["provider"]) ?? attempt.upstreamProvider;
    const usage = payload["usage"];
    if (isJsonRecord(usage)) {
      const cost = usage["cost"];
      if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) {
        attempt.reportedCostUsd = cost;
      }
    }
    const choices = payload["choices"];
    for (const choice of Array.isArray(choices) ? choices : []) {
      if (isJsonRecord(choice)) {
        attempt.finishReason =
          boundedName(choice["finish_reason"]) ?? attempt.finishReason;
      }
    }
  }

  private finish(
    attempt: TrackedAttempt,
    endedBy: NonNullable<GenerationAttemptRecord["endedBy"]>,
  ): void {
    if (attempt.endedBy !== null) {
      return;
    }
    attempt.endedBy = endedBy;
    attempt.endedAt = new Date(this.now());
    const ended = snapshot(attempt);
    // The end write follows the start write, so it can never be overwritten.
    attempt.persisted = attempt.persisted.then(() =>
      this.options.recorder.ended(ended),
    );
  }
}

function snapshot(attempt: TrackedAttempt): GenerationAttemptRecord {
  return {
    id: attempt.id,
    generationId: attempt.generationId,
    modelId: attempt.modelId,
    providerModel: attempt.providerModel,
    upstreamProvider: attempt.upstreamProvider,
    threadId: attempt.threadId,
    messageId: attempt.messageId,
    attempt: attempt.attempt,
    httpStatus: attempt.httpStatus,
    endedBy: attempt.endedBy,
    finishReason: attempt.finishReason,
    reportedCostUsd: attempt.reportedCostUsd,
    startedAt: attempt.startedAt,
    endedAt: attempt.endedAt,
  };
}
