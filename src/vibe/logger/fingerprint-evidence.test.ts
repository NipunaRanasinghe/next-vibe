import { expect, it } from "bun:test";

import { fingerprintFromEvidence } from "./fingerprint-evidence";

it("groups speech provider incidents by provider and failure class while preserving severity", () => {
  const sample = { provider: "NanoGPT", providerFailureClass: "upstream-timeout" };
  const upstream = "[TTS] Gateway speech API error";
  const key = fingerprintFromEvidence("error", null, upstream, [sample]);
  expect(key).toBeDefined();
  expect(fingerprintFromEvidence("error", null, "[TTS] Gateway speech API network error", [
    { ...sample, model: "voice-b", attempts: 2, requestId: "fixture-request" },
  ])).toBe(key);
  expect(fingerprintFromEvidence("warn", null, upstream, [sample])).not.toBe(key);
  expect(fingerprintFromEvidence("error", null, upstream, [
    { ...sample, providerFailureClass: "daily-quota" },
  ])).not.toBe(key);
});

it("keeps provider account spend caps together without folding in other stream failures", () => {
  const sample = {
    apiProvider: "nano-gpt",
    providerModel: "model-a",
    providerErrorKey: "errors.providerBusy",
    providerError: 'HTTP 429: {"error":{"code":"api_key_usd_limit"}}',
  };
  const key = fingerprintFromEvidence(
    "error",
    "AI_NoOutputGeneratedError",
    "Stream error: no output",
    [sample],
  );
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence(
      "error",
      "AI_APICallError",
      "Stream error: upstream rejected",
      [
        {
          ...sample,
          providerModel: "model-b",
          providerErrorKey: "errors.providerCreditsUnavailable",
        },
      ],
    ),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", null, "Stream error", [
      { ...sample, providerError: "HTTP 429" },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("error", null, "Stream error", [
      { ...sample, databaseFailure: { code: "08006" } },
    ]),
  ).toBeUndefined();
});

it("keeps ModelsLab submit refusals and failed jobs as distinct groups", () => {
  const message = "[ModelsLab Image] Generation failed after retry";
  const submit = { stage: "submit", code: "provider_error" };
  const poll = {
    stage: "poll",
    status: "failed",
    message: "Request failed, try new API call",
  };
  const key = fingerprintFromEvidence("error", null, message, [
    { attempts: [{ ...submit, httpStatus: 400 }], requestId: "one" },
  ]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      { attempts: [{ ...submit, httpStatus: 422 }], requestId: "two" },
    ]),
  ).toBe(key);
  const pollKey = fingerprintFromEvidence("error", null, message, [
    { attempts: [poll] },
  ]);
  expect(pollKey).toBeDefined();
  expect(pollKey).not.toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      {
        attempts: [{ ...poll, message: "unknown native error" }],
      },
    ]),
  ).toBeUndefined();
});

it("groups transcription API key cap errors across legacy and typed samples", () => {
  const key = fingerprintFromEvidence(
    "error",
    null,
    "[STT] Transcription API error",
    [
      {
        target: "nanoGPT",
        status: 429,
        upstreamErrorCode: "api_key_usd_limit",
        fileSize: 64,
      },
    ],
  );
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, "[STT] Transcription API error", [
      {
        target: "nanoGPT",
        status: 429,
        error: '{"error":{"code":"api_key_usd_limit"}}',
      },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", null, "[STT] Transcription API error", [
      {
        target: "nanoGPT",
        status: 429,
        upstreamErrorCode: "rate_limit_exceeded",
      },
    ]),
  ).toBeUndefined();
});

it("groups content-filter outcomes across provider requests", () => {
  const message = "[AI Stream] Provider content filter triggered";
  const sample = {
    apiProvider: "openrouter",
    providerModel: "provider/model",
    providerNativeFinishReason: "content_filter",
    emptyStream: true,
    terminalFilterEvidence: { upstreamProvider: "provider", inputTokens: 10 },
  };
  const key = fingerprintFromEvidence("warn", null, message, [sample]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        ...sample,
        providerRequestIds: "different-request",
        terminalFilterEvidence: {
          ...sample.terminalFilterEvidence,
          inputTokens: 200,
        },
      },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...sample, emptyStream: false },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...sample, terminalFilterEvidence: { upstreamProvider: "other" } },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...sample, providerError: "Unclassified provider error" },
    ]),
  ).toBeUndefined();
  // A route that names no serving host groups by the route (NanoGPT Claude).
  const unnamed = {
    ...sample,
    apiProvider: "nano-gpt",
    terminalFilterEvidence: { upstreamProvider: null, inputTokens: 13_994 },
  };
  const unnamedKey = fingerprintFromEvidence("warn", null, message, [unnamed]);
  expect(unnamedKey).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        ...unnamed,
        terminalFilterEvidence: { upstreamProvider: null, inputTokens: 7_190 },
      },
    ]),
  ).toBe(unnamedKey);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        apiProvider: unnamed.apiProvider,
        providerModel: unnamed.providerModel,
        providerNativeFinishReason: unnamed.providerNativeFinishReason,
        emptyStream: unnamed.emptyStream,
      },
    ]),
  ).toBeUndefined();
});

it("groups parent recovery by lookup, write phase and fallback outcome", () => {
  const message =
    "createTextMessage: parent not found, using last committed message";
  const sample = {
    parentLookup: "missing",
    threadMessageCount: 6,
    threadRootFolderId: "private",
    threadStreamingState: "streaming",
    resolvedParentId: "parent-1",
    lastCommittedRole: "tool",
    streamFailureEvidence: {
      threadRunActive: true,
      writePhase: "first-content",
      sequencePresent: true,
      priorLandedWrites: 4,
    },
  };
  const key = fingerprintFromEvidence("warn", null, message, [sample]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        ...sample,
        threadMessageCount: 50,
        resolvedParentId: "parent-2",
        streamFailureEvidence: {
          ...sample.streamFailureEvidence,
          priorLandedWrites: 32,
        },
      },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...sample, parentLookup: "belongs-to-other-thread" },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...sample, resolvedParentId: null },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        ...sample,
        streamFailureEvidence: {
          ...sample.streamFailureEvidence,
          priorLandedWrites: 0,
        },
      },
    ]),
  ).not.toBe(key);
});

