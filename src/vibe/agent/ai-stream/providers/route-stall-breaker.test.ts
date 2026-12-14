/**
 * GLM 5.3 Uncensored moves among its configured routes when the route's
 * upstream stalls. The trigger is the
 * evidenced stall the tool-call buffer sees on the wire (prod 2026-12-03..05:
 * OpenUncensored "terminated" bodies after 90-151 s of silence and
 * "stream stalled" error parts), never a timer of ours. Busy answers and our
 * own aborts never open a hold.
 */

import { afterEach, describe, expect, it, mock } from "bun:test";
import type { JSONValue } from "ai";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";

import type { AgentEnvAvailability } from "../../env-availability";
import { ApiProvider } from "../../models/models";
import { ChatModelId, getChatModelForUser } from "../models";
import { AbortReason, StreamAbortError } from "../repository/core/constants";
import {
  activeProviderAccountHold,
  clearRouteStalls,
  isRouteStalled,
  PROVIDER_BALANCE_REPROBE_MS,
  PROVIDER_HOLD_EPISODE_MS,
  recordProviderAccountHold,
  recordRouteStall,
  ROUTE_STALL_HOLD_MS,
  type RouteStallEvidence,
} from "./route-stall-breaker";
import { withBufferedToolCalls } from "./shared/tool-call-delta-buffer";

const logger = createEndpointLogger(false, defaultLocale);
const encoder = new TextEncoder();

const publicUser: JwtPayloadType = {
  isPublic: true,
  leadId: "00000000-0000-4000-8000-000000000001",
  roles: [UserPermissionRole.PUBLIC],
};

const availability: AgentEnvAvailability = {
  openRouter: true,
  claudeCode: false,
  voice: false,
  braveSearch: false,
  mojeekSearch: false,
  yepSearch: false,
  kagiSearch: false,
  anySearch: false,
  uncensoredAI: false,
  freedomGPT: false,
  gabAI: false,
  veniceAI: true,
  nanoGPT: true,
  openUncensored: true,
  scrappey: false,
  openAiImages: false,
  openAiStt: false,
  replicate: false,
  falAi: false,
  modelsLab: false,
  edenAiStt: false,
  deepgram: false,
  openAiTts: false,
  edenAiTts: false,
  elevenlabs: false,
  unbottledSystem: false,
  unbottledForce: false,
};

