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
    default: module.CardPaymentBlockWidget,
  })),
);

const { POST } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path: ["payment", "risk", "card-block"],
  aliases: ["set-card-payments-blocked"] as const,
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
      blocked: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.BOOLEAN,
        label: "block",
        schema: z.boolean(),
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
        schema: z.uuid(),
      }),
      cardPaymentsBlocked: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "state",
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
  successTypes: { title: "saved", description: "saved" },
  examples: {
    requests: {
      default: {
        userId: "00000000-0000-4000-8000-000000000001",
        blocked: true,
        reason: "Confirmed unauthorized card payment.",
      },
    },
    responses: {
      default: {
        auditId: "00000000-0000-4000-8000-000000000002",
        cardPaymentsBlocked: true,
      },
    },
  },
});

export type CardPaymentBlockRequest = typeof POST.types.RequestOutput;
export type CardPaymentBlockResponse = typeof POST.types.ResponseOutput;
export default { POST };
