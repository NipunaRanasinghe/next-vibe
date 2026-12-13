import { afterEach, describe, expect, it, mock } from "bun:test";
import { coreEnv } from "next-vibe/core/env";
import {
  DefaultFolderId,
  rootlessToolExecutionContext,
} from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { canonicalPageUrl } from "next-vibe/core/i18n/core/metadata";
import { VibeMode } from "next-vibe/env/env-util";
import { createEndpointLogger } from "next-vibe/logger/server";

import {
  buildSystemPrompt,
  type SystemPromptParams,
} from "../agent/ai-stream/system-prompt/builder";
import {
  UNFULFILLED_REQUEST_INSTRUCTION,
  unfulfilledRequestFragment,
} from "./system-prompt";

// Prompt rendering uses the model catalog without any remote inference connections.
mock.module("next-vibe/remote-connection/inference-state", () => ({
  getInstanceInferenceState: async (): Promise<{
    hasSystem: boolean;
    forceSystem: boolean;
  }> => ({ hasSystem: false, forceSystem: false }),
  invalidateInstanceInferenceState: (): void => undefined,
}));

const initialVibeMode = coreEnv.NEXT_PUBLIC_VIBE_MODE;

afterEach(() => {
  coreEnv.NEXT_PUBLIC_VIBE_MODE = initialVibeMode;
});

function makeSystemPromptParams(
  overrides: Partial<SystemPromptParams> = {},
): SystemPromptParams {
  const locale = overrides.locale ?? defaultLocale;
  return {
    toolExecutionContext: rootlessToolExecutionContext(),
    skillId: null,
    user: { isPublic: true, leadId: crypto.randomUUID(), roles: [] },
    logger: createEndpointLogger(false, locale),
    locale,
    rootFolderId: DefaultFolderId.INCOGNITO,
    subFolderId: null,
    callMode: false,
    subAgentDepth: 0,
    threadId: crypto.randomUUID(),
    incognitoThreadTitle: "New Chat",
    ...overrides,
  };
}

describe("unfulfilled-request system prompt fragment", () => {
  it("instructs the model to state blockers plainly and ask before paid substitutes on every instance mode", async () => {
    for (const mode of [VibeMode.CLOUD, VibeMode.AGENT, VibeMode.DEV]) {
      coreEnv.NEXT_PUBLIC_VIBE_MODE = mode;

      const { systemPrompt } = await buildSystemPrompt(
        makeSystemPromptParams(),
      );

      expect(systemPrompt).toContain(UNFULFILLED_REQUEST_INSTRUCTION);
      expect(systemPrompt.indexOf("## Tool Execution")).toBeGreaterThan(-1);
      expect(
        systemPrompt.indexOf(UNFULFILLED_REQUEST_INSTRUCTION),
      ).toBeGreaterThan(systemPrompt.indexOf("## Tool Execution"));
    }
  });

  it("stays present on connected local instance relays and tool-disabled turns", async () => {
    coreEnv.NEXT_PUBLIC_VIBE_MODE = VibeMode.CLOUD;

    const relayed = await buildSystemPrompt(
      makeSystemPromptParams({ suppressSelfIdentity: true }),
    );
    expect(relayed.systemPrompt).toContain(UNFULFILLED_REQUEST_INSTRUCTION);

    const toolFree = await buildSystemPrompt(
      makeSystemPromptParams({ toolsDisabled: true }),
    );
    expect(toolFree.systemPrompt).toContain(UNFULFILLED_REQUEST_INSTRUCTION);
  });

  it("pairs with the hosted local-version browser suggestion only on hosted cloud", async () => {
    const selfHostUrl = canonicalPageUrl("en-US", "story/self-host");

    coreEnv.NEXT_PUBLIC_VIBE_MODE = VibeMode.CLOUD;
    const hosted = await buildSystemPrompt(makeSystemPromptParams());
    expect(hosted.systemPrompt).toContain(UNFULFILLED_REQUEST_INSTRUCTION);
    expect(hosted.systemPrompt).toContain(
      `When a task is blocked by a logged-in site or a download hosted web tools cannot do, you may suggest the local version (it has its own browser the user can sign into) and link ${selfHostUrl}.`,
    );

    coreEnv.NEXT_PUBLIC_VIBE_MODE = VibeMode.AGENT;
    const selfHosted = await buildSystemPrompt(makeSystemPromptParams());
    expect(selfHosted.systemPrompt).toContain(UNFULFILLED_REQUEST_INSTRUCTION);
    expect(selfHosted.systemPrompt).not.toContain(
      "When a task is blocked by a logged-in site or a download hosted web tools cannot do",
    );
  });

  it("registers between tool-execution-control (70) and media-capabilities (75)", () => {
    expect(unfulfilledRequestFragment.id).toBe("unfulfilled-request");
    expect(unfulfilledRequestFragment.placement).toBe("leading");
    expect(unfulfilledRequestFragment.priority).toBe(72);
  });
});
