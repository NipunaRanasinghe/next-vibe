import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";

import { apiUnlockVerifications } from "@/api-keys/unlock/db";
import {
  ApiVerificationKind,
  ApiVerificationStatus,
} from "@/api-keys/unlock/enum";
import { paymentTransactions } from "@/payment/db";
import { PaymentStatus } from "@/payment/enum";
import { cardPaymentBlockDecisions } from "@/payment/risk/card-block/db";
import { paymentRiskAssessments } from "@/payment/risk/db";
import {
  PaymentRiskAction,
  type PaymentRiskActionValue,
  PaymentRiskLevel,
} from "@/payment/risk/enum";

import type * as CardBlock from "../card-block/state";
import { paymentRiskAppeals } from "./db";
import { RefundAppealDecision, RefundAppealStatus } from "./enum";
import { scopedTranslation } from "./i18n";
import type { RefundAppealRepository as CustomerRepository } from "./repository";
import type { RefundAppealReviewRepository as ReviewRepository } from "./review/repository";

const pg = new PGlite();
const testDb = drizzle(pg);
void mock.module("next-vibe/database", () => ({ db: testDb }));

let RefundAppealRepository: typeof CustomerRepository;
let RefundAppealReviewRepository: typeof ReviewRepository;
let cardBlock: typeof CardBlock;

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);

beforeAll(async () => {
  ({ RefundAppealRepository } = await import("./repository"));
  ({ RefundAppealReviewRepository } = await import("./review/repository"));
  cardBlock = await import("../card-block/state");
  await pg.exec(`
    CREATE TABLE users (id uuid PRIMARY KEY);
    CREATE TABLE payment_transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id),
      amount numeric(10, 2), currency text, status text, created_at timestamp DEFAULT now()
    );
    CREATE TABLE payment_risk_assessments (
      payment_transaction_id uuid PRIMARY KEY REFERENCES payment_transactions(id),
      level text, action text, score integer, signals jsonb, attempt_activity jsonb, rules_version integer,
      assessed_at timestamp DEFAULT now()
    );
    CREATE TABLE payment_risk_appeals (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      payment_transaction_id uuid UNIQUE NOT NULL REFERENCES payment_transactions(id),
      user_id uuid REFERENCES users(id) ON DELETE SET NULL, deleted_user_ref text,
      status text NOT NULL DEFAULT 'status.pending',
      message text NOT NULL, review_note text, decided_by uuid REFERENCES users(id),
      decided_at timestamp, created_at timestamp NOT NULL DEFAULT now(),
      CHECK (decided_by <> user_id)
    );
    CREATE TABLE api_unlock_verifications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id),
      kind text, status text, created_at timestamp DEFAULT now()
    );
    CREATE TABLE card_payment_block_decisions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_user_ref text,
      actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      deleted_actor_user_ref text,
      blocked boolean NOT NULL, reason text NOT NULL, source_id uuid UNIQUE,
      decided_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
  `);
});
afterAll(() => pg.close());

test("an approved protective refund appeal clears the account and audits the reviewer", async () => {
  const buyer = await account(UserRole.CUSTOMER);
  const reviewer = await account(UserRole.ADMIN);
  const transaction = await payment(buyer.id, PaymentRiskAction.REFUNDED);
  await cardBlock.setCardPaymentsBlock({
    userId: buyer.id,
    blocked: true,
    reason: cardBlock.cardPaymentBlockReasons.protectiveRefund,
    actorUserId: null,
  });
  const submitted = await submit(buyer, transaction);
  expect(submitted.success).toBe(true);
  if (!submitted.success) {
    return;
  }
  const appealId = submitted.data.appeal.id;
  const approved = await RefundAppealReviewRepository.decide(
    reviewer,
    {
      appealId,
      decision: RefundAppealDecision.APPROVE,
      reviewNote: "Confirmed by buyer.",
    },
    logger,
    t,
  );
  expect(approved.success).toBe(true);
  expect(await cardBlock.loadCardPaymentsBlock(buyer.id)).toEqual({
    blocked: false,
  });
  expect(
    await testDb
      .select({
        blocked: cardPaymentBlockDecisions.blocked,
        reason: cardPaymentBlockDecisions.reason,
        actorUserId: cardPaymentBlockDecisions.actorUserId,
      })
      .from(cardPaymentBlockDecisions)
      .where(eq(cardPaymentBlockDecisions.sourceId, appealId)),
  ).toEqual([
    {
      blocked: false,
      reason: cardBlock.cardPaymentBlockReasons.refundAppealApproval,
      actorUserId: reviewer.id,
    },
  ]);
});