it("uses the endpoint and native error for a disconnected proxy body read", () => {
  const message = "[Proxy] Failed to read request body";
  const sample = {
    method: "POST",
    path: "/api/en-US/threads/38516ae7-868b-49da-b2c8-f3692aa1c073/messages",
    error: "Could not read request body",
    clientDisconnected: true,
    contentLength: "3500",
  };
  const key = fingerprintFromEvidence("error", null, message, [sample]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      {
        ...sample,
        path: "/api/de-DE/threads/623c618c-d9c6-40ea-9710-d4abfc180baf/messages",
        contentLength: "15",
      },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...sample, path: "/api/en-US/threads" },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...sample, clientDisconnected: false },
    ]),
  ).toBeUndefined();
});

it("groups upstream stream failures by provider, model, host and cause", () => {
  const message = "[OpenRouter] Upstream reported busy mid-stream";
  const sample = {
    model: "qwen/qwen3.8-flash",
    host: "Alibaba",
    upstreamFailureKind: "upstream-timeout",
    providerRequestId: "gen-original",
    recovered: false,
    retryBlockedBy: "cannot-replace-forwarded-output",
  };
  const fingerprint = fingerprintFromEvidence("error", null, message, [sample]);

  expect(fingerprint).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      {
        ...sample,
        providerRequestId: "gen-another",
        recovered: true,
        retryBlockedBy: null,
      },
    ]),
  ).toBe(fingerprint);
  for (const change of [
    { model: "deepseek/deepseek-v4.1-flash-1017" },
    { host: "AnotherHost" },
    { upstreamFailureKind: "upstream-busy" },
  ]) {
    expect(
      fingerprintFromEvidence("error", null, message, [{ ...sample, ...change }]),
    ).not.toBe(fingerprint);
  }
  expect(
    fingerprintFromEvidence(
      "error",
      null,
      "[NanoGPT] Upstream reported busy mid-stream",
      [sample],
    ),
  ).not.toBe(fingerprint);
});

it("keeps historical OpenUncensored read stalls with the interrupted stream group", () => {
  const busy = "[OpenUncensored] Upstream reported busy mid-stream";
  const interrupted = "[OpenUncensored] Upstream reported an interrupted stream";
  const retryBlockedBy = "attempt-already-retried";
  const key = fingerprintFromEvidence("warn", null, interrupted, [
    { upstreamReason: "errors.upstreamConnectionClosed", retryBlockedBy },
  ]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, busy, [
      { upstreamMessage: "stream stalled (ReadTimeout)", retryBlockedBy },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, busy, [
      { upstreamMessage: "provider overloaded", retryBlockedBy },
    ]),
  ).toBeUndefined();
});

it("groups empty replies by the presented and upstream outcomes", () => {
  const message = "[AI Stream] Turn ended without answer text";
  const streamFailureEvidence = {
    presentedErrorKey: "errors.upstreamConnectionClosed",
    providerFailureKey: "errors.upstreamConnectionClosed",
    errorMessageId: "first-message",
  };
  const sample = { apiProvider: "openuncensored", finishReason: "error", streamFailureEvidence };
  const key = fingerprintFromEvidence("warn", null, message, [sample]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...sample, streamFailureEvidence: { ...streamFailureEvidence, errorMessageId: "another-message" } },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...sample, streamFailureEvidence: { ...streamFailureEvidence, presentedErrorKey: "errors.providerBusy" } },
    ]),
  ).not.toBe(key);
});

it("keeps cache repair and an already absent message separate", () => {
  const message = "[client] Delete message: not found, removing from local cache";
  const present = {
    cachedRow: "present",
    cachedRole: "user",
    cachedIsLeaf: false,
    messageSource: "server",
    errorKey: "errorTypes.not_found",
  };
  const key = fingerprintFromEvidence("warn", null, message, [present]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...present, messageId: "next-message", cachedAgeMs: 48003 },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...present, cachedRow: "absent", cachedRole: null, cachedIsLeaf: null },
    ]),
  ).not.toBe(key);
});

it("groups audio chunk failures by playback path, source and media outcome", () => {
  const message = "[client] TTS: Chunk 1 playback error";
  const sample = { failureKind: "decode", mediaErrorCode: 3, srcKind: "http" };
  const key = fingerprintFromEvidence("error", "Error", message, [sample]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", "e", "[client] TTS: Chunk 3 playback error", [
      { ...sample, chunkIndex: 2 },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", "Error", message, [{ ...sample, srcKind: "data" }]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("error", "Error", "[client] TTS: Failed to play chunk 1", [sample]),
  ).not.toBe(key);
});

it("keeps one non-JSON response group per HTTP and proxy outcome", () => {
  const message = "[client] callApi: non-JSON response";
  const sample = {
    endpoint: "vibe/agent/ai-stream/stream/POST",
    status: 200,
    contentType: "text/html; charset=utf-8",
    responseType: "basic",
    hasVibeCors: false,
    haUpstreamObserved: false,
    contentLength: "561",
  };
  const key = fingerprintFromEvidence("error", null, message, [sample]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      {
        ...sample,
        contentLength: "610",
        requestId: "another-attempt",
      },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      {
        ...sample,
        proxyTimingStage: "upstream-timeout",
        status: 504,
      },
    ]),
  ).not.toBe(key);
});

it("groups chat rollback reports by failed stage and keeps the response class", () => {
  const message = "[client] Stream failed - reverting optimistic new thread";
  const failure = {
    stage: "non-api-response",
    errorKey: "errorTypes.http_error",
  };
  const key = fingerprintFromEvidence("warn", null, message, [failure]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        ...failure,
        model: "another-model",
        attachmentCount: 2,
      },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        ...failure,
        stage: "server-rejection",
      },
    ]),
  ).not.toBe(key);
});

