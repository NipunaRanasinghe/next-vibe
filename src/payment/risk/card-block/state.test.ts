import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { errorResponseSchema } from "next-vibe/core/route/error-response.schema";
import type { ErrorResponseType } from "next-vibe/core/route/response.schema";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import {
  type UserPermissionRoleValue,
  UserRole,
} from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";

import {
  ApiVerificationDecision,
  ApiVerificationKind,
  ApiVerificationStatus,
} from "@/api-keys/unlock/enum";
import { scopedTranslation as apiUnlockTranslation } from "@/api-keys/unlock/i18n";
import type { ApiUnlockRepository as ApiRepository } from "@/api-keys/unlock/repository";
import { scopedTranslation as creditPurchaseTranslation } from "@/credits/purchase/i18n";
import { ProductIds } from "@/products/repository-client";
import { BillingInterval, SubscriptionPlan } from "@/subscription/enum";

import { scopedTranslation as checkoutTranslation } from "../../checkout/i18n";
import { PaymentProvider } from "../../enum";
import { paymentEnv } from "../../env";
import { cardPaymentBlockDecisions } from "./db";
import { scopedTranslation } from "./i18n";
import type { setManualCardPaymentsBlock as SetManualCardPaymentsBlock } from "./repository";
import type * as CardState from "./state";

const pg = new PGlite();
const testDb = drizzle(pg);
const hydrateAccountCardIdentities =
  mock<(userId: string) => Promise<void>>().mockResolvedValue();
void mock.module("next-vibe/database", () => ({ db: testDb }));
void mock.module("../card-identity/resolver", () => ({
  hydrateAccountCardIdentities,
  resolveRelatedCardPaymentAnchors: async (): Promise<{
    userIds: string[];
    deletedUserRefs: string[];
  }> => ({
    userIds: [],
    deletedUserRefs: [],
  }),
}));
void mock.module("@/api-keys/unlock/review-mail", () => ({
  loadCardPaymentDetails: mock(),
  sendDecisionMail: mock<() => Promise<void>>().mockResolvedValue(),
  sendReviewMail: mock(),
}));

let state: typeof CardState;
let setManualCardPaymentsBlock: typeof SetManualCardPaymentsBlock;
let ApiUnlockRepository: typeof ApiRepository;
const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);