async function account(
  role: typeof UserRole.CUSTOMER | typeof UserRole.ADMIN,
): Promise<JwtPrivatePayloadType> {
  const id = crypto.randomUUID();
  await pg.query("INSERT INTO users (id) VALUES ($1)", [id]);
  return { id, isPublic: false, leadId: crypto.randomUUID(), roles: [role] };
}

async function payment(
  userId: string,
  action: typeof PaymentRiskActionValue,
): Promise<string> {
  const paymentTransactionId = crypto.randomUUID();
  await pg.query(
    "INSERT INTO payment_transactions (id, user_id, amount, currency, status) VALUES ($1, $2, 20, 'USD', $3)",
    [paymentTransactionId, userId, PaymentStatus.REFUNDED],
  );
  await testDb.insert(paymentRiskAssessments).values({
    paymentTransactionId,
    action,
    score: 90,
    level: PaymentRiskLevel.CLEAR,
    signals: [],
    rulesVersion: 1,
  });
  return paymentTransactionId;
}

function submit(
  user: JwtPrivatePayloadType,
  paymentTransactionId: string,
  message = "I made this purchase.",
): ReturnType<typeof RefundAppealRepository.submit> {
  return RefundAppealRepository.submit(
    user,
    { paymentTransactionId, message },
    logger,
    t,
  );
}

test("lists and accepts only the caller's own recorded protective refunds", async () => {
  const buyer = await account(UserRole.CUSTOMER);
  const other = await account(UserRole.CUSTOMER);
  const eligible = await payment(buyer.id, PaymentRiskAction.REFUNDED);
  const ordinaryRefund = await payment(
    buyer.id,
    PaymentRiskAction.REFUND_REVIEW,
  );
  const foreignRefund = await payment(other.id, PaymentRiskAction.REFUNDED);
  const list = await RefundAppealRepository.list(buyer, { page: 1 }, logger, t);
  expect(
    list.success &&
      list.data.payments.map((entry) => entry.paymentTransactionId),
  ).toEqual([eligible]);
  const refused = await submit(buyer, ordinaryRefund);
  for (const id of [foreignRefund, crypto.randomUUID()]) {
    expect(await submit(buyer, id)).toEqual(refused);
  }
  expect(!refused.success && refused.errorType.errorCode).toBe(404);
  expect((await submit(buyer, eligible)).success).toBe(true);
});

test("concurrent submissions preserve the first accepted appeal", async () => {
  const buyer = await account(UserRole.CUSTOMER);
  const transaction = await payment(buyer.id, PaymentRiskAction.REFUNDED);
  const attempts = await Promise.all([
    submit(buyer, transaction),
    submit(buyer, transaction, "A second message."),
  ]);
  expect(attempts.every((result) => result.success)).toBe(true);
  expect(attempts[0]).toEqual(attempts[1]);
  const saved = await testDb
    .select()
    .from(paymentRiskAppeals)
    .where(eq(paymentRiskAppeals.paymentTransactionId, transaction));
  expect(saved).toHaveLength(1);
  expect(saved[0]?.message).toBe("I made this purchase.");
});

test("admin permissions and the independent reviewer rule apply to approval and rejection", async () => {
  const buyer = await account(UserRole.ADMIN);
  const customer = await account(UserRole.CUSTOMER);
  const transaction = await payment(buyer.id, PaymentRiskAction.REFUNDED);
  const submitted = await submit(buyer, transaction);
  expect(submitted.success).toBe(true);
  if (!submitted.success) {
    return;
  }
  const appealId = submitted.data.appeal.id;
  for (const actor of [buyer, customer]) {
    for (const decision of [
      RefundAppealDecision.APPROVE,
      RefundAppealDecision.REJECT,
    ]) {
      const denied = await RefundAppealReviewRepository.decide(
        actor,
        { appealId, decision, reviewNote: "Test review." },
        logger,
        t,
      );
      expect(!denied.success && denied.errorType.errorCode).toBe(403);
    }
  }
  const list = await RefundAppealReviewRepository.list(
    customer,
    { page: 1, paymentTransactionId: undefined },
    logger,
    t,
  );
  expect(!list.success && list.errorType.errorCode).toBe(403);
});

