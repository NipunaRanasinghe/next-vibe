/**
 * Payment API Endpoint Definition
 * Defines the API endpoints for payment processing
 */

import { translatedValueSchema } from "next-vibe/core/definition/common.schema";
import { createEndpoint } from "next-vibe/core/definition/create-i18n";
import {
  EndpointErrorTypes,
  FieldDataType,
  LayoutType,
  Methods,
  WidgetType,
} from "next-vibe/core/definition/enums";
import { UserRole } from "next-vibe/identity/roles/enum";
import {
  customWidgetObject,
  objectField,
  requestResponseField,
  responseField,
} from "next-vibe/unified-ui/_shared/utils-i18n";
import { z } from "zod";

import {
  CheckoutMode,
  CheckoutModeOptions,
  PaymentMethodType,
  PaymentMethodTypeOptions,
  PaymentProvider,
  PaymentStatus,
} from "./enum";
import { scopedTranslation } from "./i18n";
import { PaymentInfoWidget } from "./payment-info-widget";

/**
 * GET endpoint for retrieving payment information
 */
const { GET } = createEndpoint({
  scopedTranslation,
  method: Methods.GET,
  path: ["payment"],
  title: "get.title" as const,
  titleShort: "get.titleShort" as const,
  description: "get.description" as const,
  icon: "credit-card",
  category: "payments",
  subCategory: "Transactions",
  ui: { readError: "widget" },
  tags: ["tags.payment" as const, "tags.stripe" as const, "tags.info" as const],
  allowedRoles: [UserRole.ADMIN, UserRole.AI_TOOL_OFF] as const,

  fields: customWidgetObject({
    usage: { response: true },
    render: PaymentInfoWidget,
    children: {
      transactions: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "get.response.transactions",
        schema: z.array(
          z.object({
            id: z.uuid(),
            amount: z.string().nullable(),
            currency: z.string().nullable(),
            status: z.enum(PaymentStatus),
            provider: z.enum(PaymentProvider),
            mode: z.enum(CheckoutMode),
            createdAt: z.iso.datetime(),
          }),
        ),
      }),
      mode: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "mode.label",
        schema: z.enum(CheckoutMode).optional(),
      }),
      priceId: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "priceId.label",
        schema: z.string().min(1).optional(),
      }),
      paymentMethodTypes: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "create.paymentMethodTypes.label",
        schema: z.array(z.enum(PaymentMethodType)).optional(),
      }),
      successUrl: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "create.successUrl.label",
        schema: z.url().optional(),
      }),
      cancelUrl: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "create.cancelUrl.label",
        schema: z.url().optional(),
      }),
      customerEmail: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "create.customerEmail.label",
        schema: z.email().optional(),
      }),
      sessionUrl: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "get.response.sessionUrl",
        schema: z.url().optional(),
      }),
      sessionId: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "get.response.sessionId",
        schema: z.string().optional(),
      }),
    },
  }),

  errorTypes: {
    [EndpointErrorTypes.VALIDATION_FAILED]: {
      title: "errors.validation.title" as const,
      description: "errors.validation.description" as const,
    },
    [EndpointErrorTypes.NOT_FOUND]: {
      title: "errors.notFound.title" as const,
      description: "errors.notFound.description" as const,
    },
    [EndpointErrorTypes.UNAUTHORIZED]: {
      title: "errors.unauthorized.title" as const,
      description: "errors.unauthorized.description" as const,
    },
    [EndpointErrorTypes.FORBIDDEN]: {
      title: "errors.forbidden.title" as const,
      description: "errors.forbidden.description" as const,
    },
    [EndpointErrorTypes.SERVER_ERROR]: {
      title: "errors.server.title" as const,
      description: "errors.server.description" as const,
    },
    [EndpointErrorTypes.NETWORK_ERROR]: {
      title: "errors.network.title" as const,
      description: "errors.network.description" as const,
    },
    [EndpointErrorTypes.UNKNOWN_ERROR]: {
      title: "errors.unknown.title" as const,
      description: "errors.unknown.description" as const,
    },
    [EndpointErrorTypes.UNSAVED_CHANGES]: {
      title: "errors.unsavedChanges.title" as const,
      description: "errors.unsavedChanges.description" as const,
    },
    [EndpointErrorTypes.CONFLICT]: {
      title: "errors.conflict.title" as const,
      description: "errors.conflict.description" as const,
    },
  },

  successTypes: {
    title: "success.title" as const,
    description: "success.description" as const,
  },

  examples: {
    responses: {
      default: {
        mode: CheckoutMode.PAYMENT,
        transactions: [
          {
            id: "00000000-0000-4000-8000-000000000001",
            amount: "24.95",
            currency: "EUR",
            status: PaymentStatus.SUCCEEDED,
            provider: PaymentProvider.STRIPE,
            mode: CheckoutMode.PAYMENT,
            createdAt: "2026-01-15T10:30:00.000Z",
          },
        ],
      } as const,
      empty: { transactions: [] } as const,
    } as const,
  },
});

/**
 * POST endpoint for creating payment session
 */
