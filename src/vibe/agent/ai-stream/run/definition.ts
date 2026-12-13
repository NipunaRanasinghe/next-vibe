/**
 * AI Stream Run API Definition
 * POST /agent/ai-stream/run
 *
 * Execute pre-calls, build context from results, run headless AI stream,
 * return the final assistant message text (think-tags stripped) + token info.
 *
 * Use this from CLI to get tool results fed into an AI prompt in one shot:
 *   vibe agent_ai-stream_run_POST --model=claude-haiku-5.5 \
 *     --skill=default --prompt="Summarise these skills"
 */

import { createEndpoint } from "next-vibe/core/definition/create-i18n";
import {
  EndpointErrorTypes,
  FieldDataType,
  LayoutType,
  Methods,
  WidgetType,
} from "next-vibe/core/definition/enums";
import { WidgetDataSchema } from "next-vibe/core/utils/json";
import { UserRole } from "next-vibe/identity/roles/enum";
import { Platform } from "next-vibe/platforms/platforms";
import { lazyWidget } from "next-vibe/unified-ui/_shared/lazy-widget";
import { customWidgetObject } from "next-vibe/unified-ui/_shared/utils";
import {
  backButton,
  objectField,
  requestDataArrayOptionalField,
  requestField,
  responseArrayField,
  responseField,
} from "next-vibe/unified-ui/_shared/utils-i18n";
import { z } from "zod";

import { DefaultFolderId } from "../../../core/execution-context";
import { isValidAgentName } from "../../coding-agent/constants";
import { SKILL_CREATOR_ID } from "../../skills/constants";
import { ChatModelId, ChatModelIdOptions, getChatModelById } from "../models";
import { scopedTranslation } from "../stream/i18n";
import { AI_RUN_ALIAS, hasAiRunModelSource } from "./constants";
const AiRunWidget = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.AiRunWidget })),
);