test("one concurrent decision wins and only the same outcome and note are idempotent", async () => {
  const buyer = await account(UserRole.CUSTOMER);
  const firstReviewer = await account(UserRole.ADMIN);
  const secondReviewer = await account(UserRole.ADMIN);
  const transaction = await payment(buyer.id, PaymentRiskAction.REFUNDED);
  await pg.query(
    "INSERT INTO api_unlock_verifications (user_id, kind, status) VALUES ($1, $2, $3)",
    [buyer.id, ApiVerificationKind.APPEAL, ApiVerificationStatus.REJECTED],
  );
  const submitted = await submit(buyer, transaction);
  expect(submitted.success).toBe(true);
  if (!submitted.success) {
    return;
  }
  const approval = {
    appealId: submitted.data.appeal.id,
    decision: RefundAppealDecision.APPROVE,
    reviewNote: "Payment reviewed.",
  };
  const rejection = {
    ...approval,
    decision: RefundAppealDecision.REJECT,
    reviewNote: "The evidence is incomplete.",
  };
  const [approving, rejecting] = await Promise.all([
    RefundAppealReviewRepository.decide(firstReviewer, approval, logger, t),
    RefundAppealReviewRepository.decide(secondReviewer, rejection, logger, t),
  ]);
  const [winner, loser, request, reviewingUser] = approving.success
    ? [approving, rejecting, approval, firstReviewer]
    : [rejecting, approving, rejection, secondReviewer];
  expect(winner.success).toBe(true);
  expect(!loser.success && loser.errorType.errorCode).toBe(409);
  if (!winner.success) {
    return;
  }
  const { appeal } = winner.data;
  expect(appeal.decidedBy).toBe(reviewingUser.id);
  expect(appeal.decidedAt).toBeInstanceOf(Date);
  expect(
    await RefundAppealReviewRepository.decide(
      reviewingUser,
      request,
      logger,
      t,
    ),
  ).toEqual(winner);
  const changedNote = await RefundAppealReviewRepository.decide(
    reviewingUser,
    { ...request, reviewNote: "A different review note." },
    logger,
    t,
  );
  expect(!changedNote.success && changedNote.errorType.errorCode).toBe(409);
  const list = await RefundAppealReviewRepository.list(
    reviewingUser,
    { page: 1, paymentTransactionId: transaction, status: appeal.status },
    logger,
    t,
  );
  expect(list.success && list.data.appeals).toEqual([
    expect.objectContaining({
      ...appeal,
      identityStatus: ApiVerificationStatus.REJECTED,
    }),
  ]);
  const ownList = await RefundAppealRepository.list(
    buyer,
    { page: 1 },
    logger,
    t,
  );
  expect(ownList.success && ownList.data.payments[0]?.appeal).toEqual({
    id: appeal.id,
    status: appeal.status,
    createdAt: appeal.createdAt,
    decidedAt: appeal.decidedAt,
  });
  const identity = await testDb
    .select({ status: apiUnlockVerifications.status })
    .from(apiUnlockVerifications)
    .where(eq(apiUnlockVerifications.userId, buyer.id));
  expect(identity).toEqual([{ status: ApiVerificationStatus.REJECTED }]);
  const paymentRows = await testDb
    .select({ status: paymentTransactions.status })
    .from(paymentTransactions)
    .where(eq(paymentTransactions.id, transaction));
  expect(paymentRows).toEqual([{ status: PaymentStatus.REFUNDED }]);
});

test("a pending appeal needs a recorded protective refund at decision time", async () => {
  const buyer = await account(UserRole.CUSTOMER);
  const reviewer = await account(UserRole.ADMIN);
  const transaction = await payment(buyer.id, PaymentRiskAction.REFUNDED);
  const submitted = await submit(buyer, transaction);
  expect(submitted.success).toBe(true);
  if (!submitted.success) {
    return;
  }
  await testDb
    .update(paymentRiskAssessments)
    .set({ action: PaymentRiskAction.REFUND_REVIEW })
    .where(eq(paymentRiskAssessments.paymentTransactionId, transaction));
  const result = await RefundAppealReviewRepository.decide(
    reviewer,
    {
      appealId: submitted.data.appeal.id,
      decision: RefundAppealDecision.APPROVE,
      reviewNote: "Test review.",
    },
    logger,
    t,
  );
  expect(!result.success && result.errorType.errorCode).toBe(404);
  const history = await RefundAppealReviewRepository.list(
    reviewer,
    { page: 1, paymentTransactionId: transaction },
    logger,
    t,
  );
  expect(history.success && history.data.appeals[0]?.status).toBe(
    RefundAppealStatus.PENDING,
  );
});
