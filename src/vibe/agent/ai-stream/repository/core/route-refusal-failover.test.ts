/**
 * Prod 2026-12-12 01:58 UTC: NanoGPT answered every Claude request of our
 * account with 403 `account_temporarily_restricted` ("Access to Claude
 * (Anthropic) is temporarily restricted ... Current restriction ends at
 * <time> UTC. Other model families are not affected"). Compaction with a
 * Claude model stopped the user's stream and no request failed over.
 *
 * Covered here: classification of that answer, the family hold (other
 * families and providers keep serving, held requests never reach the
 * provider), the chat-turn failover to the model's next route, and the
 * compaction failover with and without another route.
 */

import { generateText, streamText } from "ai";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { success } from "next-vibe/core/route/response.schema";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";

import { scopedTranslation as creditsScopedTranslation } from "@/credits/i18n";
import { CreditRepository } from "@/credits/repository";

import * as envAvailabilityModule from "../../../env-availability";
import type { AgentEnvAvailability } from "../../../env-availability";
import { ApiProvider } from "../../../models/models";
import { ChatModelId, chatModelOptionsPool } from "../../models";
import {
  classifyRouteRefusal,
  parseModelFamilyRestriction,
} from "../../providers/content-refusal-failover";
import { createNanoGPT } from "../../providers/nano-gpt";
import {
  activeProviderFamilyHold,
  clearRouteStalls,
  isRouteStalled,
} from "../../providers/route-stall-breaker";
import { scopedTranslation as aiStreamScopedTranslation } from "../../stream/i18n";
import { runCompactingLLM } from "../compacting/core";
import { ProviderFactory } from "./infra";
import {
  activeFamilyHoldForModel,
  modelFamilyPausedMessage,
  withRouteRefusalFailover,
} from "./route-refusal-failover";
import { ToolExecutionContextImpl } from "./stream";

const endsAt = new Date(Math.floor((Date.now() + 22 * 3_600_000) / 60_000) * 60_000);
const endStamp = endsAt.toISOString().slice(0, 16).replace("T", " ");
const restrictionBody = JSON.stringify({
  error: {
    message: `Access to Claude (Anthropic) is temporarily restricted for this account because of content policy violations. Current restriction ends at ${endStamp} UTC. Other model families are not affected by this restriction. Choose a model outside the affected family in the model picker, or change the model ID in your API request. For help or an appeal, visit https://nano-gpt.com/support and include error reference: account_temporarily_restricted.`,
    type: "permission_error",
    code: "account_temporarily_restricted",
  },
});

function restricted(): Response {
  return new Response(restrictionBody, {
    status: 403,
    statusText: "Forbidden",
    headers: { "content-type": "application/json", "retry-after": "76300" },
  });
}

