/**
 * Whop REST client (raw fetch, no SDK).
 *
 * Docs (read 2026-11-27): https://docs.whop.com/llms.txt, spec
 * https://api.whop.com/api/v1/openapi.json (x-api-version-date 2026-11-25).
 * Every call pins Api-Version-Date so field names stay stable: variants
 * (plan_ ids) instead of plans, account_id instead of company_id, money
 * objects instead of bare numbers.
 */

import "server-only";

import { parseError } from "next-vibe/core/utils/parse-error";
import { z } from "zod";

import { decimalToMinor } from "../../money";
import { getWhopCredentials } from "./config";

export const WHOP_API_VERSION_DATE = "2026-11-25";

/** Money object since 2026-09-02-1; older pins and some fields send numbers. */
export const whopMoneySchema = z.union([
  z.number(),
  z.string(),
  z.object({
    amount: z.union([z.string(), z.number()]),
    currency: z.string().optional(),
    decimals: z.number().optional(),
  }),
]);
export type WhopMoney = z.infer<typeof whopMoneySchema>;

/** Major units (string/number/money object) to minor units (cents). */
export function whopMoneyToMinor(
  value: WhopMoney | null | undefined,
): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "object") {
    return decimalToMinor(value) ?? null;
  }
  return value.decimals === undefined || value.decimals === 2
    ? (decimalToMinor(value.amount) ?? null)
    : null;
}

const metadataSchema = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
  .nullable()
  .optional();

