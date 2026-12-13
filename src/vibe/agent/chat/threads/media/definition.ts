import { dateSchema } from "next-vibe/core/definition/common.schema";
import { createEndpoint } from "next-vibe/core/definition/create-i18n";
import {
  EndpointErrorTypes,
  FieldDataType,
  Methods,
  WidgetType,
} from "next-vibe/core/definition/enums";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { UserRole } from "next-vibe/identity/roles/enum";
import { Platform } from "next-vibe/platforms/platforms";
import { lazyWidget } from "next-vibe/unified-ui/_shared/lazy-widget";
import { customWidgetObject } from "next-vibe/unified-ui/_shared/utils";
import {
  objectField,
  requestField,
  responseArrayField,
  responseField,
} from "next-vibe/unified-ui/_shared/utils-i18n";
import { z } from "zod";

import { THREAD_MEDIA_LIST_ALIAS, THREAD_MEDIA_MAX_LIMIT } from "./constants";
import { ThreadMediaType, ThreadMediaTypeOptions } from "./enum";
import { scopedTranslation } from "./i18n";

const ThreadMediaWidget = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.ThreadMediaWidget })),
);
const readers = [UserRole.PUBLIC, UserRole.CUSTOMER, UserRole.ADMIN] as const;

const { GET } = createEndpoint({
  scopedTranslation,
  method: Methods.GET,
  path: ["vibe", "agent", "chat", "threads", "media"],
  aliases: [THREAD_MEDIA_LIST_ALIAS] as const,
  allowedRoles: readers,
  defaultAiPinned: readers,
  title: "title",
  titleShort: "title",
  description: "description",
  category: "ai",
  subCategory: "threadsManagement",
  icon: "image",
  tags: ["title"],
  options: {
    autoFetchRequires: ["threadId"],
    formOptions: { autoSubmit: true },
  },
  useClientRoute: ({ data }) => data.rootFolderId === DefaultFolderId.INCOGNITO,
  fields: customWidgetObject({
    render: ThreadMediaWidget,
    usage: { request: "data", response: true } as const,
    children: {
      // Optional for the AI too: empty = the chat it runs in (route fallback),
      // another id lists that thread after the same read check as its messages.
      threadId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "threadId",
        description: "threadIdDescription",
        schema: z.uuid().optional(),
        includeInCacheKey: true,
      }),
      type: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.SELECT,
        label: "type",
        options: ThreadMediaTypeOptions,
        schema: z.enum(ThreadMediaType).optional(),
        includeInCacheKey: true,
      }),
      cursor: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "cursor",
        schema: z.uuid().optional(),
        includeInCacheKey: true,
      }),
      limit: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.NUMBER,
        label: "limit",
        schema: z.coerce
          .number<number>()
          .int()
          .min(1)
          .max(THREAD_MEDIA_MAX_LIMIT)
          .optional(),
        includeInCacheKey: true,
      }),
      rootFolderId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "rootFolderId",
        schema: z.enum(DefaultFolderId).optional(),
        hidden: true,
        hiddenForPlatforms: [Platform.AI],
        serverDefault: (ctx) => ctx.toolExecutionContext.rootFolderId,
        includeInCacheKey: true,
      }),
      items: responseArrayField(scopedTranslation, {
        type: WidgetType.CONTAINER,
        child: objectField(scopedTranslation, {
          type: WidgetType.CONTAINER,
          usage: { response: true },
          children: {
            type: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "type",
              schema: z.enum(ThreadMediaType),
            }),
            url: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "url",
              schema: z.string(),
            }),
            model: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "model",
              schema: z.string().nullable(),
            }),
            promptSummary: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "promptSummary",
              schema: z.string(),
            }),
            messageId: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "messageId",
              schema: z.uuid(),
            }),
            createdAt: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "createdAt",
              schema: dateSchema,
            }),
            credits: responseField(scopedTranslation, {
              type: WidgetType.TEXT,
              label: "credits",
              schema: z.number().nullable(),
            }),
          },
        }),
      }),
      nextCursor: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "cursor",
        schema: z.uuid().nullable(),
      }),
    },
  }),
  successTypes: { title: "success", description: "success" },
  errorTypes: {
    [EndpointErrorTypes.VALIDATION_FAILED]: {
      title: "validation",
      description: "validation",
    },
    [EndpointErrorTypes.UNAUTHORIZED]: {
      title: "unauthorized",
      description: "unauthorized",
    },
    [EndpointErrorTypes.FORBIDDEN]: {
      title: "forbidden",
      description: "forbidden",
    },
    [EndpointErrorTypes.NOT_FOUND]: {
      title: "notFound",
      description: "notFound",
    },
    [EndpointErrorTypes.SERVER_ERROR]: {
      title: "server",
      description: "server",
    },
    [EndpointErrorTypes.NETWORK_ERROR]: {
      title: "network",
      description: "network",
    },
    [EndpointErrorTypes.UNKNOWN_ERROR]: {
      title: "server",
      description: "server",
    },
    [EndpointErrorTypes.CONFLICT]: {
      title: "validation",
      description: "validation",
    },
    [EndpointErrorTypes.UNSAVED_CHANGES]: {
      title: "validation",
      description: "validation",
    },
  },
  examples: {
    requests: {
      images: {
        threadId: "550e8400-e29b-41d4-a716-446655440000",
        type: ThreadMediaType.IMAGE,
      },
    },
    responses: {
      images: {
        items: [
          {
            type: ThreadMediaType.IMAGE,
            url: "https://example.com/lighthouse.png",
            model: "z-image-base",
            promptSummary: "Lighthouse in a winter storm",
            messageId: "550e8400-e29b-41d4-a716-446655440001",
            createdAt: "2026-12-01T10:00:00.000Z",
            credits: 0.7,
          },
        ],
        nextCursor: null,
      },
    },
  },
});

export type ThreadMediaRequest = typeof GET.types.RequestOutput;
export type ThreadMediaResponse = typeof GET.types.ResponseOutput;
export type ThreadMediaItem = ThreadMediaResponse["items"][number];

export default { GET } as const;