function sseCompletion(text: string): Response {
  const chunk = (body: object): string => `data: ${JSON.stringify(body)}\n\n`;
  const base = { id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture" };
  return new Response(
    chunk({
      ...base,
      choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }],
    }) +
      chunk({
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: { prompt_tokens: 40, completion_tokens: 4, total_tokens: 44 },
      }) +
      "data: [DONE]\n\n",
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

function fetchOf(answer: () => Response): ReturnType<typeof mock<() => Promise<Response>>> & {
  preconnect: typeof fetch.preconnect;
} {
  return Object.assign(
    mock(async () => answer()),
    { preconnect: fetch.preconnect },
  );
}

function route(apiProvider: ApiProvider): (typeof chatModelOptionsPool)[number] {
  const option = chatModelOptionsPool.find(
    (candidate) =>
      candidate.id === ChatModelId.CLAUDE_SONNET_5_5 &&
      candidate.apiProvider === apiProvider,
  );
  if (!option) {
    return expect.unreachable(`Claude Sonnet 5.5 ${apiProvider} route is required`);
  }
  return option;
}

const user = {
  isPublic: true as const,
  leadId: crypto.randomUUID(),
  roles: [UserPermissionRole.PUBLIC],
};

const availability = spyOn(envAvailabilityModule, "getEnvAvailability");
/** Gab plan routes on: Claude Sonnet 5.5 = NanoGPT, then Gab. */
const withGab: AgentEnvAvailability = {
  openRouter: false,
  claudeCode: false,
  voice: false,
  braveSearch: false,
  mojeekSearch: false,
  yepSearch: false,
  kagiSearch: false,
  anySearch: false,
  uncensoredAI: false,
  freedomGPT: false,
  gabAI: true,
  gabPlanRoutes: true,
  veniceAI: false,
  nanoGPT: true,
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
/** Only NanoGPT carries Claude Sonnet 5.5. */
const nanoOnly: AgentEnvAvailability = {
  ...withGab,
  gabAI: false,
  gabPlanRoutes: false,
};

const reserveHold = spyOn(CreditRepository, "reserveModelRequest");
const releaseHolds = spyOn(CreditRepository, "releaseCreditHolds");
const providerFactory = spyOn(ProviderFactory, "getProviderForModel");

beforeEach(() => {
  clearRouteStalls();
  availability.mockResolvedValue(withGab);
  reserveHold.mockImplementation(async (params) =>
    success({
      holdId: "compaction-hold-fixture",
      granted: params.desired,
      available: params.desired,
      spendable: params.desired,
      reserved: 0,
    }),
  );
  releaseHolds.mockResolvedValue(undefined);
});
afterEach(() => {
  providerFactory.mockReset();
  clearRouteStalls();
});
afterAll(() => {
  availability.mockRestore();
  reserveHold.mockRestore();
  releaseHolds.mockRestore();
  providerFactory.mockRestore();
});

describe("NanoGPT paused model family", () => {
  it("reads the family and the stated end from the provider's answer", () => {
    expect(parseModelFamilyRestriction(403, restrictionBody)).toEqual({
      familyLabel: "Claude (Anthropic)",
      endsAt: endsAt.getTime(),
    });
    expect(parseModelFamilyRestriction(400, restrictionBody)).toBeNull();
    expect(
      parseModelFamilyRestriction(403, JSON.stringify({ error: { code: "forbidden" } })),
    ).toBeNull();
  });

  it("holds the family for every NanoGPT Claude route until the stated end, nothing else", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    spyOn(logger, "info").mockImplementation(() => undefined);
    const request = fetchOf(restricted);
    const nano = createNanoGPT(logger, request);

    const refusal = await generateText({
      model: nano.chat("anthropic/claude-sonnet-5.5"),
      prompt: "Offline fixture",
    }).catch((caught: Error) => caught);
    expect(refusal).toMatchObject({ statusCode: 403, isRetryable: false });
    expect(refusal instanceof Error && classifyRouteRefusal(refusal)).toBe(
      "model-family-restricted",
    );
    expect(
      activeProviderFamilyHold(ApiProvider.NANO_GPT, "anthropic/claude-opus-5.5")?.until,
    ).toBe(endsAt.getTime());
    expect(isRouteStalled(route(ApiProvider.NANO_GPT))).toBe(true);
    expect(isRouteStalled(route(ApiProvider.GAB_AI))).toBe(false);
    expect(
      isRouteStalled({ apiProvider: ApiProvider.NANO_GPT, providerModel: "openai/gpt-6.2-sol" }),
    ).toBe(false);

    // Another Claude model while held: answered locally, no request sent.
    await expect(
      generateText({ model: nano.chat("anthropic/claude-opus-5.5"), prompt: "Offline fixture" }),
    ).rejects.toMatchObject({ statusCode: 403, responseBody: restrictionBody });
    expect(request).toHaveBeenCalledTimes(1);
    // The provider failure: one error row per family episode.
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      "[NanoGPT] Provider paused a model family for our account",
      expect.objectContaining({ family: "anthropic", status: 403 }),
    );
    expect(
      activeProviderFamilyHold(
        ApiProvider.NANO_GPT,
        "anthropic/claude-opus-5.5",
        endsAt.getTime(),
      ),
    ).toBeUndefined();
  });

  it("sends a refused chat request to the model's next route and logs it as recovered", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    spyOn(logger, "info").mockImplementation(() => undefined);
    const nanoRoute = route(ApiProvider.NANO_GPT);
    const next = createNanoGPT(logger, fetchOf(() => sseCompletion("Answer from the next route.")));
    providerFactory.mockReturnValue(next);
    const served: ApiProvider[] = [];

    const model = withRouteRefusalFailover(
      createNanoGPT(logger, fetchOf(restricted)).chat(nanoRoute.providerModel),
      nanoRoute,
      {
        user,
        logger,
        toolExecutionContext: rootlessToolExecutionContext(),
        threadId: null,
        source: "chat",
      },
      (option) => {
        served.push(option.apiProvider);
      },
    );
    const result = streamText({ model, prompt: "Offline fixture" });
    expect(await result.text).toBe("Answer from the next route.");
    expect(served).toEqual([ApiProvider.GAB_AI]);
    expect(providerFactory.mock.calls[0]?.[0]).toMatchObject({
      apiProvider: ApiProvider.GAB_AI,
      providerModel: route(ApiProvider.GAB_AI).providerModel,
    });
    expect(error).toHaveBeenCalledWith(
      "[Route failover] Provider paused the model family",
      expect.objectContaining({
        kind: "model-family-restricted",
        source: "chat",
        apiProvider: ApiProvider.NANO_GPT,
        recovered: true,
        ending: "recovered",
      }),
    );
  });

  it("fails over the same chat turn when NanoGPT answers 429 model_overloaded", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    const nanoRoute = route(ApiProvider.NANO_GPT);
    const next = createNanoGPT(
      logger,
      fetchOf(() => sseCompletion("Answer after overload failover.")),
    );
    providerFactory.mockReturnValue(next);
    const served: ApiProvider[] = [];
    const overloaded = (): Response =>
      new Response(
        JSON.stringify({
          error: {
            code: "model_overloaded",
            message: "Model is temporarily overloaded. Please try again after 60 seconds.",
          },
        }),
        {
          status: 429,
          headers: {
            "content-type": "application/json",
            "retry-after": "60",
          },
        },
      );

    const model = withRouteRefusalFailover(
      createNanoGPT(logger, fetchOf(overloaded)).chat(nanoRoute.providerModel),
      nanoRoute,
      {
        user,
        logger,
        toolExecutionContext: rootlessToolExecutionContext(),
        threadId: null,
        source: "chat",
      },
      (option) => {
        served.push(option.apiProvider);
      },
    );
    const result = streamText({ model, prompt: "Offline fixture" });
    expect(await result.text).toBe("Answer after overload failover.");
    expect(served).toEqual([ApiProvider.GAB_AI]);
    expect(error).toHaveBeenCalledWith(
      "[Route failover] Provider overloaded on route",
      expect.objectContaining({
        kind: "upstream-overloaded",
        source: "chat",
        apiProvider: ApiProvider.NANO_GPT,
        recovered: true,
        ending: "recovered",
      }),
    );
  });
});