const { POST: runPost } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path: ["vibe", "agent", "ai-stream", "run"],
  aliases: [AI_RUN_ALIAS, "run-ai", "agent-run"],
  allowedRoles: [
    UserRole.ADMIN,
    UserRole.PUBLIC,
    UserRole.CUSTOMER,
    UserRole.PARTNER_ADMIN,
    UserRole.PARTNER_EMPLOYEE,
  ],
  defaultAiPinned: [
    UserRole.PUBLIC,
    UserRole.CUSTOMER,
    UserRole.ADMIN,
  ] as const,

  title: "run.post.title",
  titleShort: "run.post.titleShort",
  description: "run.post.description",
  dynamicTitle: ({ request }) => {
    if (request?.prompt) {
      const prompt =
        request.prompt.length > 40
          ? `${request.prompt.slice(0, 40)}...`
          : request.prompt;
      const modelName = request.model
        ? getChatModelById(request.model).name
        : undefined;
      const skill = request.skill ?? undefined;
      const suffix = [modelName, skill].filter(Boolean).join(" · ");
      return {
        message: "run.post.dynamicTitle" as const,
        messageParams: { prompt, suffix: suffix ? ` (${suffix})` : "" },
      };
    }
    return undefined;
  },
  dynamicCredits: ({ response }) => response?.creditCost ?? undefined,
  defaultExpanded: true,
  timeoutMs: 0,

  icon: "sparkles",
  category: "ai",
  subCategory: "Inference",
  cli: {
    firstCliArgKey: "prompt",
  },
  tags: ["tags.ai", "tags.chat"],

  channel: { scope: "user" } as const,
  events: {
    // Emitted once a new thread is created - lets callers update thread lists without polling
    "thread-created": {
      operation: "append" as const,
      responseFields: ["threadId", "threadTitle", "threadCreatedAt"] as const,
    },
  },

  fields: customWidgetObject({
    render: AiRunWidget,
    usage: { request: "data", response: true } as const,
    noFormElement: true,
    children: {
      // ── Favorite shortcut ─────────────────────────────────────────────
      favoriteId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "run.post.fields.favoriteId.label",
        description: "run.post.fields.favoriteId.description",
        placeholder: "run.post.fields.favoriteId.placeholder",
        columns: 6,
        schema: z
          .string()
          .optional()
          .transform((v) => (v === "" ? undefined : v)),
      }),

      // ── Model & skill ───────────────────────────────────────────────
      model: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.SELECT,
        label: "run.post.fields.model.label",
        description: "run.post.fields.model.description",
        options: ChatModelIdOptions,
        columns: 6,
        // Agent callers resolve the model from skill/favorite. Human surfaces
        // (web composer, desktop, CLI) keep it: the composer's model picker
        // writes this field, and stripping it silently dropped the pick.
        hiddenForPlatforms: [
          Platform.AI,
          Platform.MCP,
          Platform.REMOTE_SKILL,
          Platform.CRON,
        ],
        schema: z.enum(ChatModelId).optional(),
      }),

      skill: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "run.post.fields.skill.label",
        description: "run.post.fields.skill.description",
        placeholder: "run.post.fields.skill.placeholder",
        columns: 6,
        schema: z
          .string()
          .optional()
          .transform((v) => (v === "" ? undefined : v)),
      }),

      // ── User prompt ─────────────────────────────────────────────────────
      prompt: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXTAREA,
        label: "run.post.fields.prompt.label",
        description: "run.post.fields.prompt.description",
        placeholder: "run.post.fields.prompt.placeholder",
        columns: 12,
        schema: z.string().min(1),
      }),

      // ── Optional extra instructions for the system prompt ────────────────
      instructions: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXTAREA,
        label: "run.post.fields.instructions.label",
        description: "run.post.fields.instructions.description",
        placeholder: "run.post.fields.instructions.placeholder",
        columns: 12,
        schema: z.string().optional(),
      }),

      // ── Pre-calls - executed before the prompt, results injected as context ──
      preCalls: requestDataArrayOptionalField(
        scopedTranslation,
        {
          type: WidgetType.CONTAINER,
          layoutType: LayoutType.GRID,
          columns: 12,
          title: "run.post.fields.preCalls.label",
          description: "run.post.fields.preCalls.description",
        },
        objectField(scopedTranslation, {
          type: WidgetType.CONTAINER,
          layoutType: LayoutType.GRID,
          columns: 12,
          usage: { request: "data" },
          children: {
            routeId: requestField(scopedTranslation, {
              type: WidgetType.FORM_FIELD,
              fieldType: FieldDataType.TEXT,
              label: "run.post.fields.preCalls.routeId.label",
              description: "run.post.fields.preCalls.routeId.description",
              placeholder: "run.post.fields.preCalls.routeId.placeholder",
              columns: 6,
              schema: z.string().min(1),
            }),
            args: requestField(scopedTranslation, {
              type: WidgetType.FORM_FIELD,
              fieldType: FieldDataType.JSON,
              label: "run.post.fields.preCalls.args.label",
              description: "run.post.fields.preCalls.args.description",
              columns: 6,
              schema: z.record(z.string(), WidgetDataSchema).default({}),
            }),
          },
        }),
      ),

      // ── Tool controls (mirrors regular ai-stream) ────────────────────────
      // availableTools: null/omitted = inherit favorite/skill/defaults; [] = text only; array = restrict to listed tools (+ pinned)
      availableTools: requestDataArrayOptionalField(
        scopedTranslation,
        {
          type: WidgetType.CONTAINER,
          layoutType: LayoutType.GRID,
          columns: 12,
          title: "run.post.fields.availableTools.label",
          description: "run.post.fields.availableTools.description",
        },
        objectField(scopedTranslation, {
          type: WidgetType.CONTAINER,
          layoutType: LayoutType.GRID,
          columns: 12,
          usage: { request: "data" },
          children: {
            toolId: requestField(scopedTranslation, {
              type: WidgetType.FORM_FIELD,
              fieldType: FieldDataType.TEXT,
              label: "run.post.fields.availableTools.toolId.label",
              description: "run.post.fields.availableTools.toolId.description",
              columns: 6,
              schema: z.string(),
            }),
            requiresConfirmation: requestField(scopedTranslation, {
              type: WidgetType.FORM_FIELD,
              fieldType: FieldDataType.BOOLEAN,
              label:
                "run.post.fields.availableTools.requiresConfirmation.label",
              description:
                "run.post.fields.availableTools.requiresConfirmation.description",
              columns: 6,
              schema: z.boolean().default(false),
            }),
          },
        }),
      ),
      // pinnedTools: null/omitted = inherit favorite/skill/defaults (or availableTools when restricted); array = always load these tools into context
      pinnedTools: requestDataArrayOptionalField(
        scopedTranslation,
        {
          type: WidgetType.CONTAINER,
          layoutType: LayoutType.GRID,
          columns: 12,
          title: "run.post.fields.pinnedTools.label",
          description: "run.post.fields.pinnedTools.description",
        },
        objectField(scopedTranslation, {
          type: WidgetType.CONTAINER,
          layoutType: LayoutType.GRID,
          columns: 12,
          usage: { request: "data" },
          children: {
            toolId: requestField(scopedTranslation, {
              type: WidgetType.FORM_FIELD,
              fieldType: FieldDataType.TEXT,
              label: "run.post.fields.pinnedTools.toolId.label",
              description: "run.post.fields.pinnedTools.toolId.description",
              columns: 6,
              schema: z.string(),
            }),
            requiresConfirmation: requestField(scopedTranslation, {
              type: WidgetType.FORM_FIELD,
              fieldType: FieldDataType.BOOLEAN,
              label: "run.post.fields.pinnedTools.requiresConfirmation.label",
              description:
                "run.post.fields.pinnedTools.requiresConfirmation.description",
              columns: 6,
              schema: z.boolean().default(false),
            }),
          },
        }),
      ),

      maxTurns: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.NUMBER,
        label: "run.post.fields.maxTurns.label",
        description: "run.post.fields.maxTurns.description",
        columns: 6,
        schema: z.coerce.number().int().positive().optional(),
      }),

      // ── Thread persistence ───────────────────────────────────────────────
      // appendThreadId: continue an existing thread; omit to start a new one
      // rootFolderId: incognito = no persistence, background (default) = persisted
      name: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "run.post.fields.sessionName",
        columns: 6,
        schema: z.string().trim().refine(isValidAgentName).optional(),
      }),
      fresh: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.BOOLEAN,
        label: "run.post.fields.freshSession",
        columns: 6,
        schema: z.boolean().optional(),
      }),
      taskTitle: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "run.post.fields.taskTitle",
        columns: 12,
        schema: z.string().trim().min(1).max(100).optional(),
      }),
      appendThreadId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "run.post.fields.appendThreadId.label",
        description: "run.post.fields.appendThreadId.description",
        placeholder: "run.post.fields.appendThreadId.placeholder",
        columns: 6,
        schema: z
          .union([z.literal(""), z.string().uuid()])
          .optional()
          .transform((v) => (v === "" ? undefined : v)),
      }),

      // ── Thread folder placement ──────────────────────────────────────────
      rootFolderId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.SELECT,
        label: "run.post.fields.rootFolderId.label",
        description: "run.post.fields.rootFolderId.description",
        columns: 6,
        options: [
          {
            value: DefaultFolderId.PRIVATE,
            label: "run.post.fields.rootFolderId.options.private" as const,
          },
          {
            value: DefaultFolderId.INCOGNITO,
            label: "run.post.fields.rootFolderId.options.incognito" as const,
          },
          {
            value: DefaultFolderId.SHARED,
            label: "run.post.fields.rootFolderId.options.shared" as const,
          },
          {
            value: DefaultFolderId.PUBLIC,
            label: "run.post.fields.rootFolderId.options.public" as const,
          },
          {
            value: DefaultFolderId.BACKGROUND,
            label: "run.post.fields.rootFolderId.options.background" as const,
          },
        ],
        schema: z.enum(DefaultFolderId).default(DefaultFolderId.BACKGROUND),
      }),

      subFolderId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "run.post.fields.subFolderId.label",
        description: "run.post.fields.subFolderId.description",
        placeholder: "run.post.fields.subFolderId.placeholder",
        columns: 6,
        schema: z
          .union([z.literal(""), z.string().uuid()])
          .optional()
          .transform((v) => (v === "" ? undefined : v)),
      }),

      // ── Memory control ────────────────────────────────────────────────
      excludeMemories: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.BOOLEAN,
        label: "run.post.fields.excludeMemories.label",
        description: "run.post.fields.excludeMemories.description",
        columns: 6,
        schema: z.boolean().default(false),
      }),

      // ── Response ────────────────────────────────────────────────────────
      text: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "run.post.response.text",
        columns: 12,
        schema: z.string().nullable(),
      }),

      promptTokens: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "run.post.response.promptTokens",
        columns: 6,
        schema: z.number().nullable(),
      }),

      completionTokens: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "run.post.response.completionTokens",
        columns: 6,
        schema: z.number().nullable(),
      }),

      creditCost: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "run.post.response.creditCost",
        columns: 6,
        schema: z.number().nullable(),
      }),

      // ── Thread metadata (null when rootFolderId is incognito) ───────────
      threadId: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "run.post.response.threadId",
        columns: 6,
        schema: z.string().uuid().nullable(),
      }),

      lastAiMessageId: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "run.post.response.lastAiMessageId",
        columns: 6,
        schema: z.string().uuid().nullable(),
      }),

      threadTitle: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "run.post.response.threadTitle",
        schema: z.string().nullable(),
        columns: 6,
      }),

      threadCreatedAt: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "run.post.response.threadCreatedAt",
        schema: z.string().datetime().nullable(),
        columns: 6,
      }),

      preCallResults: responseArrayField(scopedTranslation, {
        type: WidgetType.CONTAINER,
        layoutType: LayoutType.STACKED,
        title: "run.post.response.preCallResults.title",
        child: objectField(scopedTranslation, {
          type: WidgetType.CONTAINER,
          usage: { response: true },
          children: {
            routeId: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "run.post.response.preCallResults.routeId",
              schema: z.string(),
            }),
            success: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "run.post.response.preCallResults.succeeded",
              schema: z.boolean(),
            }),
            error: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "run.post.response.preCallResults.errorMessage",
              schema: z.string().nullable(),
            }),
          },
        }),
      }),

      // === BUTTONS ===
      backButton: backButton(scopedTranslation, {
        label: "run.post.backButton.label" as const,
        icon: "arrow-left",
        variant: "outline",
        usage: { request: "data" },
      }),
    },
  }),

  errorTypes: {
    [EndpointErrorTypes.VALIDATION_FAILED]: {
      title: "run.post.errors.validation.title",
      description: "run.post.errors.validation.description",
    },
    [EndpointErrorTypes.UNAUTHORIZED]: {
      title: "run.post.errors.unauthorized.title",
      description: "run.post.errors.unauthorized.description",
    },
    [EndpointErrorTypes.FORBIDDEN]: {
      title: "run.post.errors.forbidden.title",
      description: "run.post.errors.forbidden.description",
    },
    [EndpointErrorTypes.NOT_FOUND]: {
      title: "run.post.errors.notFound.title",
      description: "run.post.errors.notFound.description",
    },
    [EndpointErrorTypes.SERVER_ERROR]: {
      title: "run.post.errors.internal.title",
      description: "run.post.errors.internal.description",
    },
    [EndpointErrorTypes.NETWORK_ERROR]: {
      title: "run.post.errors.network.title",
      description: "run.post.errors.network.description",
    },
    [EndpointErrorTypes.UNKNOWN_ERROR]: {
      title: "run.post.errors.unknown.title",
      description: "run.post.errors.unknown.description",
    },
    [EndpointErrorTypes.UNSAVED_CHANGES]: {
      title: "run.post.errors.unsaved.title",
      description: "run.post.errors.unsaved.description",
    },
    [EndpointErrorTypes.CONFLICT]: {
      title: "run.post.errors.conflict.title",
      description: "run.post.errors.conflict.description",
    },
  },

  successTypes: {
    title: "run.post.success.title",
    description: "run.post.success.description",
  },

  examples: {
    requests: {
      // Create a skill: always use skill-creator
      skillCreator: {
        skill: SKILL_CREATOR_ID,
        prompt:
          "Create a Python code reviewer skill. Personality: direct, zero-fluff. Focuses on correctness and idiomatic Python. Target: professional developers. Model: BRILLIANT.",
      },
      // Simple: just prompt - no pre-calls, default skill
      simple: {
        model: ChatModelId["CLAUDE_HAIKU_4_5"],
        prompt: "Write a 3-sentence summary of what unbottled.ai is.",
        instructions: "Be concise and friendly.",
        maxTurns: 1,
      },
      // Recommended: use a favorite to load skill + model + tools in one shot
      withFavorite: {
        favoriteId: "550e8400-e29b-41d4-a716-446655440000",
        prompt: "Analyse last week's signups and write a brief report.",
        instructions: "Use bullet points. Max 5 items.",
        maxTurns: 1,
      },
      // Use a dedicated skill with custom system prompt
      withSkill: {
        skill: "uuid-of-your-skill",
        prompt: "Analyse last week's signups and write a brief report.",
        instructions: "Use bullet points. Max 5 items.",
        maxTurns: 1,
      },
      // Delegate: fetch data first via preCalls, then summarise
      withPreCall: {
        model: ChatModelId["CLAUDE_HAIKU_4_5"],
        prompt:
          "Summarise the available skills. Which is most suitable for customer support?",
        instructions: "One paragraph max.",
        preCalls: [{ routeId: "agent_skills_GET", args: {} }],
        maxTurns: 1,
      },
      // Agentic: give AI tools and let it reason across multiple turns
      agentic: {
        model: ChatModelId["CLAUDE_SONNET_5"],
        skill: "uuid-of-research-skill",
        prompt:
          "Search for the latest news about AI assistants and write a brief report.",
        availableTools: [{ toolId: "web-search", requiresConfirmation: false }],
        maxTurns: 3,
      },
      // Public bot: exclude memories so the bot doesn't inherit personal context
      publicBot: {
        model: ChatModelId["CLAUDE_HAIKU_4_5"],
        skill: "uuid-of-public-bot-skill",
        prompt: "Answer this forum question concisely.",
        excludeMemories: true,
        maxTurns: 1,
      },
      // Continue an existing thread
      continueThread: {
        model: ChatModelId["CLAUDE_HAIKU_4_5"],
        prompt: "Follow up: what were the key action items from our last run?",
        appendThreadId: "550e8400-e29b-41d4-a716-446655440000",
        maxTurns: 1,
      },
    },
    responses: {
      default: {
        text: "There are 3 skills available: ...",
        threadId: "550e8400-e29b-41d4-a716-446655440000",
        lastAiMessageId: "660e8400-e29b-41d4-a716-446655440001",
        threadTitle: "Agent run 2026-02-23",
        threadCreatedAt: "2026-02-23T12:00:00.000Z",
        promptTokens: 412,
        completionTokens: 87,
        creditCost: 0.3,
        preCallResults: [
          { routeId: "agent_skills_GET", success: true, error: null },
        ],
      },
    },
  },
});

const modelSourceIssue = {
  path: ["skill"],
  message: "headless.errors.missingModelOrSkill",
};

const POST: typeof runPost = {
  ...runPost,
  requestSchema: runPost.requestSchema.refine(
    hasAiRunModelSource,
    modelSourceIssue,
  ),
  formSchema: runPost.formSchema.refine(hasAiRunModelSource, modelSourceIssue),
};

export const endpoints = { POST };

export type AiStreamRunPostRequestInput = typeof POST.types.RequestInput;
export type AiStreamRunPostRequestOutput = typeof POST.types.RequestOutput;
export type AiStreamRunPostResponseInput = typeof POST.types.ResponseInput;
export type AiStreamRunPostResponseOutput = typeof POST.types.ResponseOutput;

export default endpoints;
