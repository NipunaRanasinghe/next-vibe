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
    default: module.ProtectiveRefundWidget,
  })),
);
const error = { title: "validation", description: "validation" } as const;

const { POST } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path: ["payment", "risk", "protective-refund"],
  aliases: ["protective-refund"],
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
        schema: z.uuid().optional(),
      }),
      paymentIds: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXTAREA,
        label: "payments",
        schema: z.string().trim().min(1).optional(),
      }),
      caseId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.UUID,
        label: "resume",
        schema: z.uuid().optional(),
      }),
      submit: submitButton(scopedTranslation, {
        label: "confirm",
        loadingText: "confirm",
        usage: { request: "data" },
      }),
      refundCaseId: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "case",
        schema: z.uuid(),
      }),
      complete: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "complete",
        schema: z.boolean(),
      }),
      notice: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mailPending",
        schema: z.enum(["sent", "pending", "unconfirmed"]),
      }),
      payments: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "payments",
        schema: z.array(
          z.object({
            paymentId: z.uuid(),
            status: z.string(),
            amountMinor: z.number().int().positive().optional(),
            currency: z
              .string()
              .regex(/^[A-Z]{3}$/u)
              .optional(),
          }),
        ),
      }),
    },
  }),
  errorTypes: {
    [EndpointErrorTypes.UNAUTHORIZED]: error,
    [EndpointErrorTypes.FORBIDDEN]: error,
    [EndpointErrorTypes.NOT_FOUND]: error,
    [EndpointErrorTypes.VALIDATION_FAILED]: error,
    [EndpointErrorTypes.CONFLICT]: error,
    [EndpointErrorTypes.SERVER_ERROR]: error,
    [EndpointErrorTypes.NETWORK_ERROR]: error,
    [EndpointErrorTypes.UNSAVED_CHANGES]: error,
    [EndpointErrorTypes.UNKNOWN_ERROR]: error,
  },
  successTypes: { title: "case", description: "description" },
  examples: {
    requests: {
      account: { userId: "00000000-0000-4000-8000-000000000001" },
      selection: { paymentIds: "00000000-0000-4000-8000-000000000002" },
    },
    responses: {
      complete: {
        refundCaseId: "00000000-0000-4000-8000-000000000003",
        complete: true,
        notice: "sent",
        payments: [
          {
            paymentId: "00000000-0000-4000-8000-000000000002",
            status: "refunded",
            amountMinor: 1250,
            currency: "GBP",
          },
        ],
      },
    },
  },
});

export type ProtectiveRefundRequest = typeof POST.types.RequestOutput;
export type ProtectiveRefundResponse = typeof POST.types.ResponseOutput;

export default { POST };