function compactionContext(logger: ReturnType<typeof createEndpointLogger>): ToolExecutionContextImpl {
  return new ToolExecutionContextImpl({
    sequenceId: crypto.randomUUID(),
    initialParentId: null,
    initialAssistantMessageId: crypto.randomUUID(),
    isIncognito: true,
    logger,
    creditsT: creditsScopedTranslation.scopedT("en-US").t,
    locale: "en-US",
    wsEmit: (): ReturnType<ToolExecutionContextImpl["wsEmit"]> => ({
      delivered: false,
      relayed: false,
      dropped: true,
    }),
    emitTitle: (): void => undefined,
    streamRunId: undefined,
    toolExecutionContext: rootlessToolExecutionContext(),
  });
}

describe("compaction on a paused model family", () => {
  async function compact(logger: ReturnType<typeof createEndpointLogger>, ctx: ToolExecutionContextImpl): ReturnType<typeof runCompactingLLM> {
    const nanoRoute = route(ApiProvider.NANO_GPT);
    return await runCompactingLLM({
      compactingMessages: [{ role: "user", content: "Summarize this thread." }],
      providerModel: createNanoGPT(logger, fetchOf(restricted)).chat(nanoRoute.providerModel),
      modelConfig: nanoRoute,
      remainingCredits: 100,
      model: nanoRoute.id,
      compactingMessageId: crypto.randomUUID(),
      threadId: crypto.randomUUID(),
      isIncognito: true,
      messagesToCompact: [],
      user,
      abortSignal: new AbortController().signal,
      ctx,
      logger,
      toolExecutionContext: rootlessToolExecutionContext(),
    });
  }

  it("summarizes on the next route and bills that route", async () => {
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    spyOn(logger, "info").mockImplementation(() => undefined);
    const ctx = compactionContext(logger);
    const done = spyOn(ctx.dbWriter, "emitCompactingDone").mockResolvedValue(undefined);
    providerFactory.mockReturnValue(
      createNanoGPT(logger, fetchOf(() => sseCompletion("Compacted summary."))),
    );

    expect(await compact(logger, ctx)).toEqual({
      status: "done",
      compactedSummary: "Compacted summary.",
    });
    expect(done.mock.calls[0]?.[0]).toMatchObject({ apiProvider: ApiProvider.GAB_AI });
    expect(error).toHaveBeenCalledWith(
      "[Route failover] Provider paused the model family",
      expect.objectContaining({ source: "compaction", recovered: true }),
    );
  });

  it("ends with the paused-until message when no other route carries the model", async () => {
    availability.mockResolvedValue(nanoOnly);
    const logger = createEndpointLogger(false, "en-US");
    const error = spyOn(logger, "error").mockImplementation(() => undefined);
    spyOn(logger, "info").mockImplementation(() => undefined);

    const outcome = await compact(logger, compactionContext(logger));
    expect(outcome.status).toBe("route-paused");
    expect(providerFactory).not.toHaveBeenCalled();
    const hold = activeFamilyHoldForModel(ChatModelId.CLAUDE_SONNET_5_5);
    if (!hold) {
      return expect.unreachable("the refusal records the family hold");
    }
    const message: string = modelFamilyPausedMessage(
      aiStreamScopedTranslation.scopedT("en-US").t,
      hold,
      ChatModelId.CLAUDE_SONNET_5_5,
    );
    expect(message).toBe(
      `Our provider paused Claude models until ${endStamp} UTC. Pick another model to keep going. You were not charged.`,
    );
    expect(error).toHaveBeenCalledWith(
      "[Route failover] Provider paused the model family",
      expect.objectContaining({
        source: "compaction",
        recovered: false,
        ending: "no-other-route",
      }),
    );
  });
});