export const whopPaymentSchema = z.object({
  id: z.string(),
  account_id: z.string().nullish(),
  status: z.string().nullable().optional(),
  substatus: z.string().nullable().optional(),
  billing_reason: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
  total: whopMoneySchema.nullable().optional(),
  subtotal: whopMoneySchema.nullable().optional(),
  surcharge: whopMoneySchema.nullable().optional(),
  tax_amount: whopMoneySchema.nullable().optional(),
  refunded_amount: whopMoneySchema.nullable().optional(),
  amount_charged: whopMoneySchema.nullish(),
  presentment_total: whopMoneySchema.nullish(),
  presentment_refunded_amount: whopMoneySchema.nullish(),
  payment_totals: z
    .object({ presentment_total: whopMoneySchema.nullish() })
    .nullish(),
  refundable: z.boolean().optional(),
  paid_at: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  last_payment_attempt_at: z.string().nullish(),
  membership_id: z.string().nullable().optional(),
  variant_id: z.string().nullable().optional(),
  product_id: z.string().nullable().optional(),
  checkout_configuration_id: z.string().nullable().optional(),
  // Latest failed attempt: normalized code ("insufficient_funds",
  // "bank_declined", ...) and Whop's plain-words reason.
  decline_code: z.string().nullable().optional(),
  failure_message: z.string().nullable().optional(),
  // Cardholder details for ID checks and hashed comparison evidence.
  billing_address: z
    .object({
      name: z.string().nullable().optional(),
      country: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  payment_instrument: z
    .object({
      card: z
        .object({
          brand: z.string().nullable().optional(),
          issuer_identification_number: z.string().nullish(),
          last4: z.string().nullable().optional(),
          issuing_country: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  three_ds_verified: z.boolean().nullable().optional(),
  verification_checks: z
    .object({ card_holder_name: z.string().nullable().optional() })
    .nullable()
    .optional(),
  dispute_alerted_at: z.string().nullable().optional(),
  user: z.object({ id: z.string().nullish() }).nullish(),
  metadata: metadataSchema,
});
export type WhopPayment = z.infer<typeof whopPaymentSchema>;

export const whopMembershipSchema = z.object({
  id: z.string(),
  status: z.string(),
  cancel_at_period_end: z.boolean().nullable().optional(),
  current_period_start: z.string().nullable().optional(),
  current_period_end: z.string().nullable().optional(),
  canceled_at: z.string().nullable().optional(),
  // Why the member canceled: category, the account's own option label as
  // the member saw it, and the free-text note.
  cancel_option: z.string().nullable().optional(),
  cancellation_reason: z.string().nullable().optional(),
  feedback_option: z
    .object({ label: z.string().nullable().optional() })
    .nullable()
    .optional(),
  billing_period_days: z.number().nullable().optional(),
  manage_url: z.string().nullable().optional(),
  metadata: metadataSchema,
});
export type WhopMembership = z.infer<typeof whopMembershipSchema>;

export const whopRefundSchema = z.object({
  id: z.string(),
  status: z.string().nullable().optional(),
  // Why Whop refunded: "dispute_alert" = dispute protection refunded on the
  // card issuer's alert. Only GET /refunds/{id} carries it, webhooks do not;
  // the nested payment is often null there.
  reason: z.string().nullable().optional(),
  payment_id: z.string().nullable().optional(),
  payment: z
    .object({
      id: z.string(),
      dispute_alerted_at: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  amount: whopMoneySchema.nullable().optional(),
  presentment_amount: whopMoneySchema.nullish(),
  original_amount: whopMoneySchema.nullish(),
  currency: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  provider_created_at: z.string().nullish(),
  metadata: metadataSchema,
});

export type WhopRefund = z.infer<typeof whopRefundSchema>;

/** Whop refund reason of a dispute-protection refund (issuer alert). */
export const WHOP_DISPUTE_ALERT_REASON = "dispute_alert";

export const whopDisputeSchema = z.object({
  id: z.string(),
  status: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
  amount: whopMoneySchema.nullable().optional(),
  created_at: z.string().nullable().optional(),
  payment: z
    .object({ id: z.string(), amount: z.number().nullable().optional() })
    .nullable()
    .optional(),
});

export const whopCheckoutConfigurationSchema = z.object({
  id: z.string(),
  purchase_url: z.string(),
  metadata: metadataSchema,
  variant: z.object({ id: z.string() }).nullable().optional(),
});

export const whopProductSchema = z.object({
  id: z.string(),
  title: z.string(),
  headline: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  metadata: metadataSchema,
});
export type WhopProduct = z.infer<typeof whopProductSchema>;

export const whopVariantSchema = z.object({
  id: z.string(),
  adaptive_pricing_enabled: z.boolean().optional(),
  product: z.object({ id: z.string() }).nullable().optional(),
  billing_type: z.string().nullable().optional(),
  billing_period: z.number().nullable().optional(),
  initial_price: whopMoneySchema.nullable().optional(),
  renewal_price: whopMoneySchema.nullable().optional(),
  currency: z.string().nullable().optional(),
  visibility: z.string().nullable().optional(),
  purchase_url: z.string().nullable().optional(),
  metadata: metadataSchema,
});
export type WhopVariant = z.infer<typeof whopVariantSchema>;

export function whopListSchema<T extends z.ZodType>(
  item: T,
): z.ZodObject<{
  data: z.ZodArray<T>;
  page_info: z.ZodOptional<
    z.ZodObject<{
      end_cursor: z.ZodOptional<z.ZodNullable<z.ZodString>>;
      has_next_page: z.ZodOptional<z.ZodBoolean>;
    }>
  >;
}> {
  return z.object({
    data: z.array(item),
    page_info: z
      .object({
        end_cursor: z.string().nullable().optional(),
        has_next_page: z.boolean().optional(),
      })
      .optional(),
  });
}

export type WhopResult<T> = (
  | { ok: true; data: T }
  | { ok: false; status: number; message: string }
) & { remoteRequestId?: string };

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * One Whop API call, parsed with `schema`. Never throws. POSTs carry an
 * Idempotency-Key when given (Whop replays the stored response for 24 h).
 */
export async function whopRequest<T extends z.ZodType>(params: {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  schema: T;
  body?: { [key: string]: JsonValue };
  query?: Record<string, string>;
  idempotencyKey?: string;
}): Promise<WhopResult<z.infer<T>>> {
  const { apiKey, baseUrl: base } = getWhopCredentials();
  if (!apiKey) {
    return { ok: false, status: 0, message: "Whop API key missing" };
  }
  const search = params.query
    ? `?${new URLSearchParams(params.query).toString()}`
    : "";
  try {
    // oxlint-disable-next-line restricted/no-raw-fetch -- external API
    const response = await fetch(`${base}${params.path}${search}`, {
      method: params.method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Api-Version-Date": WHOP_API_VERSION_DATE,
        ...(params.body ? { "Content-Type": "application/json" } : {}),
        ...(params.idempotencyKey
          ? { "Idempotency-Key": params.idempotencyKey }
          : {}),
      },
      body: params.body ? JSON.stringify(params.body) : undefined,
    });
    const requestId = response.headers.get("x-request-id");
    const correlation =
      requestId && /^[a-zA-Z0-9._:-]{1,128}$/u.test(requestId)
        ? { remoteRequestId: requestId }
        : {};
    const text = await response.text();
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: text.slice(0, 500),
        ...correlation,
      };
    }
    const parsed = params.schema.safeParse(text ? JSON.parse(text) : {});
    if (!parsed.success) {
      return {
        ok: false,
        status: response.status,
        message: `Unexpected Whop response: ${parsed.error.message.slice(0, 300)}`,
        ...correlation,
      };
    }
    return { ok: true, data: parsed.data, ...correlation };
  } catch (error) {
    return { ok: false, status: 0, message: parseError(error).message };
  }
}

export function getWhopMembership(
  membershipId: string,
): Promise<WhopResult<WhopMembership>> {
  return whopRequest({
    method: "GET",
    path: `/memberships/${encodeURIComponent(membershipId)}`,
    schema: whopMembershipSchema,
  });
}

export function getWhopPayment(
  paymentId: string,
): Promise<WhopResult<WhopPayment>> {
  return whopRequest({
    method: "GET",
    path: `/payments/${encodeURIComponent(paymentId)}`,
    schema: whopPaymentSchema,
  });
}

const whopPaymentPageSchema = z.object({
  data: z.array(whopPaymentSchema),
  page_info: z.object({
    end_cursor: z.string().nullable(),
    has_next_page: z.boolean(),
  }),
});
export type WhopPaymentPage = z.infer<typeof whopPaymentPageSchema>;

export function listWhopPayments(params: {
  accountId: string;
  since: string;
  before: string;
  cursor?: string;
}): Promise<WhopResult<WhopPaymentPage>> {
  return whopRequest({
    method: "GET",
    path: "/payments",
    schema: whopPaymentPageSchema,
    query: {
      account_id: params.accountId,
      created_after: params.since,
      created_before: params.before,
      first: "100",
      ...(params.cursor && { after: params.cursor }),
    },
  });
}

export function getWhopRefund(
  refundId: string,
): Promise<WhopResult<WhopRefund>> {
  return whopRequest({
    method: "GET",
    path: `/refunds/${encodeURIComponent(refundId)}`,
    schema: whopRefundSchema,
  });
}

const whopRefundPageSchema = whopListSchema(whopRefundSchema);

export function listWhopPaymentRefunds(
  paymentId: string,
  after?: string,
): Promise<WhopResult<z.infer<typeof whopRefundPageSchema>>> {
  return whopRequest({
    method: "GET",
    path: "/refunds",
    schema: whopRefundPageSchema,
    query: { payment_id: paymentId, first: "100", ...(after && { after }) },
  });
}

export function refundWhopPayment(
  paymentId: string,
  idempotencyKey: string,
): Promise<WhopResult<WhopPayment>> {
  return whopRequest({
    method: "POST",
    path: `/payments/${encodeURIComponent(paymentId)}/refund`,
    schema: whopPaymentSchema,
    idempotencyKey,
    body: { metadata: { protective_refund_id: idempotencyKey } },
  });
}

const deletedSchema = z.object({ id: z.string(), deleted: z.boolean() });

/**
 * Close a checkout configuration so its purchase URL takes no more payments.
 * Whop checkout links are reusable: one link took 8 card attempts from 8
 * fresh Whop accounts in 30 s and paid twice (2026-12-06). Already gone
 * (404) counts as closed.
 */
export async function deleteWhopCheckoutConfiguration(
  checkoutId: string,
): Promise<WhopResult<true>> {
  const result = await whopRequest({
    method: "DELETE",
    path: `/checkout_configurations/${encodeURIComponent(checkoutId)}`,
    schema: deletedSchema,
  });
  if (result.ok || result.status === 404) {
    return { ok: true, data: true };
  }
  return result;
}

const accountSchema = z.object({ id: z.string() });
let cachedAccountId: { key: string; id: string } | null = null;

/** Account id (biz_...) of the active key: env value, else GET /accounts/me. */
export async function getWhopAccountId(): Promise<WhopResult<string>> {
  const credentials = getWhopCredentials();
  if (credentials.accountId) {
    return { ok: true, data: credentials.accountId };
  }
  const cacheKey = `${credentials.environment}:${credentials.apiKey ?? ""}`;
  if (cachedAccountId?.key === cacheKey) {
    return { ok: true, data: cachedAccountId.id };
  }
  const account = await whopRequest({
    method: "GET",
    path: "/accounts/me",
    schema: accountSchema,
  });
  if (!account.ok) {
    return account;
  }
  cachedAccountId = { key: cacheKey, id: account.data.id };
  return { ok: true, data: account.data.id };
}
