import { createEndpoint } from "next-vibe/core/definition/create-i18n";
import {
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
import { apiClient } from "next-vibe/unified-ui/hooks/store";
import { z } from "zod";

import {
  appealMessageSchema,
  appealPageSchema,
  appealPaymentSchema,
  appealSummarySchema,
  refundAppealErrorTypes,
} from "./definition-shared";
import { RefundAppealStatus } from "./enum";
import { scopedTranslation } from "./i18n";

const roles = [
  UserRole.CUSTOMER,
  UserRole.ADMIN,
  UserRole.AI_TOOL_OFF,
] as const;
const listWidget = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.CustomerRefundAppealsWidget })),
);
const submitWidget = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.SubmitRefundAppealWidget })),
);
const path = ["payment", "risk", "appeal"] as const;
const exampleTransactionId = "00000000-0000-4000-8000-000000000001";

const { GET } = createEndpoint({
  scopedTranslation,
  method: Methods.GET,
  path,
  aliases: ["my-protective-refund-appeals"] as const,
  title: "customer.title",
  titleShort: "customer.title",
  description: "customer.description",
  category: "account",
  tags: ["tag"],
  icon: "shield",
  allowedRoles: roles,
  options: { formOptions: { autoSubmit: true, persistForm: false } },
  fields: customWidgetObject({
    render: listWidget,
    usage: { request: "data", response: true },
    children: {
      page: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.NUMBER,
        label: "fields.page",
        hidden: true,
        includeInCacheKey: true,
        schema: appealPageSchema,
      }),
      payments: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "customer.title",
        schema: z.array(
          appealPaymentSchema.extend({
            appeal: appealSummarySchema.nullable(),
          }),
        ),
      }),
      currentPage: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "fields.page",
        schema: z.number(),
      }),
      hasMore: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "fields.more",
        schema: z.boolean(),
      }),
    },
  }),
  errorTypes: refundAppealErrorTypes,
  successTypes: {
    title: "customer.title",
    description: "customer.description",
  },
  examples: {
    requests: { default: { page: 1 } },
    responses: {
      default: {
        payments: [
          {
            paymentTransactionId: exampleTransactionId,
            amount: "20.00",
            currency: "USD",
            paymentCreatedAt: "2026-01-02T10:00:00.000Z",
            appeal: null,
          },
        ],
        currentPage: 1,
        hasMore: false,
      },
    },
  },
});

const { POST } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path,
  aliases: ["appeal-protective-refund"] as const,
  title: "submit.title",
  titleShort: "submit.title",
  description: "submit.description",
  category: "account",
  tags: ["tag"],
  icon: "shield",
  allowedRoles: roles,
  options: {
    formOptions: { persistForm: false },
    mutationOptions: {
      onSuccess: async ({ logger }) => {
        await apiClient.refetchEndpointVariants(GET, logger);
      },
    },
  },
  fields: customWidgetObject({
    render: submitWidget,
    usage: { request: "data", response: true },
    children: {
      paymentTransactionId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.UUID,
        label: "fields.transaction",
        prefillDisplay: { variant: "card" },
        schema: z.uuid(),
      }),
      message: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXTAREA,
        label: "submit.message",
        description: "submit.description",
        schema: appealMessageSchema,
      }),
      appeal: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "tag",
        schema: appealSummarySchema,
      }),
      back: backButton(scopedTranslation, { usage: { response: true } }),
      submit: submitButton(scopedTranslation, {
        label: "submit.send",
        usage: { request: "data" },
      }),
    },
  }),
  errorTypes: refundAppealErrorTypes,
  successTypes: { title: "submit.done", description: "submit.done" },
  examples: {
    requests: {
      default: {
        paymentTransactionId: exampleTransactionId,
        message: "I made this purchase and would like a review.",
      },
    },
    responses: {
      default: {
        appeal: {
          id: "00000000-0000-4000-8000-000000000002",
          status: RefundAppealStatus.PENDING,
          createdAt: "2026-01-02T11:00:00.000Z",
          decidedAt: null,
        },
      },
    },
  },
});

const definitions = { GET, POST };
export default definitions;

export type CustomerRefundAppealsGetRequest = typeof GET.types.RequestOutput;
export type CustomerRefundAppealsGetResponse = typeof GET.types.ResponseOutput;
export type RefundAppealPostRequest = typeof POST.types.RequestOutput;
export type RefundAppealPostResponse = typeof POST.types.ResponseOutput;