it("groups a stream rejection independently of the browser wrapper class", () => {
  const message = "[client] Stream request rejected by server";
  const failure = {
    errorKey: "errorTypes.external_service_error",
    operation: "send",
  };
  const key = fingerprintFromEvidence("error", "ApiError", message, [failure]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", "e", message, [
      {
        ...failure,
        threadId: "another-thread",
      },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", "ApiError", message, [
      {
        ...failure,
        errorKey: "errorTypes.forbidden",
      },
    ]),
  ).not.toBe(key);
});

it("keeps remote wait expirations with the tool across calls and instances", () => {
  const message =
    "[RouteExecute] Remote inline wait timed out — auto-upgrading to wakeUp";
  const key = fingerprintFromEvidence("warn", null, message, [
    {
      toolName: "system-prompt-debug",
      callId: "first",
      instanceId: "first-peer",
    },
  ]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        toolName: "system-prompt-debug",
        callId: "another",
        instanceId: "other-peer",
      },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        toolName: "cortex-exec",
      },
    ]),
  ).not.toBe(key);
});

it("groups actual cost fallback warnings by provider route and missing evidence", () => {
  const message =
    "[AI Stream] Upstream cost missing for step - billing fallback price";
  const missingUsage = {
    apiProvider: "uncensored-ai",
    providerModel: "fixture",
    upstreamCostEvidence: "usage-missing",
  };
  const key = fingerprintFromEvidence("warn", null, message, [missingUsage]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...missingUsage, outputTokens: 200 },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...missingUsage, apiProvider: "nano-gpt" },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...missingUsage, upstreamCostEvidence: "cost-null" },
    ]),
  ).not.toBe(key);
});

it("groups the NanoGPT key quota across models and keeps API and edge limits distinct", () => {
  const message = "[NanoGPT] API Error";
  const quota = {
    status: 429,
    upstreamResponseKind: "api",
    upstreamErrorCode: "api_key_usd_limit",
    model: "kimi",
  };
  const key = fingerprintFromEvidence("error", null, message, [quota]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...quota, model: "deepseek", rateLimitEvidence: { retryDelayMs: 68000 } },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...quota, upstreamErrorCode: "rate_limit_exceeded" },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { status: 429, upstreamResponseKind: "edge-html", model: "kimi" },
    ]),
  ).not.toBe(key);
});

it.each(["empty_response", "malformed_tool_call"])(
  "groups NanoGPT %s by route and keeps other 502s distinct",
  (code) => {
  const message = "[NanoGPT] API Error";
  const sample = {
    status: 502,
    upstreamErrorCode: code,
    model: "fixture",
  };
  const key = fingerprintFromEvidence("error", null, message, [sample]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...sample, recovered: true },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...sample, model: "other" },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { status: 502, model: sample.model },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      {
        ...sample,
        upstreamErrorCode:
          code === "empty_response" ? "malformed_tool_call" : "empty_response",
      },
    ]),
  ).not.toBe(key);
  },
);

it("keeps a leadless WebSocket retry in the first attempt group", () => {
  const message = "[WS] Rejected upgrade - no lead id (cookie or query)";
  const initial = {
    identityMode: "browser",
    originRelation: "public-app",
    leadCookieState: "absent",
    leadQueryState: "absent",
    sessionCookieState: "absent",
    hasQueryToken: false,
    clientRetry: false,
  };
  const key = fingerprintFromEvidence("warn", null, message, [initial]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...initial, clientRetry: true, clientAborted: true },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...initial, identityMode: "verified-crawler" },
    ]),
  ).not.toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...initial, leadCookieState: "malformed" },
    ]),
  ).not.toBe(key);
});

it("groups slow turn samples by the phase that consumed the time", () => {
  const message = "[AI Stream] Slow turn phase";
  const first = { slowPhase: "provider-stream", model: "kimi" };
  const key = fingerprintFromEvidence("warn", null, message, [first]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...first, model: "glm", slowTurnTiming: { slowPhaseMs: 13000 } },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...first, slowPhase: "tool-execution" },
    ]),
  ).not.toBe(key);
  // An upstream embedding wait never shares a row with our own prompt reads.
  const prompt = { slowPhase: "systemPrompt", model: "glm" };
  const embedWait = fingerprintFromEvidence("warn", null, message, [
    { ...prompt, slowCause: "message-embed-wait" },
  ]);
  expect(embedWait).toBeDefined();
  expect(fingerprintFromEvidence("warn", null, message, [prompt])).not.toBe(
    embedWait,
  );
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...prompt, model: "kimi", slowCause: "message-embed-wait" },
    ]),
  ).toBe(embedWait);
});

it("keeps high-volume tool fingerprints stable across samples", () => {
  const scraper = "Fetch URL error";
  const local = { failureStage: "html-conversion", failureKind: "worker-failed" };
  const first = fingerprintFromEvidence("error", null, scraper, [
    { ...local, targetHost: "first.test", requestedPathTag: "1" },
  ]);
  expect(first).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, scraper, [
      { ...local, targetHost: "second.test", requestedPathTag: "2" },
    ]),
  ).toBe(first);
  expect(
    fingerprintFromEvidence("error", null, scraper, [{ ...local, failureKind: "parser-failed" }]),
  ).not.toBe(first);

  const image = "[OpenRouter Image] API error";
  const outage = fingerprintFromEvidence("error", null, image, [
    { failureKind: "outage", status: 502, model: "first" },
  ]);
  expect(outage).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, image, [
      {
        failureKind: "outage",
        status: 502,
        providerErrorCode: 502,
        model: "second",
        providerJobId: "next",
      },
    ]),
  ).toBe(outage);
  expect(
    fingerprintFromEvidence("error", null, image, [{ failureKind: "outage", status: 429 }]),
  ).not.toBe(outage);
});

