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

import { ApiVerificationStatusDB } from "@/api-keys/unlock/enum";

import {
  appealMessageSchema,
  appealPageSchema,
  appealPaymentSchema,
  appealSummarySchema,
  refundAppealErrorTypes,
} from "../definition-shared";
import {
  RefundAppealDecision,
  RefundAppealDecisionDB,
  RefundAppealDecisionOptions,
  RefundAppealStatus,
  RefundAppealStatusDB,
  RefundAppealStatusOptions,
} from "../enum";
import { scopedTranslation } from "../i18n";

const roles = [UserRole.ADMIN, UserRole.MCP_VISIBLE] as const;
const listWidget = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.ReviewRefundAppealsWidget })),
);
const decideWidget = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.DecideRefundAppealWidget })),
);
const path = ["payment", "risk", "appeal", "review"] as const;

const reviewedAppealSchema = appealSummarySchema.extend({
  userId: z.uuid().nullable(),
  deletedUserRef: z.string().nullable().optional(),
  decidedBy: z.uuid().nullable(),
  reviewNote: z.string().nullable(),
});

const exampleAppeal = {
  id: "00000000-0000-4000-8000-000000000002",
  userId: "00000000-0000-4000-8000-000000000003",
  status: RefundAppealStatus.APPROVED,
  createdAt: "2026-01-02T11:00:00.000Z",
  decidedAt: "2026-01-02T12:00:00.000Z",
  decidedBy: "00000000-0000-4000-8000-000000000004",
  reviewNote: "Confirmed that the customer made the purchase.",
};

const { GET } = createEndpoint({
  scopedTranslation,
  method: Methods.GET,
  path,
  aliases: ["payment-risk-appeals"] as const,
  title: "review.title",
  titleShort: "review.title",
  description: "review.description",
  category: "payments",
  subCategory: "Transactions",
  tags: ["tag"],
  icon: "shield",
  allowedRoles: roles,
  options: { formOptions: { autoSubmit: true, persistForm: false } },
  fields: customWidgetObject({
    render: listWidget,
    usage: { request: "data", response: true },
    children: {
      status: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.SELECT,
        label: "fields.status",
        placeholder: "review.allStatuses",
        options: RefundAppealStatusOptions,
        includeInCacheKey: true,
        schema: z.enum(RefundAppealStatusDB).optional(),
      }),
      paymentTransactionId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.UUID,
        label: "fields.transaction",
        includeInCacheKey: true,
        schema: z
          .uuid()
          .or(z.literal(""))
          .optional()
          .transform((value) => value || undefined),
      }),
      page: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.NUMBER,
        label: "fields.page",
        hidden: true,
        includeInCacheKey: true,
        schema: appealPageSchema,
      }),
      appeals: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "review.title",
        schema: z.array(
          reviewedAppealSchema.extend(appealPaymentSchema.shape).extend({
            message: z.string(),
            identityStatus: z.enum(ApiVerificationStatusDB).nullable(),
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
  successTypes: { title: "review.title", description: "review.description" },
  examples: {
    requests: { default: { status: RefundAppealStatus.APPROVED, page: 1 } },
    responses: {
      default: {
        appeals: [
          {
            ...exampleAppeal,
            paymentTransactionId: "00000000-0000-4000-8000-000000000001",
            amount: "20.00",
            currency: "USD",
            paymentCreatedAt: "2026-01-02T10:00:00.000Z",
            message: "I made this purchase and would like a review.",
            identityStatus: null,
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
  aliases: ["payment-risk-appeal-decide"] as const,
  title: "review.decide",
  titleShort: "review.decide",
  description: "review.decideDescription",
  category: "payments",
  subCategory: "Transactions",
  tags: ["tag"],
  icon: "shield",
  allowedRoles: roles,
  ui: { kind: "action", job: "get-paid", scope: "platform" },
  options: {
    formOptions: { persistForm: false },
    mutationOptions: {
      onSuccess: async ({ logger }) => {
        await apiClient.refetchEndpointVariants(GET, logger);
      },
    },
  },
  fields: customWidgetObject({
    render: decideWidget,
    usage: { request: "data", response: true },
    children: {
      appealId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.UUID,
        label: "fields.appealId",
        prefillDisplay: { variant: "card" },
        schema: z.uuid(),
      }),
      decision: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.SELECT,
        label: "fields.decision",
        options: RefundAppealDecisionOptions,
        schema: z.enum(RefundAppealDecisionDB),
      }),
      reviewNote: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXTAREA,
        label: "review.note",
        description: "review.noteHint",
        schema: appealMessageSchema,
      }),
      appeal: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "tag",
        schema: reviewedAppealSchema,
      }),
      back: backButton(scopedTranslation, { usage: { response: true } }),
      submit: submitButton(scopedTranslation, {
        label: "review.save",
        usage: { request: "data" },
      }),
    },
  }),
  errorTypes: refundAppealErrorTypes,
  successTypes: { title: "review.saved", description: "review.saved" },
  examples: {
    requests: {
      default: {
        appealId: exampleAppeal.id,
        decision: RefundAppealDecision.APPROVE,
        reviewNote: exampleAppeal.reviewNote,
      },
    },
    responses: { default: { appeal: exampleAppeal } },
  },
});

const definitions = { GET, POST };
export default definitions;

export type RefundAppealReviewGetRequest = typeof GET.types.RequestOutput;
export type RefundAppealReviewGetResponse = typeof GET.types.ResponseOutput;
export type RefundAppealReviewPostRequest = typeof POST.types.RequestOutput;
export type RefundAppealReviewPostResponse = typeof POST.types.ResponseOutput;
