import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { MockLanguageModelV4 } from "ai/test";
import {
  DefaultFolderId,
  makeHeadlessContext,
} from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { EXECUTE_TOOL_ALIAS } from "next-vibe/execute-tool/constants";
import { ExecuteToolGuards } from "next-vibe/execute-tool/repository/guards";
import { HelpRepository } from "next-vibe/help-tool/repository";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { scopedTranslation as aiScopedTranslation } from "next-vibe/platforms/ai/i18n";
import { Platform } from "next-vibe/platforms/platforms";
import * as inferenceState from "next-vibe/remote-connection/inference-state";

import { ChatMessageRole } from "../../chat/enum";
import { THREAD_RENAME_ALIAS } from "../../chat/threads/rename/constants";
import { NO_SKILL_ID } from "../../skills/constants";
import { resolveAgentContext } from "../../skills/resolve-context";
import { ChatModelId, getChatModelById } from "../models";
import { AiStreamRepository } from "../repository";
import { ProviderFactory } from "../repository/core/infra";
import { StreamControl } from "../repository/core/stream-control";
import { TurnTiming } from "../repository/core/turn-timing";
import { ToolsSetupHandler } from "../repository/core/tools-setup-handler";
import * as modelCreditPhase from "../repository/setup/model-credit-phase";
import { setupAiStream } from "../repository/setup/setup";
import type { AiStreamPostRequestOutput } from "../stream/definition";
import { scopedTranslation } from "../stream/i18n";
import type { AiStreamRunPostRequestOutput } from "./definition";

const guestUser = {
  isPublic: true as const,
  leadId: "00000000-0000-4000-8000-000000000010",
  roles: [UserPermissionRole.PUBLIC],
};

const { t: aiStreamT } = scopedTranslation.scopedT(defaultLocale);
const { t: aiT } = aiScopedTranslation.scopedT(defaultLocale);

const baseRunRequest: AiStreamRunPostRequestOutput = {
  prompt: "fixture prompt",
  model: ChatModelId.CLAUDE_HAIKU_5_5,
  favoriteId: undefined,
  skill: "thea-mama",
  instructions: undefined,
  preCalls: undefined,
  availableTools: undefined,
  pinnedTools: undefined,
  maxTurns: 1,
  appendThreadId: undefined,
  rootFolderId: DefaultFolderId.INCOGNITO,
  subFolderId: undefined,
  excludeMemories: true,
};