it("groups tool-call JSON parse failures by parser stage, not by offset or markup", () => {
  const message = "Failed to parse tool calls JSON";
  const failure = {
    parserError: "Expected ',' or ']' after array element in JSON at position 206",
    parserStage: "structural-repair",
    parserFailureKind: "unexpected-token",
    parserErrorOffset: 206,
    startsWithArray: true,
    endsWithArray: true,
    rawTail: "first markup",
  };
  const hash = fingerprintFromEvidence("error", null, message, [failure]);
  expect(hash).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      {
        ...failure,
        parserError: "Expected double-quoted property name in JSON at position 28",
        parserErrorOffset: 28,
        rawTail: "second markup",
      },
    ]),
  ).toBe(hash);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...failure, parserFailureKind: "unterminated-string" },
    ]),
  ).not.toBe(hash);
});

it("groups unparsed tool-call markup by shape, not by model or size", () => {
  const message = "[Venice.ai] Tool-call markup did not parse";
  const markup = {
    model: "venice-uncensored-1-2",
    parseStage: "incomplete-block",
    markupBodyKind: "array",
    finishReason: "stop",
    hasJsonNameField: true,
    hasJsonArgumentsField: true,
    containsNamedCall: false,
    hasCodeFence: false,
    markupChars: 231,
    visibleOutputChars: 13,
  };
  const hash = fingerprintFromEvidence("warn", null, message, [markup]);
  expect(hash).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...markup, model: "qwen-3-6-plus", markupChars: 257, visibleOutputChars: 0 },
    ]),
  ).toBe(hash);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...markup, parseStage: "closed-block-rejected" },
    ]),
  ).not.toBe(hash);
});

it("groups invalid model tool arguments by rejected field class, not by model", () => {
  const args = "[AI Stream] Invalid model tool arguments";
  const fingerprint = (fields: Record<string, string>): string | undefined =>
    fingerprintFromEvidence("warn", null, args, [fields]);
  const target = {
    toolName: "execute-tool",
    targetToolName: "cortex-read",
    issueKind: "target-input-rejected",
    validationCause: "unknown-field",
  };
  const unknown = fingerprint({ ...target, model: "glm-5.3", modelFamily: "glm" });
  expect(unknown).toBeDefined();
  expect(fingerprint({ ...target, model: "kimi-k3", modelFamily: "kimi" })).toBe(unknown);
  expect(fingerprint({ ...target, targetToolName: "cortex-list" })).not.toBe(unknown);
  expect(fingerprint({ ...target, validationCause: "missing:path" })).not.toBe(unknown);

  const envelope = {
    toolName: "execute-tool",
    issueKind: "wrapper-input-empty",
    modelFamily: "glm",
  };
  const empty = fingerprint({ ...envelope, targetToolName: "generate_image" });
  expect(empty).toBeDefined();
  expect(
    fingerprint({ ...envelope, targetToolName: "thread-messages", modelFamily: "qwen" }),
  ).toBe(empty);
  expect(
    fingerprint({ ...envelope, issueKind: "wrapper-input-not-object" }),
  ).not.toBe(empty);
});

it("groups loopback hub errors by signal and failure without splitting on connections", () => {
  const message = "[KeyedRemoteSignal] hub WS error";
  const legacy = {
    channel: "user/lead/ws-endpoint/tool-control/call-one",
    error: "WebSocket connection to '[hub URL]' failed: Failed to connect",
    everOpened: false,
    drainRequested: false,
  };
  const current = {
    ...legacy,
    channel: "user/another-lead/ws-endpoint/tool-control/call-two",
    signalEvent: "tool-control",
    hubFailurePhase: "handshake",
    hubFailureKind: "connect-failed",
    hubRequestId: "different-request",
    processUptimeMs: 20000,
  };
  const hash = fingerprintFromEvidence("warn", null, message, [legacy]);
  expect(hash).toBeDefined();
  expect(fingerprintFromEvidence("warn", null, message, [current])).toBe(hash);
  expect(fingerprintFromEvidence("warn", null, message, [
    { ...current, hubFailureKind: "http-401" },
  ])).not.toBe(hash);
  expect(fingerprintFromEvidence("warn", null, message, [
    { ...current, signalEvent: "stream-control" },
  ])).not.toBe(hash);
});

it("groups the same extension failure across extension IDs and keeps different causes apart", () => {
  const extensionMessage = "[client] Uncaught error [browser-extension: chrome-extension://";
  const fingerprint = (id: string, detail: string): string | undefined =>
    fingerprintFromEvidence(
      "error",
      null,
      `${extensionMessage}${id}]: ${detail}`,
      [{ errorSource: "browser-extension", extensionScheme: "chrome-extension" }],
    );
  const failure = "Cannot read properties of undefined (reading 'onMessage')";
  expect(fingerprint("first", failure)).toBeDefined();
  expect(fingerprint("first", failure)).toBe(fingerprint("second", failure));
  expect(fingerprint("first", failure)).not.toBe(
    fingerprint("first", "Extension context invalidated"),
  );
});

it("keeps proven X iOS CONFIG injection in its own error group", () => {
  const message = "[client] Uncaught error: Can't find variable: CONFIG";
  const base = {
    errorSource: "injected-global",
    injectedGlobal: "CONFIG",
    injectedBy: "WebKit user script",
  };
  const x = { ...base, injectedBy: "X iOS embedded browser user script" };
  const fingerprint = fingerprintFromEvidence("error", "ReferenceError", message, [x]);

  expect(fingerprint).toBeDefined();
  expect(
    fingerprintFromEvidence("error", "ReferenceError", message, [
      { ...x, documentNavigationPath: "/es-ES/story" },
    ]),
  ).toBe(fingerprint);
  const generic = fingerprintFromEvidence("error", "ReferenceError", message, [base]);
  expect(generic).not.toBe(fingerprint);
  expect(
    fingerprintFromEvidence("error", "ReferenceError", message, [
      { ...base, embeddedBrowser: "x-ios" },
    ]),
  ).toBe(generic);
});

