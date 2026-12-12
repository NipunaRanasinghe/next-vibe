/**
 * Video Concat API Route Definition
 * Joins several of the caller's own video clips into one MP4 file.
 */

import { createEndpoint } from "next-vibe/core/definition/create-i18n";
import {
  EndpointErrorTypes,
  FieldDataType,
  Methods,
  WidgetType,
} from "next-vibe/core/definition/enums";
import { UserRole } from "next-vibe/identity/roles/enum";
import { lazyWidget } from "next-vibe/unified-ui/_shared/lazy-widget";
import { customWidgetObject } from "next-vibe/unified-ui/_shared/utils";
import {
  backButton,
  requestField,
  responseField,
  submitButton,
} from "next-vibe/unified-ui/_shared/utils-i18n";
import { z } from "zod";

import { mediaUrlSchema } from "../chat/storage/storage-url";
import { VIDEO_CONCAT_ALIAS, VIDEO_CONCAT_MAX_CLIPS } from "./constants";
import { scopedTranslation } from "./i18n";

const VideoConcatContainer = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.VideoConcatContainer })),
);

const { POST } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path: ["vibe", "agent", "video-concat"],
  aliases: [VIDEO_CONCAT_ALIAS, "video-concat"],
  allowedRoles: [UserRole.ADMIN, UserRole.CUSTOMER, UserRole.PUBLIC],

  title: "post.title",
  titleShort: "post.titleShort",
  description: "post.description",
  timeoutMs: 0,
  icon: "film",
  category: "ai",
  subCategory: "Generation",
  ui: { scope: "self" },
  tags: ["tags.video", "tags.concat", "tags.ai"],
  dynamicTitle: ({ request }) => {
    const count = request?.videoUrls?.length;
    if (!count) {
      return undefined;
    }
    return {
      message: "post.dynamicTitle" as const,
      messageParams: { count: String(count) },
    };
  },

  defaultExpanded: true,

  fields: customWidgetObject({
    render: VideoConcatContainer,
    usage: { request: "data", response: true } as const,
    children: {
      // === REQUEST FIELDS ===
      videoUrls: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT_ARRAY,
        label: "post.videoUrls.label",
        description: "post.videoUrls.description",
        placeholder: "post.videoUrls.placeholder",
        columns: 12,
        schema: z.array(mediaUrlSchema).min(1).max(VIDEO_CONCAT_MAX_CLIPS),
      }),
      reencode: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.BOOLEAN,
        label: "post.reencode.label",
        description: "post.reencode.description",
        schema: z.boolean().optional(),
      }),
      crf: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.NUMBER,
        label: "post.crf.label",
        description: "post.crf.description",
        schema: z.number().int().min(0).max(51).optional(),
      }),
      backButton: backButton(scopedTranslation, {
        label: "post.backButton.label" as const,
        icon: "arrow-left",
        variant: "outline",
        usage: { request: "data" },
      }),
      submitButton: submitButton(scopedTranslation, {
        label: "post.submitButton.label" as const,
        loadingText: "post.submitButton.loadingText" as const,
        icon: "film",
        variant: "primary",
        className: "w-full",
        usage: { request: "data" },
      }),

      // === RESPONSE FIELDS ===
      videoUrl: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "post.response.videoUrl",
        schema: z.string(),
      }),
      durationSeconds: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "post.response.durationSeconds",
        schema: z.number(),
      }),
      clipCount: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "post.response.clipCount",
        schema: z.number(),
      }),
      reencoded: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "post.response.reencoded",
        schema: z.boolean(),
      }),
    },
  }),

  errorTypes: {
    [EndpointErrorTypes.VALIDATION_FAILED]: {
      title: "post.errors.validation_failed.title",
      description: "post.errors.validation_failed.description",
    },
    [EndpointErrorTypes.NETWORK_ERROR]: {
      title: "post.errors.network_error.title",
      description: "post.errors.network_error.description",
    },
    [EndpointErrorTypes.UNAUTHORIZED]: {
      title: "post.errors.unauthorized.title",
      description: "post.errors.unauthorized.description",
    },
    [EndpointErrorTypes.FORBIDDEN]: {
      title: "post.errors.forbidden.title",
      description: "post.errors.forbidden.description",
    },
    [EndpointErrorTypes.NOT_FOUND]: {
      title: "post.errors.not_found.title",
      description: "post.errors.not_found.description",
    },
    [EndpointErrorTypes.SERVER_ERROR]: {
      title: "post.errors.server_error.title",
      description: "post.errors.server_error.description",
    },
    [EndpointErrorTypes.UNKNOWN_ERROR]: {
      title: "post.errors.unknown_error.title",
      description: "post.errors.unknown_error.description",
    },
    [EndpointErrorTypes.UNSAVED_CHANGES]: {
      title: "post.errors.unsaved_changes.title",
      description: "post.errors.unsaved_changes.description",
    },
    [EndpointErrorTypes.CONFLICT]: {
      title: "post.errors.conflict.title",
      description: "post.errors.conflict.description",
    },
  },

  successTypes: {
    title: "post.success.title",
    description: "post.success.description",
  },

  examples: {
    requests: {
      default: {
        videoUrls: [
          "/api/en-GLOBAL/vibe/agent/chat/threads/files/7d3c1e6a-1b2f-4c55-9a0e-2f4b8c1d9e70/scene-1.mp4",
          "/api/en-GLOBAL/vibe/agent/chat/threads/files/7d3c1e6a-1b2f-4c55-9a0e-2f4b8c1d9e70/scene-2.mp4",
        ],
      },
    },
    responses: {
      default: {
        videoUrl:
          "/api/en-GLOBAL/vibe/agent/chat/threads/files/7d3c1e6a-1b2f-4c55-9a0e-2f4b8c1d9e70/joined-video.mp4",
        durationSeconds: 16.1,
        clipCount: 2,
        reencoded: false,
      },
    },
  },
});

export type VideoConcatPostRequestInput = typeof POST.types.RequestInput;
export type VideoConcatPostRequestOutput = typeof POST.types.RequestOutput;
export type VideoConcatPostResponseInput = typeof POST.types.ResponseInput;
export type VideoConcatPostResponseOutput = typeof POST.types.ResponseOutput;

const definitions = {
  POST,
} as const;
export default definitions;