describe("ai-run availableTools and pinnedTools forwarding", () => {
  it("forwards non-empty availableTools and pinnedTools to createAiStream without replacing them with an empty toolsOverride", async () => {
    const logger = createEndpointLogger(false, defaultLocale);
    const createStreamSpy = spyOn(
      AiStreamRepository,
      "createAiStream",
    ).mockResolvedValue(
      fail({
        message: aiStreamT("info.taskWatchdog"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      }),
    );

    const run = async (
      overrides: Partial<AiStreamRunPostRequestOutput>,
    ): Promise<void> => {
      const result = await AiStreamRepository.runAndWait({
        data: { ...baseRunRequest, ...overrides },
        user: guestUser,
        locale: defaultLocale,
        logger,
        t: aiStreamT,
        toolExecutionContext: makeHeadlessContext(undefined, undefined, "UTC"),
      });
      expect(result.success).toBe(false);
    };

    try {
      const available = [{ toolId: "web-search", requiresConfirmation: false }];
      const pinned = [{ toolId: "fetch-url", requiresConfirmation: true }];

      await run({ availableTools: available, pinnedTools: undefined });
      expect(createStreamSpy.mock.calls.at(-1)?.[0]).toMatchObject({
        availableToolsOverride: available,
        pinnedToolsOverride: null,
        toolsOverride: undefined,
      });

      await run({ availableTools: undefined, pinnedTools: pinned });
      expect(createStreamSpy.mock.calls.at(-1)?.[0]).toMatchObject({
        availableToolsOverride: null,
        pinnedToolsOverride: pinned,
        toolsOverride: undefined,
      });

      await run({ availableTools: available, pinnedTools: pinned });
      expect(createStreamSpy.mock.calls.at(-1)?.[0]).toMatchObject({
        availableToolsOverride: available,
        pinnedToolsOverride: pinned,
        toolsOverride: undefined,
      });

      await run({ availableTools: [], pinnedTools: undefined });
      expect(createStreamSpy.mock.calls.at(-1)?.[0]).toMatchObject({
        availableToolsOverride: [],
        pinnedToolsOverride: null,
        toolsOverride: {},
      });

      await run({ availableTools: [], pinnedTools: pinned });
      expect(createStreamSpy.mock.calls.at(-1)?.[0]).toMatchObject({
        availableToolsOverride: [],
        pinnedToolsOverride: pinned,
        toolsOverride: undefined,
      });

      await run({ availableTools: null, pinnedTools: null });
      expect(createStreamSpy.mock.calls.at(-1)?.[0]).toMatchObject({
        availableToolsOverride: null,
        pinnedToolsOverride: null,
        toolsOverride: undefined,
      });
    } finally {
      createStreamSpy.mockRestore();
    }
  });
});

describe("ai-run tool loading and execution enforcement", () => {
  const logger = createEndpointLogger(false, defaultLocale);
  const modelConfig = getChatModelById(ChatModelId.CLAUDE_HAIKU_5_5);
  let inferenceSpy: ReturnType<
    typeof spyOn<typeof inferenceState, "getInstanceInferenceState">
  >;

  beforeEach(() => {
    inferenceSpy = spyOn(
      inferenceState,
      "getInstanceInferenceState",
    ).mockResolvedValue({
      hasSystem: false,
      forceSystem: false,
    });
  });

  afterEach(() => {
    inferenceSpy.mockRestore();
  });

  it("loads pinnedTools into the system prompt catalog and restricts activeToolNames to availableTools union pinnedTools", async () => {
    const resolved = await resolveAgentContext({
      skillId: "thea-mama",
      skillFavoriteContext: { favorite: null, skill: null, customSkill: null },
      user: guestUser,
      rootFolderId: DefaultFolderId.INCOGNITO,
      logger,
      availableToolsOverride: [
        { toolId: "web-search", requiresConfirmation: false },
        { toolId: "fetch-url", requiresConfirmation: false },
      ],
      pinnedToolsOverride: [
        { toolId: "web-search", requiresConfirmation: false },
      ],
    });

    const setup = await ToolsSetupHandler.setupStreamingTools({
      modelConfig,
      pinnedTools: resolved.pinnedTools,
      availableTools: resolved.availableTools,
      deniedToolIds: resolved.deniedToolIds,
      confirmationOverrides: resolved.availableTools,
      rootFolderId: DefaultFolderId.INCOGNITO,
      user: guestUser,
      locale: defaultLocale,
      logger,
      systemPrompt: "BASE_PROMPT",
      toolConfirmationResults: [],
      toolExecutionContext: {
        ...makeHeadlessContext(undefined, undefined, "UTC"),
        rootFolderId: DefaultFolderId.INCOGNITO,
        availableToolsOverride: [
          { toolId: "web-search", requiresConfirmation: false },
          { toolId: "fetch-url", requiresConfirmation: false },
        ],
        pinnedToolsOverride: [
          { toolId: "web-search", requiresConfirmation: false },
        ],
      },
    });

    expect(setup.tools).toBeDefined();
    expect(Object.keys(setup.tools ?? {})).toEqual([EXECUTE_TOOL_ALIAS]);
    expect(setup.systemPrompt).toMatch(/^web-search\s/m);
    expect(setup.systemPrompt).not.toMatch(/^fetch-url-content\s/m);
    expect(setup.systemPrompt).not.toMatch(/^ai-run\s/m);
    expect(setup.activeToolNames).toEqual(
      new Set(["web-search", "fetch-url-content", THREAD_RENAME_ALIAS]),
    );
  });

  it("loads disjoint pinnedTools into context and deduplicates alias + full-path pins", async () => {
    const resolved = await resolveAgentContext({
      skillId: "thea-mama",
      skillFavoriteContext: { favorite: null, skill: null, customSkill: null },
      user: guestUser,
      rootFolderId: DefaultFolderId.INCOGNITO,
      logger,
      availableToolsOverride: [
        { toolId: "web-search", requiresConfirmation: false },
      ],
      pinnedToolsOverride: [
        { toolId: "fetch-url", requiresConfirmation: false },
        { toolId: "vibe_agent_fetch-url-content_GET", requiresConfirmation: false },
      ],
    });

    const setup = await ToolsSetupHandler.setupStreamingTools({
      modelConfig,
      pinnedTools: resolved.pinnedTools,
      availableTools: resolved.availableTools,
      deniedToolIds: resolved.deniedToolIds,
      confirmationOverrides: resolved.availableTools,
      rootFolderId: DefaultFolderId.INCOGNITO,
      user: guestUser,
      locale: defaultLocale,
      logger,
      systemPrompt: "BASE_PROMPT",
      toolConfirmationResults: [],
      toolExecutionContext: {
        ...makeHeadlessContext(undefined, undefined, "UTC"),
        rootFolderId: DefaultFolderId.INCOGNITO,
      },
    });

    expect(setup.tools).toBeDefined();
    const fetchMatches = setup.systemPrompt.match(/^fetch-url-content\s/gm);
    expect(fetchMatches).toHaveLength(1);
    expect(setup.systemPrompt).not.toMatch(/^web-search\s/m);
    expect(setup.activeToolNames).toEqual(
      new Set(["web-search", "fetch-url-content", THREAD_RENAME_ALIAS]),
    );
  });

  it("enforces availableToolsOverride and pinnedToolsOverride in ExecuteToolGuards.preflight across aliases and full paths", async () => {
    const toolExecutionContext = {
      ...makeHeadlessContext(undefined, undefined, "UTC"),
      rootFolderId: DefaultFolderId.INCOGNITO,
      skillId: "thea-mama",
      availableToolsOverride: [
        { toolId: "vibe_agent_web-search_GET", requiresConfirmation: false },
      ],
      pinnedToolsOverride: [
        { toolId: "fetch-url", requiresConfirmation: false },
      ],
    };

    const runPreflight = (toolName: string) =>
      ExecuteToolGuards.preflight({
        ctx: {
          toolName,
          user: guestUser,
          locale: defaultLocale,
          logger,
          t: aiT,
          toolExecutionContext,
          platform: Platform.AI,
        },
        callbackMode: null,
        instanceId: undefined,
        input: {},
      });

    // Allowed via availableToolsOverride (matched by alias against full path)
    expect(await runPreflight("web-search")).toBeNull();
    // Allowed via pinnedToolsOverride (matched by preferred name against alias)
    expect(await runPreflight("fetch-url-content")).toBeNull();
    // Blocked even though thea-mama and guest defaults normally allow ai-run
    const blocked = await runPreflight("ai-run");
    expect(blocked).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  });

  it("filters Platform.AI tool-help discovery using availableToolsOverride and pinnedToolsOverride", async () => {
    const toolExecutionContext = {
      ...makeHeadlessContext(undefined, undefined, "UTC"),
      rootFolderId: DefaultFolderId.INCOGNITO,
      skillId: "thea-mama",
      availableToolsOverride: [
        { toolId: "web-search", requiresConfirmation: false },
      ],
      pinnedToolsOverride: [
        { toolId: "tool-help", requiresConfirmation: false },
      ],
    };

    const result = await HelpRepository.getTools(
      {
        includeProdOnly: false,
        page: undefined,
        pageSize: undefined,
      },
      guestUser,
      defaultLocale,
      Platform.AI,
      logger,
      toolExecutionContext,
    );

    expect(result.success).toBe(true);
    if (!result.success) {
      return;
    }
    const returnedNames = (result.data.tools ?? []).map((tool) => tool.name);
    expect(returnedNames).toContain("web-search");
    expect(returnedNames).toContain("tool-help");
    expect(returnedNames).not.toContain("ai-run");
    expect(returnedNames).not.toContain("fetch-url-content");
  });

  it("wires availableToolsOverride and pinnedToolsOverride end-to-end through setupAiStream into tools, systemPrompt, and toolExecutionContext", async () => {
    const creditSpy = spyOn(
      modelCreditPhase,
      "runModelCreditPhase",
    ).mockResolvedValue(
      success({
        modelConfig,
        effectiveLeadId: guestUser.leadId,
        modelCost: 0.1,
        balance: 100,
      }),
    );
    const providerSpy = spyOn(
      ProviderFactory,
      "getProviderForModel",
    ).mockReturnValue({
      chat: () => new MockLanguageModelV4(),
    });
    const controlSpy = spyOn(StreamControl, "subscribe").mockReturnValue({
      signal: new Promise(() => undefined),
      lost: new Promise(() => undefined),
      ready: Promise.resolve(),
      cancel: () => undefined,
    });

    const baseStreamData: AiStreamPostRequestOutput = {
      operation: "send",
      rootFolderId: DefaultFolderId.INCOGNITO,
      subFolderId: null,
      threadId: crypto.randomUUID(),
      userMessageId: crypto.randomUUID(),
      parentMessageId: null,
      content: "fixture prompt",
      role: ChatMessageRole.USER,
      model: ChatModelId.CLAUDE_HAIKU_5_5,
      skill: "thea-mama",
      favoriteConfig: null,
      toolConfirmations: null,
      messageHistory: [],
      voiceMode: { enabled: false },
      audioInput: { file: null },
      resumeToken: null,
      timezone: "UTC",
      attachments: null,
      executionContext: { mode: "local" },
    };

    try {
      const restricted = await setupAiStream({
        timing: new TurnTiming(performance.now()),
        data: baseStreamData,
        locale: defaultLocale,
        logger,
        user: guestUser,
        userId: undefined,
        leadId: guestUser.leadId,
        ipAddress: undefined,
        aiStreamT,
        request: undefined,
        extraInstructions: undefined,
        excludeMemories: true,
        headless: true,
        allowGuestBackgroundCreation: false,
        subAgentDepth: 1,
        isRevival: false,
        favoriteIdOverride: undefined,
        availableToolsOverride: [
          { toolId: "web-search", requiresConfirmation: false },
        ],
        pinnedToolsOverride: [
          { toolId: "fetch-url", requiresConfirmation: true },
        ],
        onCreditRefusal: () => undefined,
      });

      expect(restricted.success).toBe(true);
      expect(restricted).not.toHaveProperty("data.confirmationOnly");
      if (restricted.success && !("confirmationOnly" in restricted.data)) {
        expect(restricted.data.systemPrompt).toMatch(/^fetch-url-content\s/m);
        expect(restricted.data.systemPrompt).not.toMatch(/^web-search\s/m);
        expect(restricted.data.systemPrompt).not.toMatch(/^ai-run\s/m);
        expect(restricted.data.activeToolNames).toEqual(
          new Set(["web-search", "fetch-url-content", THREAD_RENAME_ALIAS]),
        );
        expect(
          restricted.data.toolExecutionContext.availableToolsOverride,
        ).toEqual([{ toolId: "web-search", requiresConfirmation: false }]);
        expect(restricted.data.toolExecutionContext.pinnedToolsOverride).toEqual(
          [{ toolId: "fetch-url", requiresConfirmation: true }],
        );
        expect(
          restricted.data.toolExecutionContext.confirmationOverrides,
        ).toContainEqual({
          toolId: "fetch-url",
          requiresConfirmation: true,
        });
        restricted.data.cancelStreamControlSub();
      }

      const pinnedOnly = await setupAiStream({
        timing: new TurnTiming(performance.now()),
        data: { ...baseStreamData, skill: NO_SKILL_ID },
        locale: defaultLocale,
        logger,
        user: guestUser,
        userId: undefined,
        leadId: guestUser.leadId,
        ipAddress: undefined,
        aiStreamT,
        request: undefined,
        extraInstructions: undefined,
        excludeMemories: true,
        headless: true,
        allowGuestBackgroundCreation: false,
        subAgentDepth: 1,
        isRevival: false,
        favoriteIdOverride: undefined,
        availableToolsOverride: null,
        pinnedToolsOverride: [
          { toolId: "web-search", requiresConfirmation: true },
        ],
        onCreditRefusal: () => undefined,
      });

      expect(pinnedOnly.success).toBe(true);
      expect(pinnedOnly).not.toHaveProperty("data.confirmationOnly");
      if (pinnedOnly.success && !("confirmationOnly" in pinnedOnly.data)) {
        expect(pinnedOnly.data.systemPrompt).toMatch(/^web-search\s/m);
        expect(pinnedOnly.data.systemPrompt).not.toMatch(/^ai-run\s/m);
        expect(pinnedOnly.data.activeToolNames).toBeNull();
        expect(
          pinnedOnly.data.toolExecutionContext.confirmationOverrides,
        ).toEqual([{ toolId: "web-search", requiresConfirmation: true }]);
        pinnedOnly.data.cancelStreamControlSub();
      }
    } finally {
      creditSpy.mockRestore();
      providerSpy.mockRestore();
      controlSpy.mockRestore();
    }
  });
});