it("groups Brave's confirmed reader variants apart from Firefox-compatible reports", () => {
  const reader = {
    errorSource: "injected-global",
    injectedGlobal: "__firefox__",
    injectedBy: "Brave for iOS reader script",
  };
  const fingerprint = fingerprintFromEvidence(
    "error",
    "TypeError",
    "[client] Uncaught error: undefined is not an object (evaluating 'window.__firefox__.reader')",
    [reader],
  );
  expect(fingerprint).toBeDefined();
  expect(
    fingerprintFromEvidence(
      "error",
      "ReferenceError",
      "[client] Uncaught error: Can't find variable: __firefox__",
      [reader],
    ),
  ).toBe(fingerprint);
  expect(
    fingerprintFromEvidence(
      "error",
      "ReferenceError",
      "[client] Uncaught error: Can't find variable: __firefox__",
      [{ ...reader, injectedBy: "Brave for iOS (Firefox-compatible reader global)" }],
    ),
  ).not.toBe(fingerprint);
});

it("keeps Chrome iOS translator stages attributable at the recorded severity", () => {
  const message = "[client] Uncaught error [third-party-script: Google Translate for Chrome iOS]: ra";
  const translation = { errorSource: "third-party-script", chromeIosTranslationFailure: "startup" };
  const key = fingerprintFromEvidence("error", "Error", message, [translation]);
  expect(key).toBeDefined();
  expect(fingerprintFromEvidence("error", "Error", message, [
    { ...translation, route: "/fr-FR/story" },
  ])).toBe(key);
  expect(fingerprintFromEvidence("error", "Error", message, [
    { ...translation, chromeIosTranslationFailure: "recursion" },
  ])).not.toBe(key);
  expect(fingerprintFromEvidence("warn", "Error", message, [translation])).not.toBe(key);
  expect(fingerprintFromEvidence("error", "Error", message, [
    { errorSource: "third-party-script" },
  ])).not.toBe(key);
});

it("groups the injected translator stylesheet independently of app styles", () => {
  const message = "[client] Resource failed to load: <link>";
  const evidence = {
    tag: "link",
    resourceOwner: "Google Translate",
    resourceFailureKind: "no-resource-timing",
    resourceOrigin: "cross-origin",
    foreignElement: true,
  };
  const key = fingerprintFromEvidence("warn", null, message, [evidence]);
  expect(key).toBeDefined();
  expect(fingerprintFromEvidence("warn", null, message, [
    { ...evidence, resource: "https://www.gstatic.com/fixture.css" },
  ])).toBe(key);
  expect(fingerprintFromEvidence("warn", null, message, [
    { ...evidence, resourceOwner: null },
  ])).not.toBe(key);
});

it("keeps a later event-loop stall from replacing an early sample", () => {
  const message = "[EventLoop] Elevated lag";
  const evidence = {
    schedulerEvidence: "no-dominant-scheduler-counter",
    profileEvidence: "streak-outside-stall",
  };
  const withoutUptime = fingerprintFromEvidence("warn", null, message, [
    evidence,
  ]);
  const fingerprintAt = (uptime: number): string | undefined =>
    fingerprintFromEvidence("warn", null, message, [{ ...evidence, uptime }]);

  expect(withoutUptime).toBeDefined();
  expect(fingerprintAt(21)).toBe(withoutUptime);
  expect(fingerprintAt(1288)).not.toBe(withoutUptime);
  expect(fingerprintAt(1288)).toBe(fingerprintAt(3362));
});

it("keeps token counts and request timing out of OpenUncensored attempt groups", () => {
  const message = "[OpenUncensored] Chat attempt billed from estimated usage or tariff";
  const evidence = {
    model: "glm-5.3-uncensored",
    hostPriceStatus: "router-name-unlisted",
    estimatedInput: false,
    estimatedOutput: false,
    endedBy: "body",
  };
  const fingerprint = fingerprintFromEvidence("warn", null, message, [evidence]);
  expect(fingerprint).toBeDefined();
  expect(fingerprintFromEvidence("warn", null, message, [{
    ...evidence,
    reportedOutputTokens: 756,
    upstreamCostUsd: 0.03914,
    toolOutput: true,
    startedAt: "2026-12-01T17:34:36Z",
  }])).toBe(fingerprint);
  expect(fingerprintFromEvidence("warn", null, message, [{
    ...evidence,
    hostPriceStatus: "found",
    estimatedOutput: true,
  }])).not.toBe(fingerprint);
});

it("groups OpenUncensored step estimates by model and the metering failure", () => {
  const message = "[AI Stream] OpenUncensored host tariff unavailable - billing listed route";
  const evidence = {
    model: "glm-5.3-uncensored",
    upstreamCostEvidence: "catalog-unavailable",
  };
  const fingerprint = fingerprintFromEvidence("warn", null, message, [evidence]);
  expect(fingerprint).toBeDefined();
  expect(fingerprintFromEvidence("warn", null, message, [{
    ...evidence,
    missingHost: "openuncensored",
    completedStep: true,
    reportedUsage: { finishReason: "tool-calls", inputTokens: 8377 },
  }])).toBe(fingerprint);
  expect(fingerprintFromEvidence("warn", null, message, [{
    ...evidence,
    upstreamCostEvidence: "router-name-unlisted",
  }])).not.toBe(fingerprint);
});

it("groups an IndexedDB failure across keys while keeping the failing stage", () => {
  const message = "[client] [storage] indexedDB.get failed";
  const evidence = {
    platform: "web",
    indexedDbStage: "open-request",
    errorName: "UnknownError",
    errorMessage: "Internal error.",
  };
  const fingerprint = fingerprintFromEvidence("warn", null, message, [evidence]);
  expect(fingerprint).toBeDefined();
  expect(fingerprintFromEvidence("warn", null, message, [{
    ...evidence,
    route: "/en/threads",
    key: "editable-draft",
    fallbackValueFound: true,
    indexedDbOpenRetried: true,
  }])).toBe(fingerprint);
  expect(fingerprintFromEvidence("warn", null, message, [{
    ...evidence,
    indexedDbStage: "read-request",
  }])).not.toBe(fingerprint);
});