const { POST } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path: ["payment"],
  title: "create.title" as const,
  titleShort: "create.titleShort" as const,
  description: "create.description" as const,
  icon: "shopping-cart",
  category: "payments",
  subCategory: "Transactions",
  tags: [
    "tags.payment" as const,
    "tags.stripe" as const,
    "tags.checkout" as const,
  ],
  allowedRoles: [UserRole.ADMIN, UserRole.AI_TOOL_OFF] as const,

  fields: objectField(scopedTranslation, {
    type: WidgetType.CONTAINER,
    title: "form.title" as const,
    description: "form.description" as const,
    layoutType: LayoutType.GRID,
    columns: 12,
    usage: { request: "data", response: true },
    children: {
      priceId: requestResponseField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "priceId.label" as const,
        description: "priceId.description" as const,
        placeholder: "priceId.placeholder" as const,
        columns: 12,
        schema: z.string().min(1),
      }),
      mode: requestResponseField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.SELECT,
        label: "mode.label" as const,
        description: "mode.description" as const,
        options: CheckoutModeOptions,
        columns: 12,
        schema: z.enum(CheckoutMode),
      }),
      paymentMethodTypes: requestResponseField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.MULTISELECT,
        label: "create.paymentMethodTypes.label" as const,
        description: "create.paymentMethodTypes.description" as const,
        options: PaymentMethodTypeOptions,
        columns: 12,
        schema: z.array(z.enum(PaymentMethodType)).optional(),
      }),
      successUrl: requestResponseField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.URL,
        label: "create.successUrl.label" as const,
        description: "create.successUrl.description" as const,
        placeholder: "create.successUrl.placeholder" as const,
        columns: 6,
        schema: z.string().url().optional(),
      }),
      cancelUrl: requestResponseField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.URL,
        label: "create.cancelUrl.label" as const,
        description: "create.cancelUrl.description" as const,
        placeholder: "create.cancelUrl.placeholder" as const,
        columns: 6,
        schema: z.string().url().optional(),
      }),
      customerEmail: requestResponseField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.EMAIL,
        label: "create.customerEmail.label" as const,
        description: "create.customerEmail.description" as const,
        placeholder: "create.customerEmail.placeholder" as const,
        columns: 12,
        schema: z.email().optional(),
      }),
      sessionUrl: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "get.response.sessionUrl" as const,
        schema: z.string().url(),
      }),
      sessionId: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "get.response.sessionId" as const,
        schema: z.string(),
      }),
      message: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        label: "create.success.message" as const,
        schema: translatedValueSchema,
      }),
    },
  }),

  errorTypes: {
    [EndpointErrorTypes.VALIDATION_FAILED]: {
      title: "errors.validation.title" as const,
      description: "errors.validation.description" as const,
    },
    [EndpointErrorTypes.NOT_FOUND]: {
      title: "errors.notFound.title" as const,
      description: "errors.notFound.description" as const,
    },
    [EndpointErrorTypes.UNAUTHORIZED]: {
      title: "errors.unauthorized.title" as const,
      description: "errors.unauthorized.description" as const,
    },
    [EndpointErrorTypes.FORBIDDEN]: {
      title: "errors.forbidden.title" as const,
      description: "errors.forbidden.description" as const,
    },
    [EndpointErrorTypes.SERVER_ERROR]: {
      title: "errors.server.title" as const,
      description: "errors.server.description" as const,
    },
    [EndpointErrorTypes.NETWORK_ERROR]: {
      title: "errors.network.title" as const,
      description: "errors.network.description" as const,
    },
    [EndpointErrorTypes.UNKNOWN_ERROR]: {
      title: "errors.unknown.title" as const,
      description: "errors.unknown.description" as const,
    },
    [EndpointErrorTypes.UNSAVED_CHANGES]: {
      title: "errors.unsavedChanges.title" as const,
      description: "errors.unsavedChanges.description" as const,
    },
    [EndpointErrorTypes.CONFLICT]: {
      title: "errors.conflict.title" as const,
      description: "errors.conflict.description" as const,
    },
  },

  successTypes: {
    title: "success.title" as const,
    description: "success.description" as const,
  },

  examples: {
    requests: {
      default: {
        priceId: "price_1234567890",
        mode: CheckoutMode.PAYMENT,
        paymentMethodTypes: [PaymentMethodType.CARD, PaymentMethodType.PAYPAL],
        successUrl: "https://example.com/success",
        cancelUrl: "https://example.com/cancel",
        customerEmail: "user@example.com",
      } as const,
      minimal: {
        priceId: "price_1234567890",
        mode: CheckoutMode.PAYMENT,
      } as const,
    },
    responses: {
      default: {
        priceId: "price_1234567890",
        mode: CheckoutMode.PAYMENT,
        paymentMethodTypes: [PaymentMethodType.CARD, PaymentMethodType.PAYPAL],
        successUrl: "https://example.com/success",
        cancelUrl: "https://example.com/cancel",
        customerEmail: "user@example.com",
        sessionUrl: "https://checkout.stripe.com/pay/cs_test_1234567890",
        sessionId: "cs_test_1234567890",
        message: "Payment session created successfully",
      } as const,
      minimal: {
        priceId: "price_1234567890",
        mode: CheckoutMode.PAYMENT,
        sessionUrl: "https://checkout.stripe.com/pay/cs_test_1234567890",
        sessionId: "cs_test_1234567890",
        message: "Payment session created successfully",
      },
    },
  },
});

// Extract types using the new enhanced system
export type PaymentGetRequestInput = typeof GET.types.RequestInput;
export type PaymentGetRequestOutput = typeof GET.types.RequestOutput;
export type PaymentGetResponseInput = typeof GET.types.ResponseInput;
export type PaymentGetResponseOutput = typeof GET.types.ResponseOutput;

export type PaymentPostRequestInput = typeof POST.types.RequestInput;
export type PaymentPostRequestOutput = typeof POST.types.RequestOutput;
export type PaymentPostResponseInput = typeof POST.types.ResponseInput;
export type PaymentPostResponseOutput = typeof POST.types.ResponseOutput;

/**
 * Export definitions
 */
const paymentDefinition = {
  GET,
  POST,
};

export default paymentDefinition;