beforeAll(async () => {
  state = await import("./state");
  ({ setManualCardPaymentsBlock } = await import("./repository"));
  ({ ApiUnlockRepository } = await import("@/api-keys/unlock/repository"));
  await pg.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY, email text DEFAULT 'buyer@example.test',
      private_name text DEFAULT 'Buyer', locale text DEFAULT 'en-US'
    );
    CREATE TABLE card_payment_block_decisions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_user_ref text,
      actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_actor_user_ref text,
      blocked boolean NOT NULL,
      reason text NOT NULL,
      source_id uuid UNIQUE,
      decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE TABLE api_unlock_verifications (
      id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id),
      kind text NOT NULL, status text NOT NULL, review_mail_id text,
      document_type text, decided_at timestamp, decided_by uuid REFERENCES users(id),
      reject_reason text, updated_at timestamp
    );
  `);
});

afterAll(() => pg.close());

async function account(
  role: typeof UserPermissionRoleValue = UserRole.CUSTOMER,
): Promise<JwtPrivatePayloadType> {
  const id = crypto.randomUUID();
  await pg.query("INSERT INTO users (id) VALUES ($1)", [id]);
  return {
    id,
    isPublic: false as const,
    leadId: crypto.randomUUID(),
    roles: [role],
  };
}

const blockedError = {
  success: false,
  errorType: { errorCode: 403 },
  cardPaymentAccess: { reason: "CARD_PAYMENTS_BLOCKED" },
};

test("the admin sets and clears an audited Whop and Stripe hold, with crypto still allowed", async () => {
  const buyer = await account();
  const admin = await account(UserRole.ADMIN);
  const hold = {
    userId: buyer.id,
    blocked: true,
    reason: "Customer reported card theft",
  };
  const start = await setManualCardPaymentsBlock(hold, admin, logger, t);
  expect(start.success).toBe(true);
  expect(await state.loadCardPaymentsBlock(buyer.id)).toEqual({
    blocked: true,
    reason: hold.reason,
  });
  for (const provider of [PaymentProvider.WHOP, PaymentProvider.STRIPE]) {
    const refusal = await state.checkCardCheckout(
      buyer.id,
      provider,
      defaultLocale,
      logger,
    );
    expect(errorResponseSchema.parse(refusal)).toMatchObject(blockedError);
  }
  const fiat = paymentEnv.NOWPAYMENTS_FIAT_ENABLED;
  try {
    paymentEnv.NOWPAYMENTS_FIAT_ENABLED = "false";
    expect(
      await state.checkCardCheckout(
        buyer.id,
        PaymentProvider.NOWPAYMENTS,
        defaultLocale,
        logger,
      ),
    ).toBeNull();
    paymentEnv.NOWPAYMENTS_FIAT_ENABLED = "true";
    expect(
      await state.checkCardCheckout(
        buyer.id,
        PaymentProvider.NOWPAYMENTS,
        defaultLocale,
        logger,
      ),
    ).toMatchObject(blockedError);
  } finally {
    paymentEnv.NOWPAYMENTS_FIAT_ENABLED = fiat;
  }

  const clear = { ...hold, blocked: false, reason: "Cardholder confirmed" };
  const unauthorized = await setManualCardPaymentsBlock(
    clear,
    buyer,
    logger,
    t,
  );
  expect(unauthorized.success).toBe(false);
  expect((await state.loadCardPaymentsBlock(buyer.id)).blocked).toBe(true);
  const released = await setManualCardPaymentsBlock(clear, admin, logger, t);
  expect(released.success).toBe(true);
  expect(hydrateAccountCardIdentities.mock.calls).toEqual([[buyer.id]]);
  expect(
    await state.checkCardCheckout(
      buyer.id,
      PaymentProvider.WHOP,
      defaultLocale,
      logger,
    ),
  ).toBeNull();

  const audit = await testDb
    .select()
    .from(cardPaymentBlockDecisions)
    .where(eq(cardPaymentBlockDecisions.userId, buyer.id))
    .orderBy(cardPaymentBlockDecisions.decidedAt);
  expect(audit).toMatchObject([
    { blocked: true, actorUserId: admin.id, reason: hold.reason },
    { blocked: false, actorUserId: admin.id, reason: clear.reason },
  ]);
  expect(audit.every((row) => row.decidedAt instanceof Date)).toBe(true);
});

test("subscription and credit-pack entry points return the typed refusal before opening either card provider", async () => {
  const { SubscriptionCheckoutRepository } =
    await import("../../checkout/repository");
  const { CreditPurchaseRepository } =
    await import("@/credits/purchase/repository");
  const buyer = await account();
  await state.setCardPaymentsBlock({
    userId: buyer.id,
    blocked: true,
    reason: state.cardPaymentBlockReasons.protectiveRefund,
    actorUserId: null,
  });
  const { t: checkoutT } = checkoutTranslation.scopedT(defaultLocale);
  const { t: purchaseT } = creditPurchaseTranslation.scopedT(defaultLocale);
  for (const provider of [PaymentProvider.WHOP, PaymentProvider.STRIPE]) {
    expect(
      await SubscriptionCheckoutRepository.createCheckoutSession(
        {
          provider,
          planId: SubscriptionPlan.SUBSCRIPTION,
          billingInterval: BillingInterval.MONTHLY,
        },
        buyer,
        defaultLocale,
        logger,
        checkoutT,
      ),
    ).toMatchObject(blockedError);
    expect(
      await CreditPurchaseRepository.createCheckoutSession(
        { provider, productId: ProductIds.CREDIT_PACK, quantity: 1 },
        buyer.id,
        buyer.leadId,
        defaultLocale,
        logger,
        purchaseT,
      ),
    ).toMatchObject(blockedError);
  }
});

test("an approved identity check clears an older hold and replaying the same case preserves the clear", async () => {
  const buyer = await account();
  const reviewer = await account(UserRole.ADMIN);
  const sourceId = crypto.randomUUID();
  const hold = {
    userId: buyer.id,
    blocked: true,
    reason: state.cardPaymentBlockReasons.protectiveRefund,
    actorUserId: null,
    sourceId,
  };
  const firstWrite = await state.setCardPaymentsBlock(hold);
  const verificationId = crypto.randomUUID();
  await pg.query(
    "INSERT INTO api_unlock_verifications (id, user_id, kind, status) VALUES ($1, $2, $3, $4)",
    [
      verificationId,
      buyer.id,
      ApiVerificationKind.ID_CHECK,
      ApiVerificationStatus.PENDING,
    ],
  );
  const { t: apiT } = apiUnlockTranslation.scopedT(defaultLocale);
  const approved = await ApiUnlockRepository.decide(
    reviewer,
    { verificationId, decision: ApiVerificationDecision.APPROVE },
    logger,
    undefined,
    apiT,
  );
  expect(approved).toMatchObject({
    success: true,
    data: { status: ApiVerificationStatus.APPROVED },
  });
  expect(await state.setCardPaymentsBlock(hold)).toEqual(firstWrite);
  expect(await state.loadCardPaymentsBlock(buyer.id)).toEqual({
    blocked: false,
  });
  expect(
    await testDb
      .select()
      .from(cardPaymentBlockDecisions)
      .where(eq(cardPaymentBlockDecisions.sourceId, verificationId)),
  ).toMatchObject([
    {
      userId: buyer.id,
      actorUserId: reviewer.id,
      blocked: false,
      reason: state.cardPaymentBlockReasons.identityApproval,
    },
  ]);
});

test("an approval written after a newer hold cannot clear that hold or an equal-time hold", async () => {
  const buyer = await account();
  const reviewer = await account(UserRole.ADMIN);
  const decidedAt = new Date("2026-12-13T17:00:00Z");
  const approval = {
    userId: buyer.id,
    blocked: false,
    reason: state.cardPaymentBlockReasons.identityApproval,
    actorUserId: reviewer.id,
  };
  await state.setCardPaymentsBlock({
    ...approval,
    blocked: true,
    reason: "New hold",
    decidedAt,
  });
  for (const time of [new Date(decidedAt.getTime() - 1), decidedAt]) {
    await state.setCardPaymentsBlock({ ...approval, decidedAt: time });
    expect(await state.loadCardPaymentsBlock(buyer.id)).toEqual({
      blocked: true,
      reason: "New hold",
    });
  }
});

test("related anchors respect clears on either account and preserve deleted-account holds", async () => {
  const buyer = await account();
  const anchor = await account();
  const deletedUserRef = "a".repeat(64);
  const testNow = new Date("2026-12-13T17:00:00Z");
  const hold = {
    userId: anchor.id,
    blocked: true,
    reason: "Case confirmed",
    actorUserId: null,
    decidedAt: testNow,
  };
  const resolve: CardState.ResolveRelatedCardPaymentAnchors = async () => ({
    userIds: [anchor.id],
    deletedUserRefs: [deletedUserRef],
  });
  const check = (): Promise<ErrorResponseType | null> =>
    state.checkCardCheckout(
      buyer.id,
      PaymentProvider.WHOP,
      defaultLocale,
      logger,
      resolve,
    );
  await state.setCardPaymentsBlock(hold);
  expect(await check()).toMatchObject(blockedError);

  await state.setCardPaymentsBlock({
    ...hold,
    userId: buyer.id,
    blocked: false,
    decidedAt: new Date(testNow.getTime() + 1),
  });
  expect(await check()).toBeNull();

  await state.setCardPaymentsBlock({
    ...hold,
    decidedAt: new Date(testNow.getTime() + 2),
  });
  expect(await check()).toMatchObject(blockedError);

  await testDb
    .update(cardPaymentBlockDecisions)
    .set({ userId: null, deletedUserRef })
    .where(eq(cardPaymentBlockDecisions.userId, anchor.id));
  expect(await check()).toMatchObject(blockedError);

  const cleared = await account();
  await state.setCardPaymentsBlock({ ...hold, userId: cleared.id });
  await state.setCardPaymentsBlock({
    ...hold,
    userId: cleared.id,
    blocked: false,
    decidedAt: new Date(testNow.getTime() + 1),
  });
  expect(
    await state.findBlockedCardPaymentAnchors({ userIds: [cleared.id] }),
  ).toEqual([]);
});