it("groups refused WebSocket upgrades by shape, not by request, retry link or timing", () => {
  const message = "[WS] Authenticated upgrade failed";
  const first = {
    status: 426,
    requestId: "cbce5c02-e105-4646-906d-652eb5e5d8cc",
    clientRetry: false,
    authElapsedMs: 0,
    handshakeElapsedMs: 0,
    browserHandshake: true,
    requestedChannel: false,
    socketAuthSource: "guest",
  };
  const retry = {
    ...first,
    requestId: "822140ff-f60c-4c15-a5cd-aee3cbfe493c",
    firstDropRequestId: "cbce5c02-e105-4646-906d-652eb5e5d8cc",
    clientRetry: true,
    authElapsedMs: 38,
    handshakeElapsedMs: 39,
  };
  const hash = fingerprintFromEvidence("warn", null, message, [first]);
  expect(hash).toBeDefined();
  expect(fingerprintFromEvidence("warn", null, message, [retry])).toBe(hash);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...first, socketAuthSource: "browser-session" },
    ]),
  ).not.toBe(hash);
});

it("groups scraper recovery after a failed request-mode attempt", () => {
  const message = "Fetch URL recovered via scraper browser mode";
  const evidence = {
    provider: "scrappey",
    phases: [
      { mode: "request", ok: false, failureStage: "proxy-headers" },
      { mode: "browser", ok: true },
    ],
  };
  const fingerprint = fingerprintFromEvidence("warn", null, message, [evidence]);
  expect(fingerprint).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...evidence, elapsedMs: 28_000, requestedPathTag: "another-path" },
    ]),
  ).toBe(fingerprint);
});

it("groups the same tool permission decision across whitelist snapshots", () => {
  const message = "[RouteExecute] execute-tool denied by permission cascade";
  const evidence = {
    reason: "not_in_whitelist",
    targetAlias: "[unrecognized]",
    targetLookupFailed: true,
    callerPlatform: "ai",
    callerRoles: ["customer", "public"],
    rootFolderId: "private",
    isPublic: false,
    headless: false,
    hasFavorite: false,
    hasSkill: true,
    folderDeniesTarget: false,
  };
  const one = fingerprintFromEvidence("warn", null, message, [
    { ...evidence, toolName: "fabricated-one", whitelistSize: 20 },
  ]);
  expect(one).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      {
        ...evidence,
        toolName: "fabricated-two",
        whitelistSize: 164,
        callerRoles: ["public", "customer"],
      },
    ]),
  ).toBe(one);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...evidence, targetAlias: "cortex-read", targetLookupFailed: false },
    ]),
  ).not.toBe(one);
  expect(
    fingerprintFromEvidence("warn", null, message, [{ ...evidence, reason: "denied_by_folder" }]),
  ).not.toBe(one);
});

it("groups a denied microphone prompt across devices with the same permission evidence", () => {
  const message = "[client] STT: Microphone stream unavailable";
  const evidence = {
    errorName: "NotAllowedError",
    operation: "startRecording",
    permissionState: "prompt",
    promptDismissed: true,
    isSecureContext: true,
    isEmbeddedDocument: false,
    hasMediaDevices: true,
    platform: "web",
  };
  const one = fingerprintFromEvidence("warn", null, message, [
    { ...evidence, audioInputCount: 1, durationMs: 200 },
  ]);
  expect(one).toBeDefined();
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...evidence, audioInputCount: 2, durationMs: 500 },
    ]),
  ).toBe(one);
  expect(
    fingerprintFromEvidence("warn", null, message, [
      { ...evidence, permissionState: "denied", promptDismissed: false },
    ]),
  ).not.toBe(one);
});

it("groups guest lead deadlines by failing phase across operations and requests", () => {
  const message = "Anonymous lead lookup failed in middleware";
  const evidence = {
    driverFailure: "Guest lead database deadline exceeded",
    stage: "lookup",
    databaseDeadlinePhase: "checkout",
    status: 503,
    method: "GET",
    flight: false,
    fetchMode: "navigate",
  };
  const group = fingerprintFromEvidence("error", "GuestLeadDatabaseDeadlineError", message, [
    { ...evidence, path: "/en-US/path-one", leadCheckoutWaiting: 15 },
  ]);
  expect(group).toBeDefined();
  expect(fingerprintFromEvidence("error", "GuestLeadDatabaseDeadlineError", message, [
    { ...evidence, path: "/de-DE/path-two", leadCheckoutWaiting: 80 },
  ])).toBe(group);
  expect(fingerprintFromEvidence("error", "GuestLeadDatabaseDeadlineError", message, [
    { ...evidence, status: 200, method: "HEAD", flight: true, fetchMode: "cors" },
  ])).toBe(group);
  expect(fingerprintFromEvidence(
    "error",
    "GuestLeadDatabaseDeadlineError",
    "Anonymous lead creation failed in middleware",
    [{ ...evidence, stage: "provision" }],
  )).toBe(group);
  expect(fingerprintFromEvidence(
    "error",
    "GuestLeadDatabaseDeadlineError",
    "Guest attribution failed in middleware",
    [{ ...evidence, attributionPhase: "record-touch" }],
  )).not.toBe(group);
  expect(fingerprintFromEvidence("error", "GuestLeadDatabaseDeadlineError", message, [
    { ...evidence, databaseDeadlinePhase: "lookup" },
  ])).not.toBe(group);
  expect(fingerprintFromEvidence("error", "GuestLeadDatabaseDeadlineError", message, [
    { ...evidence, driverFailure: "Connection terminated" },
  ])).toBeUndefined();
});

it("groups proxy failures only when the upstream identified lead middleware", () => {
  const message = "[Proxy] Upstream returned an HTTP failure";
  const evidence = {
    upstreamFailureBoundary: "lead-middleware",
    leadFailurePhase: "provision",
    status: 503,
    method: "GET",
    requestKind: "document",
  };
  const group = fingerprintFromEvidence("error", null, message, [
    { ...evidence, path: "/en-US/path-one", targetPort: 3001 },
  ]);
  expect(group).toBeDefined();
  expect(fingerprintFromEvidence("error", null, message, [
    { ...evidence, path: "/de-DE/path-two", targetPort: 3002, method: "HEAD", requestKind: "flight" },
  ])).toBe(group);
  expect(fingerprintFromEvidence("error", null, message, [
    { ...evidence, leadFailurePhase: "lookup" },
  ])).not.toBe(group);
  expect(fingerprintFromEvidence("error", null, message, [
    { ...evidence, upstreamFailureBoundary: "correlated-upstream-response" },
  ])).toBeUndefined();
});

