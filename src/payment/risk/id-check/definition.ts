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
  requestField,
  responseField,
  submitButton,
} from "next-vibe/unified-ui/_shared/utils-i18n";
import { z } from "zod";

import { scopedTranslation } from "./i18n";

const widget = lazyWidget(() =>
  import("./widget").then((module) => ({
    default: module.PaymentRiskIdCheckWidget,
  })),
);

const { POST } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path: ["payment", "risk", "id-check"],
  aliases: ["require-api-id-check"] as const,
  title: "title",
  titleShort: "title",
  description: "description",
  category: "payments",
  subCategory: "Providers",
  icon: "shield",
  tags: ["title"],
  allowedRoles: [UserRole.ADMIN, UserRole.MCP_VISIBLE],
  ui: { kind: "action", job: "get-paid", scope: "platform" },
  options: { formOptions: { persistForm: false } },
  fields: customWidgetObject({
    render: widget,
    usage: { request: "data", response: true },
    children: {
      userId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.UUID,
        label: "account",
        schema: z.uuid(),
      }),
      required: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.BOOLEAN,
        label: "require",
        description: "releaseHint",
        schema: z.boolean().default(true),
      }),
      reason: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXTAREA,
        label: "reason",
        schema: z.string().trim().min(1).max(500),
      }),
      submit: submitButton(scopedTranslation, {
        label: "save",
        loadingText: "save",
        usage: { request: "data" },
      }),
      auditId: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "audit",
        schema: z.uuid().nullable(),
      }),
      manualRequired: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "require",
        schema: z.boolean(),
      }),
      changed: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.boolean(),
      }),
    },
  }),
  errorTypes: {
    [EndpointErrorTypes.UNAUTHORIZED]: {
      title: "errors.forbidden",
      description: "errors.forbidden",
    },
    [EndpointErrorTypes.FORBIDDEN]: {
      title: "errors.forbidden",
      description: "errors.forbidden",
    },
    [EndpointErrorTypes.NOT_FOUND]: {
      title: "errors.missing",
      description: "errors.missing",
    },
    [EndpointErrorTypes.VALIDATION_FAILED]: {
      title: "errors.validation",
      description: "errors.validation",
    },
    [EndpointErrorTypes.CONFLICT]: {
      title: "errors.failed",
      description: "errors.failed",
    },
    [EndpointErrorTypes.SERVER_ERROR]: {
      title: "errors.failed",
      description: "errors.failed",
    },
    [EndpointErrorTypes.NETWORK_ERROR]: {
      title: "errors.failed",
      description: "errors.failed",
    },
    [EndpointErrorTypes.UNSAVED_CHANGES]: {
      title: "errors.validation",
      description: "errors.validation",
    },
    [EndpointErrorTypes.UNKNOWN_ERROR]: {
      title: "errors.failed",
      description: "errors.failed",
    },
  },
  successTypes: { title: "save", description: "description" },
  examples: {
    requests: {
      default: {
        userId: "00000000-0000-4000-8000-000000000001",
        required: true,
        reason: "Reviewed card payment. Identity check required.",
      },
    },
    responses: {
      default: {
        auditId: "00000000-0000-4000-8000-000000000002",
        manualRequired: true,
        changed: true,
      },
    },
  },
});

export type IdCheckRequest = typeof POST.types.RequestOutput;
export type IdCheckResponse = typeof POST.types.ResponseOutput;
export default { POST };