function sse(events: readonly string[]): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller): void {
        for (const event of events) {
          controller.enqueue(encoder.encode(event));
        }
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

/** A body whose upstream sends some output, then terminates the socket. */
function terminatedSse(events: readonly string[]): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller): void {
        for (const event of events) {
          controller.enqueue(encoder.encode(event));
        }
        controller.error(new TypeError("terminated"));
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

function data(payload: Record<string, JSONValue>): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

const partial = data({
  id: "gen-1",
  choices: [{ index: 0, delta: { content: "Partial." }, finish_reason: null }],
});
const stalled = data({ error: { message: "stream stalled (ReadTimeout)" } });
const busy = data({ error: { message: "Provider overloaded, please retry" } });
const timedOut = data({ error: { message: "Request timed out" } });
const openUncensoredGlm = {
  apiProvider: ApiProvider.OPENUNCENSORED,
  providerModel: "glm-5.3-uncensored",
};

function glmRoute(): { apiProvider: ApiProvider; providerModel: string } {
  const route = getChatModelForUser(
    ChatModelId.GLM_5_3_UNCENSORED,
    publicUser,
    availability,
    (option) => isRouteStalled(option),
  );
  return { apiProvider: route.apiProvider, providerModel: route.providerModel };
}

/** Pipe one OpenUncensored attempt through the buffer like the provider does. */
async function streamOpenUncensored(
  upstream: Response,
): Promise<RouteStallEvidence[]> {
  const seen: RouteStallEvidence[] = [];
  await withBufferedToolCalls(upstream, {
    provider: "OpenUncensored",
    requiresTerminalEvent: true,
    logger,
    onUpstreamStall: (evidence) => {
      seen.push(evidence);
      recordRouteStall(
        ApiProvider.OPENUNCENSORED,
        "glm-5.3-uncensored",
        evidence,
      );
    },
  })
    .text()
    .catch(() => "");
  return seen;
}

afterEach(() => {
  clearRouteStalls();
});

describe("GLM 5.3 Uncensored route failover on an evidenced stall", () => {
  it("skips NanoGPT GLM after its tool assembly fails before output", () => {
    expect(glmRoute()).toEqual({
      apiProvider: ApiProvider.NANO_GPT,
      providerModel: "z-ai/glm-5.3-uncensored",
    });
    recordRouteStall(ApiProvider.NANO_GPT, "z-ai/glm-5.3-uncensored", {
      kind: "malformed-before-output",
    });
    expect(glmRoute()).toEqual(openUncensoredGlm);
  });

  it("fails over to NanoGPT after OpenUncensored reports a stalled stream", async () => {
    const seen = await streamOpenUncensored(sse([partial, stalled]));
    expect(seen.map((evidence) => evidence.kind)).toEqual(["interrupted"]);
    expect(glmRoute()).toEqual({
      apiProvider: ApiProvider.NANO_GPT,
      providerModel: "z-ai/glm-5.3-uncensored",
    });
  });

  it("fails over when the OpenUncensored body is terminated upstream", async () => {
    const seen = await streamOpenUncensored(terminatedSse([partial]));
    expect(seen.map((evidence) => evidence.kind)).toEqual(["body-terminated"]);
    expect(glmRoute().apiProvider).toBe(ApiProvider.NANO_GPT);
  });

  it("fails over when the stream ends before its terminal event", async () => {
    const seen = await streamOpenUncensored(sse([partial]));
    expect(seen.map((evidence) => evidence.kind)).toEqual([
      "eof-before-finish",
    ]);
    expect(glmRoute().apiProvider).toBe(ApiProvider.NANO_GPT);
  });

  it("fails over after an in-band upstream timeout part mid-stream", async () => {
    const seen = await streamOpenUncensored(sse([partial, timedOut]));
    expect(seen.map((evidence) => evidence.kind)).toEqual(["upstream-timeout"]);
    expect(glmRoute().apiProvider).toBe(ApiProvider.NANO_GPT);
  });

  it("then fails over to the next full-length route when NanoGPT stalls too", () => {
    recordRouteStall(ApiProvider.OPENUNCENSORED, "glm-5.3-uncensored", {
      kind: "interrupted",
    });
    recordRouteStall(ApiProvider.NANO_GPT, "z-ai/glm-5.3-uncensored", {
      kind: "body-terminated",
    });
    expect(glmRoute()).toEqual({
      apiProvider: ApiProvider.NANO_GPT,
      providerModel: "abliteration-ai/abliterated-model-large-v2",
    });
  });

  it("keeps the first route when every route stalled", () => {
    const routes = [
      [ApiProvider.OPENUNCENSORED, "glm-5.3-uncensored"],
      [ApiProvider.NANO_GPT, "z-ai/glm-5.3-uncensored"],
      [ApiProvider.NANO_GPT, "abliteration-ai/abliterated-model-large-v2"],
      [ApiProvider.VENICE_AI, "abliteration-abliterated-model-large-v2"],
    ] as const;
    for (const [apiProvider, providerModel] of routes) {
      recordRouteStall(apiProvider, providerModel, { kind: "interrupted" });
    }
    expect(glmRoute().apiProvider).toBe(ApiProvider.NANO_GPT);
  });

  it("re-admits NanoGPT once the hold after its last stall passed", () => {
    const now = Date.now();
    recordRouteStall(
      ApiProvider.NANO_GPT,
      "z-ai/glm-5.3-uncensored",
      { kind: "interrupted" },
      now - ROUTE_STALL_HOLD_MS - 1,
    );
    expect(glmRoute().apiProvider).toBe(ApiProvider.NANO_GPT);
  });

  it("fails over once the busy retry answered busy as well", async () => {
    // Prod 2026-12-07 22:34-22:49: both attempts of six requests in a row
    // answered "service temporarily unavailable".
    const unavailable = data({
      error: {
        message:
          "The requested service is temporarily unavailable. Please try again later.",
      },
    });
    const resend = mock(async () => sse([unavailable]));
    const seen: RouteStallEvidence[] = [];
    await withBufferedToolCalls(sse([unavailable]), {
      provider: "OpenUncensored",
      requiresTerminalEvent: true,
      logger,
      retry: {
        resend,
        replaceVisible: true,
        signal: new AbortController().signal,
      },
      onUpstreamStall: (evidence) => {
        seen.push(evidence);
        recordRouteStall(
          ApiProvider.OPENUNCENSORED,
          "glm-5.3-uncensored",
          evidence,
        );
      },
    })
      .text()
      .catch(() => "");
    expect(resend).toHaveBeenCalledTimes(1);
    expect(seen.map((evidence) => evidence.kind)).toEqual(["busy-on-retry"]);
    expect(glmRoute().apiProvider).toBe(ApiProvider.NANO_GPT);
  });

  it("fails over once the malformed-tool-call re-send was malformed as well", async () => {
    const malformed = data({
      error: {
        message:
          "Partial response received, but the final tool call was malformed and was not executed.",
      },
    });
    const resend = mock(async () => sse([malformed]));
    const seen: RouteStallEvidence[] = [];
    await withBufferedToolCalls(sse([malformed]), {
      provider: "NanoGPT",
      requiresTerminalEvent: true,
      logger,
      retry: {
        resend,
        replaceVisible: true,
        signal: new AbortController().signal,
      },
      onUpstreamStall: (evidence) => {
        seen.push(evidence);
      },
    })
      .text()
      .catch(() => "");
    expect(resend).toHaveBeenCalledTimes(1);
    expect(seen.map((evidence) => evidence.kind)).toEqual(["malformed-on-retry"]);
  });

  it("keeps the route when the busy retry answered", async () => {
    const resend = mock(async () =>
      sse([
        partial,
        data({
          id: "gen-2",
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        }),
        "data: [DONE]\n\n",
      ]),
    );
    const seen: RouteStallEvidence[] = [];
    await withBufferedToolCalls(sse([busy]), {
      provider: "OpenUncensored",
      requiresTerminalEvent: true,
      logger,
      retry: {
        resend,
        replaceVisible: true,
        signal: new AbortController().signal,
      },
      onUpstreamStall: (evidence) => {
        seen.push(evidence);
      },
    })
      .text()
      .catch(() => "");
    expect(resend).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);
    expect(isRouteStalled(openUncensoredGlm)).toBe(false);
  });

  it("never opens a hold for a busy answer or a user stop", async () => {
    expect(await streamOpenUncensored(sse([busy]))).toEqual([]);

    const controller = new AbortController();
    controller.abort(new StreamAbortError(AbortReason.USER_CANCELLED));
    const resend = mock(async () => sse([]));
    const seen: RouteStallEvidence[] = [];
    await withBufferedToolCalls(terminatedSse([partial]), {
      provider: "OpenUncensored",
      requiresTerminalEvent: true,
      logger,
      retry: { resend, replaceVisible: true, signal: controller.signal },
      onUpstreamStall: (evidence) => {
        seen.push(evidence);
      },
    })
      .text()
      .catch(() => "");
    expect(seen).toEqual([]);
    expect(isRouteStalled(openUncensoredGlm)).toBe(false);
  });
  it("holds every route of a provider whose account refuses, one episode", () => {
    clearRouteStalls();
    const now = Date.now();
    const refusal = {
      status: 402,
      statusText: "Payment Required",
      body: '{"code":"insufficient_balance"}',
      contentType: "application/json",
    };
    const first = recordProviderAccountHold(
      ApiProvider.NANO_GPT,
      {
        reason: "insufficient-balance",
        until: now + PROVIDER_BALANCE_REPROBE_MS,
        refusal,
      },
      now,
    );
    expect(first.opened).toBe(true);
    expect(
      isRouteStalled(
        { apiProvider: ApiProvider.NANO_GPT, providerModel: "any-model" },
        now + 1,
      ),
    ).toBe(true);
    expect(
      isRouteStalled(
        { apiProvider: ApiProvider.OPENUNCENSORED, providerModel: "any-model" },
        now + 1,
      ),
    ).toBe(false);
    // The re-probe fails again a few minutes later: same episode, no warn.
    const reprobe = now + PROVIDER_BALANCE_REPROBE_MS + 5_000;
    expect(
      activeProviderAccountHold(ApiProvider.NANO_GPT, reprobe),
    ).toBeUndefined();
    const again = recordProviderAccountHold(
      ApiProvider.NANO_GPT,
      {
        reason: "insufficient-balance",
        until: reprobe + PROVIDER_BALANCE_REPROBE_MS,
        refusal,
      },
      reprobe,
    );
    expect(again.opened).toBe(false);
    expect(again.hold.episodeStartedAt).toBe(now);
    // A new day's refusal after a quiet hour is a new episode.
    const later = reprobe + PROVIDER_HOLD_EPISODE_MS + PROVIDER_BALANCE_REPROBE_MS;
    expect(
      recordProviderAccountHold(
        ApiProvider.NANO_GPT,
        { reason: "insufficient-balance", until: later + 60_000, refusal },
        later,
      ).opened,
    ).toBe(true);
    clearRouteStalls();
  });

  it("escalates repeated upstream-overloaded holds within the stall window to the full hold", () => {
    clearRouteStalls();
    const route = {
      apiProvider: ApiProvider.NANO_GPT,
      providerModel: "xiaomi/mimo-v2.6-flash-abliterated",
    };
    const t0 = 1_000_000;
    const first = recordRouteStall(
      route.apiProvider,
      route.providerModel,
      { kind: "upstream-overloaded", holdMs: 60_000 },
      t0,
    );
    expect(first.holdMs).toBe(60_000);
    expect(isRouteStalled(route, t0 + 30_000)).toBe(true);
    expect(isRouteStalled(route, t0 + 60_001)).toBe(false);

    // Re-probe immediately hits overload again: escalate to ROUTE_STALL_HOLD_MS.
    const second = recordRouteStall(
      route.apiProvider,
      route.providerModel,
      { kind: "upstream-overloaded", holdMs: 60_000 },
      t0 + 65_000,
    );
    expect(second.stalls).toBe(2);
    expect(second.holdMs).toBe(ROUTE_STALL_HOLD_MS);
    expect(isRouteStalled(route, t0 + 65_000 + 120_000)).toBe(true);
    expect(isRouteStalled(route, t0 + 65_000 + ROUTE_STALL_HOLD_MS + 1)).toBe(
      false,
    );
    clearRouteStalls();
  });
});