it("groups classified upstream failures across models, requests and stream phases", () => {
  const message = "[AI Stream] Provider emitted error part";
  const sample = {
    apiProvider: "openuncensored",
    errorPartPhase: "before-output",
    upstreamReason: "errors.upstreamConnectionClosed",
    model: "glm",
    providerRequestId: "first",
  };
  const key = fingerprintFromEvidence("error", null, message, [sample]);
  expect(key).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...sample, model: "qwen", providerRequestId: "next" },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...sample, errorPartPhase: "after-answer-text" },
    ]),
  ).toBe(key);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...sample, upstreamReason: null },
    ]),
  ).toBeUndefined();
  // Rows logged before the text was classified group by the derived cause
  // (prod 12-11: three grok-4.7 rows, three groups).
  expect(
    fingerprintFromEvidence("error", null, message, [
      {
        ...sample,
        upstreamReason: null,
        error: "Stream ended before a terminal response event",
      },
    ]),
  ).toBe(key);
});

it("groups renderer-unreachable proxy rows of one restart by message and transport error", () => {
  const unreachable = (path: string, elapsedMs: number): string | undefined =>
    fingerprintFromEvidence("error", null, "[Proxy] Server unreachable", [
      { locale: "en-GLOBAL" },
      {
        path,
        error:
          "ECONNRESET: The socket connection was closed unexpectedly. For more information, pass `verbose: true` in the second argument to fetch()",
        method: "GET",
        elapsedMs,
        errorCode: "UNKNOWN",
        requestId: crypto.randomUUID(),
      },
    ]);
  const first = unreachable("/en-US/story", 4019);
  expect(first).toBeDefined();
  expect(unreachable("/en-US/models/:id", 6825)).toBe(first);
  expect(
    fingerprintFromEvidence("error", null, "[Proxy] Server unreachable", [
      { path: "/en-US/story", error: "EPIPE: broken pipe", errorCode: "UNKNOWN" },
    ]),
  ).not.toBe(first);

  const retry = (path: string, uptime: number): string | undefined =>
    fingerprintFromEvidence("warn", null, "[Proxy] Server not ready, retrying", [
      {
        path,
        uptime,
        attempt: 1,
        delayMs: 500,
        elapsedMs: uptime,
        lastErrorCode: "ECONNREFUSED",
        nextEverResponded: true,
      },
    ]);
  expect(retry("/en-US/story", 1587)).toBe(retry("/en-GLOBAL/models/:id", 1588));
  expect(retry("/en-US/story", 1587)).not.toBe(first);
});

it("groups late guest geo lookups by driver failure and refresh phase", () => {
  const geo = (path: string, phase: string): string | undefined =>
    fingerprintFromEvidence(
      "warn",
      "Error",
      "Guest geo lookup did not finish before lead provisioning",
      [
        {
          path,
          method: "GET",
          budgetMs: 150,
          elapsedMs: 10457,
          driverFailure: "Guest lead database deadline exceeded",
          requestAborted: false,
          geoRefreshPhase: phase,
          remainingLeadBudgetMs: 1346,
        },
      ],
    );
  expect(geo("/en-US/story", "decode")).toBe(geo("/en-US/create/speech", "decode"));
  expect(geo("/en-US/story", "decode")).not.toBe(geo("/en-US/story", "table-query"));
});

it("groups chat error bubbles by the server's presented cause", () => {
  // Prod 12-10 (dTKLbB): "model overloaded" and other external failures with
  // the same error shape shared one bubble row.
  const message = "[client] Chat: Error message bubble shown to user";
  const shape = {
    component: "ErrorMessageBubble",
    errorType: "STREAM_ERROR",
    streamErrorKey: "errorTypes.external_service_error",
    presentedErrorCode: 500,
  };
  const overloaded = fingerprintFromEvidence("error", null, message, [
    { ...shape, streamErrorCause: "errors.modelOverloaded", threadId: "a" },
  ]);
  expect(overloaded).toBeDefined();
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...shape, streamErrorCause: "errors.modelOverloaded", threadId: "b" },
    ]),
  ).toBe(overloaded);
  expect(
    fingerprintFromEvidence("error", null, message, [
      { ...shape, streamErrorCause: "errors.upstreamConnectionClosed" },
    ]),
  ).not.toBe(overloaded);
});

it("groups unrecovered payment reversals by kind, recovery evidence and transaction match", () => {
  const message =
    "Payment reversal left credits unrecovered and needs manual review";
  const fp = (
    kind: string,
    recoveryEvidence: string,
    paymentTransactionMatched: boolean,
    sourceRef: string,
    unrecoveredCredits: number,
  ): string | undefined =>
    fingerprintFromEvidence("error", null, message, [
      {
        kind,
        sourceRef,
        userId: `user-${sourceRef}`,
        transactionId: `tx-${sourceRef}`,
        revokedCredits: 2050,
        unrecoveredCredits,
        refusalDetail: {
          ledgerReceiptId: `rcpt-${sourceRef}`,
          recoveredCredits: 2050 - unrecoveredCredits,
          grantedCredits: 2050,
          reversedFraction: 1,
          matchedPackCount: recoveryEvidence === "no-matching-live-pack" ? 0 : 1,
          packTakeCount: 1,
          recoveryRule: "original-payment-packs-only",
          recoveryEvidence,
          paymentTransactionMatched,
        },
      },
    ]);
  const a = fp("refund", "insufficient-pack-balance", true, "rf-a", 725.3);
  const b = fp("refund", "insufficient-pack-balance", true, "rf-b", 1672.52);
  expect(a).toBeDefined();
  expect(b).toBe(a);
  expect(fp("refund", "no-matching-live-pack", true, "rf-c", 800)).not.toBe(a);
  expect(fp("dispute", "insufficient-pack-balance", true, "dp-d", 400)).not.toBe(
    a,
  );
  expect(
    fp("refund", "insufficient-pack-balance", false, "rf-e", 800),
  ).not.toBe(a);
});

it("groups model output loops by provider, model and kind", () => {
  const message = "[AI Stream] Model output looped - repeated text cut";
  const fp = (
    apiProvider: string,
    providerModel: string,
    kind: string,
    messageId: string,
  ): string | undefined =>
    fingerprintFromEvidence("warn", null, message, [
      {
        messageId,
        kind,
        model: "glm-5.3-uncensored",
        apiProvider,
        providerModel,
        unitLength: 221,
        repeats: 5,
        keptChars: 14335,
        cutChars: 1033,
        providerRequestId: `req-${messageId}`,
      },
    ]);
  const a = fp("nano-gpt", "z-ai/glm-5.3-uncensored", "answer", "msg-1");
  expect(a).toBeDefined();
  expect(fp("nano-gpt", "z-ai/glm-5.3-uncensored", "answer", "msg-2")).toBe(a);
  expect(
    fp("nano-gpt", "z-ai/glm-5.3-uncensored", "reasoning", "msg-3"),
  ).not.toBe(a);
  expect(
    fp("openuncensored", "glm-5.3-uncensored", "answer", "msg-4"),
  ).not.toBe(a);
});

it("groups DescribeImage/Video/Audio remote media failures by disposition, reason/status and ownPathKind", () => {
  const message = "[DescribeImage] Remote media could not be loaded";
  const fp = (
    disposition: string,
    host: string,
    elapsedMs: number,
    policyReason?: string,
    status?: number,
    ownPathKind: string | null = null,
  ): string | undefined =>
    fingerprintFromEvidence("warn", null, message, [
      {
        ownPathKind,
        ownPathDepth: null,
        mediaDownload: {
          host,
          elapsedMs,
          disposition,
          ...(policyReason !== undefined ? { policyReason } : {}),
          ...(status !== undefined ? { status } : {}),
          redirectHops: 0,
        },
      },
    ]);
  const a = fp(
    "policy-refusal",
    "storage.example.com",
    7,
    "URL host does not resolve",
  );
  expect(a).toBeDefined();
  expect(
    fp("policy-refusal", "other.example.com", 42, "URL host does not resolve"),
  ).toBe(a);
  expect(
    fp("policy-refusal", "private.invalid", 5, "Private address"),
  ).not.toBe(a);
  expect(fp("http-failure", "cdn.invalid", 120, undefined, 502)).not.toBe(a);
});

it("groups OpenRouter video refusal cost verification failures across job ids", () => {
  const message = "[OpenRouter Video] Refusal cost could not be verified";
  const fp = (
    providerModel: string,
    providerJobId: string,
    reason: string,
    lastFailure: string | null,
  ): string | undefined =>
    fingerprintFromEvidence("error", null, message, [
      { providerModel, providerJobId, reason, lastFailure, attempts: 5 },
    ]);
  const a = fp(
    "x-ai/grok-imagine-video",
    "gen-vid-100-aaa",
    "stats-not-ready",
    "HTTP 404",
  );
  expect(a).toBeDefined();
  expect(
    fp(
      "x-ai/grok-imagine-video",
      "gen-vid-200-bbb",
      "stats-not-ready",
      "HTTP 404",
    ),
  ).toBe(a);
  expect(
    fp(
      "x-ai/grok-imagine-video",
      "gen-vid-300-ccc",
      "lookup-failed",
      "HTTP 502",
    ),
  ).not.toBe(a);
});

it("groups VideoGen missing start image warnings by model, provider and reason", () => {
  const message = "[VideoGen] Model requires a start image";
  const fp = (
    model: string,
    provider: string,
    frameRoles: string[] | undefined,
  ): string | undefined =>
    fingerprintFromEvidence("warn", null, message, [
      {
        model,
        provider,
        refusalDetail: {
          reason: "missing-start-image",
          stage: "before-provider-request",
          ...(frameRoles ? { frameRoles } : {}),
        },
      },
    ]);
  const a = fp("wan-2-6-i2v-flash", "modelslab", undefined);
  expect(a).toBeDefined();
  expect(fp("wan-2-6-i2v-flash", "modelslab", ["reference"])).toBe(a);
  expect(fp("other-i2v-model", "modelslab", undefined)).not.toBe(a);
});

it("groups UncensoredAI interrupted flat-estimate warnings across trace receipts", () => {
  const message =
    "[AI Stream] UncensoredAI interrupted stream did not report cost - billing flat estimate";
  const fp = (
    proxyRequestId: string,
    edgeRayId: string,
    emptyStep: boolean,
  ): string | undefined =>
    fingerprintFromEvidence("warn", null, message, [
      {
        apiProvider: "uncensored-ai",
        providerModel: "uncensored-lm",
        upstreamCostEvidence: "stream-error-output-estimated",
        emptyStep,
        proxyRequestId,
        edgeRayId,
      },
    ]);
  const a = fp("req-1", "ray-1-AMS", false);
  expect(a).toBeDefined();
  expect(fp("req-2", "ray-2-DUS", false)).toBe(a);
  expect(fp("req-3", "ray-3-DUS", true)).not.toBe(a);
});

it("groups context overflow prompt size breakdowns by route and output phase", () => {
  const message = "[AI Stream] Context overflow: prompt size breakdown";
  const fp = (
    apiProvider: string,
    providerModel: string,
    totalChars: number,
    forwardedOutput: boolean,
  ): string | undefined =>
    fingerprintFromEvidence("error", null, message, [
      {
        apiProvider,
        providerModel,
        totalChars,
        streamFailureEvidence: { forwardedOutput },
      },
    ]);
  const a = fp("uncensored-ai", "uncensored-lm", 71181, false);
  expect(a).toBeDefined();
  expect(fp("uncensored-ai", "uncensored-lm", 95000, false)).toBe(a);
  expect(fp("uncensored-ai", "uncensored-lm", 71181, true)).not.toBe(a);
  expect(fp("nano-gpt", "z-ai/glm-5.3-uncensored", 71181, false)).not.toBe(a);
});
