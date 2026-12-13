import "server-only";

import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { subscriptions } from "@/subscription/db";
import { SubscriptionStatus } from "@/subscription/enum";

import { paymentTransactions } from "../../db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "../../enum";
import { scopedTranslation } from "../../i18n";
import { decimalToMinor } from "../../money";
import { PaymentClawbackRepository } from "../../refund/clawback";
import { recordProviderRefund } from "../../refund/record";
import {
  cardPaymentBlockReasons,
  setCardPaymentsBlock,
} from "../card-block/state";
import { hydrateAccountCardIdentities } from "../card-identity/resolver";
import { paymentRiskAssessments } from "../db";
import { PaymentRiskAction, PaymentRiskLevel } from "../enum";
import { PAYMENT_RISK_RULES_VERSION } from "../rules";
import {
  protectiveRefundCases,
  protectiveRefundMemberships,
  protectiveRefundPayments,
} from "./db";
import {
  isBlockedCardQuarantined,
  isProtectiveRefundCandidate,
} from "./policy";
import {
  type ProtectiveRefundProvider,
  protectiveRefundProvider,
  type RefundInspection,
} from "./providers";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Payment = typeof paymentTransactions.$inferSelect;
type CasePayment = typeof protectiveRefundPayments.$inferSelect;
type Membership = typeof protectiveRefundMemberships.$inferSelect;
type LocalSubscription = typeof subscriptions.$inferSelect;
type OwnerCase = { caseId: string; userId: string };
type PaymentClaim = { marker: CasePayment; payment: Payment };

const uuid = z.uuid();
const paymentMembership = z.object({
  subscriptionId: z.string().min(1).nullish(),
});
export { blockedCardQuarantine } from "./policy";

export type ProtectiveRefundScope =
  | { kind: "payment"; paymentId: string }
  | { kind: "payments"; paymentIds: string[] }
  | { kind: "user"; userId: string }
  | { kind: "case"; caseId: string };

export interface ProtectiveRefundResult extends OwnerCase {
  payments: {
    paymentId: string;
    status: CasePayment["status"];
    amountMinor?: number;
    currency?: string;
  }[];
  complete: boolean;
}

interface CaseInput {
  actorUserId: string | null;
  scope: ProtectiveRefundScope;
  quarantine?: BlockedCardRefundInput;
}

export interface BlockedCardRefundInput {
  paymentId: string;
  userId: string;
  provider: typeof PaymentProvider.WHOP | typeof PaymentProvider.STRIPE;
  providerPaymentId: string;
}

const ACTIVE = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.TRIALING,
  SubscriptionStatus.PAST_DUE,
  SubscriptionStatus.UNPAID,
  SubscriptionStatus.PAUSED,
];

function caseError(
  errorType: typeof ErrorResponseTypes.NOT_FOUND,
): ErrorResponseType {
  const { t } = scopedTranslation.scopedT(defaultLocale);
  return fail({
    message: t("checkout.errors.conflict.description"),
    errorType,
  });
}

function membershipProviderId(payment: Payment): string | null {
  if (payment.mode !== CheckoutMode.SUBSCRIPTION) {
    return null;
  }
  const meta = paymentMembership.safeParse(payment.metadata);
  const id = meta.success ? meta.data.subscriptionId : null;
  const providerPrefix =
    payment.provider === PaymentProvider.WHOP ? "mem_" : "sub_";
  return id?.startsWith(providerPrefix) ? id : null;
}

function membershipValues(
  owner: OwnerCase,
  provider: Payment["provider"],
  providerSubscriptionId: string | null,
  local: LocalSubscription | undefined,
): typeof protectiveRefundMemberships.$inferInsert | null {
  if (!providerSubscriptionId && !local?.currentPeriodStart) {
    return null;
  }
  return {
    ...owner,
    provider,
    providerSubscriptionId,
    localSubscriptionId: local?.id ?? null,
    currentPeriodStart: providerSubscriptionId
      ? null
      : (local?.currentPeriodStart ?? null),
    membershipKey: providerSubscriptionId
      ? `${provider}:${providerSubscriptionId}`
      : `${provider}:${local?.id}:${local?.currentPeriodStart?.toISOString()}`,
  };
}

async function lockOwner(tx: Tx, userId: string): Promise<boolean> {
  const [user] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .for("update");
  return Boolean(user);
}

/** Only seed signed evidence after the operator's entire selection resolves to one buyer. */
async function hydrateManualScope(scope: ProtectiveRefundScope): Promise<void> {
  if (scope.kind === "case") {
    return;
  }
  if (scope.kind === "user") {
    if (uuid.safeParse(scope.userId).success) {
      await hydrateAccountCardIdentities(scope.userId);
    }
    return;
  }
  const ids =
    scope.kind === "payment"
      ? [scope.paymentId]
      : [...new Set(scope.paymentIds)];
  if (!ids.length || ids.some((id) => !uuid.safeParse(id).success)) {
    return;
  }
  const rows = await db
    .select({ userId: paymentTransactions.userId })
    .from(paymentTransactions)
    .where(
      and(
        inArray(paymentTransactions.id, ids),
        inArray(paymentTransactions.status, [
          PaymentStatus.SUCCEEDED,
          PaymentStatus.REFUNDED,
        ]),
      ),
    );
  const userId = rows[0]?.userId;
  if (
    userId &&
    rows.length === ids.length &&
    rows.every((row) => row.userId === userId)
  ) {
    await hydrateAccountCardIdentities(userId);
  }
}

async function claimCase(input: CaseInput): Promise<ResponseType<OwnerCase>> {
  const { scope, quarantine } = input;
  return db.transaction(async (tx) => {
    if (scope.kind === "case") {
      if (!uuid.safeParse(scope.caseId).success) {
        return caseError(ErrorResponseTypes.VALIDATION_ERROR);
      }
      const [existing] = await tx
        .select()
        .from(protectiveRefundCases)
        .where(eq(protectiveRefundCases.id, scope.caseId));
      return existing?.userId
        ? success({ caseId: existing.id, userId: existing.userId })
        : caseError(ErrorResponseTypes.NOT_FOUND);
    }

    const paymentIds =
      scope.kind === "payments"
        ? [...new Set(scope.paymentIds)]
        : scope.kind === "payment"
          ? [scope.paymentId]
          : [];
    if (
      scope.kind !== "user" &&
      (!paymentIds.length ||
        paymentIds.some((id) => !uuid.safeParse(id).success))
    ) {
      return caseError(ErrorResponseTypes.VALIDATION_ERROR);
    }
    const [first] =
      scope.kind === "user"
        ? []
        : await tx
            .select({ userId: paymentTransactions.userId })
            .from(paymentTransactions)
            .where(inArray(paymentTransactions.id, paymentIds))
            .limit(1);
    const userId = scope.kind === "user" ? scope.userId : first?.userId;
    if (
      !userId ||
      !uuid.safeParse(userId).success ||
      (quarantine && quarantine.userId !== userId) ||
      !(await lockOwner(tx, userId))
    ) {
      return caseError(ErrorResponseTypes.NOT_FOUND);
    }

    const rows = await tx
      .select({
        payment: paymentTransactions,
        marker: protectiveRefundPayments,
      })
      .from(paymentTransactions)
      .leftJoin(
        protectiveRefundPayments,
        eq(protectiveRefundPayments.paymentId, paymentTransactions.id),
      )
      .where(
        and(
          eq(paymentTransactions.userId, userId),
          scope.kind === "user"
            ? inArray(paymentTransactions.status, [
                PaymentStatus.SUCCEEDED,
                PaymentStatus.REFUNDED,
              ])
            : inArray(paymentTransactions.id, paymentIds),
        ),
      )
      .orderBy(paymentTransactions.id)
      .for("update", { of: paymentTransactions });
    if (
      scope.kind !== "user" &&
      (rows.length !== paymentIds.length ||
        rows.some(
          ({ payment }) =>
            !isProtectiveRefundCandidate(payment, { kind: "manual" }),
        ))
    ) {
      return caseError(ErrorResponseTypes.CONFLICT);
    }
    if (
      quarantine &&
      rows.some(
        ({ payment }) =>
          payment.id !== quarantine.paymentId ||
          payment.provider !== quarantine.provider ||
          payment.providerPaymentIntentId !== quarantine.providerPaymentId ||
          !isBlockedCardQuarantined(payment.metadata),
      )
    ) {
      return caseError(ErrorResponseTypes.CONFLICT);
    }
    const claimed = rows.flatMap(({ marker }) =>
      marker ? [marker.caseId] : [],
    );
    const selected = rows.filter(
      ({ payment, marker }) =>
        !marker &&
        (scope.kind !== "user" || payment.status === PaymentStatus.SUCCEEDED),
    );
    if (!selected.length) {
      if (scope.kind === "user") {
        const [latest] = await tx
          .select({ id: protectiveRefundCases.id })
          .from(protectiveRefundCases)
          .where(
            and(
              eq(protectiveRefundCases.userId, userId),
              eq(protectiveRefundCases.scope, "user"),
            ),
          )
          .orderBy(
            desc(protectiveRefundCases.createdAt),
            desc(protectiveRefundCases.id),
          )
          .limit(1);
        if (latest) {
          return success({ caseId: latest.id, userId });
        }
      } else if (claimed[0] && claimed.every((id) => id === claimed[0])) {
        const all = await tx
          .select({ id: protectiveRefundPayments.paymentId })
          .from(protectiveRefundPayments)
          .where(eq(protectiveRefundPayments.caseId, claimed[0]));
        if (all.length === paymentIds.length) {
          return success({ caseId: claimed[0], userId });
        }
      }
      return caseError(ErrorResponseTypes.CONFLICT);
    }
    if (scope.kind !== "user" && claimed.length) {
      return caseError(ErrorResponseTypes.CONFLICT);
    }
    const [existing] =
      scope.kind === "user"
        ? await tx
            .select({ id: protectiveRefundCases.id })
            .from(protectiveRefundCases)
            .where(
              and(
                eq(protectiveRefundCases.userId, userId),
                eq(protectiveRefundCases.scope, "user"),
                isNull(protectiveRefundCases.completedAt),
              ),
            )
            .limit(1)
        : [];
    if (existing) {
      return success({ caseId: existing.id, userId });
    }

    const [local] = await tx
      .select()
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.userId, userId),
          inArray(subscriptions.status, ACTIVE),
        ),
      )
      .for("update");
    if (
      scope.kind === "user" &&
      local &&
      !local.providerSubscriptionId &&
      !local.currentPeriodStart
    ) {
      return caseError(ErrorResponseTypes.CONFLICT);
    }
    const caseId = crypto.randomUUID();
    const owner = { caseId, userId };
    await tx.insert(protectiveRefundCases).values({
      id: caseId,
      userId,
      actorUserId: input.actorUserId,
      scope: scope.kind === "user" ? "user" : "payment",
      trigger: input.quarantine ? "blocked_card" : "manual",
    });
    await tx.insert(protectiveRefundPayments).values(
      selected.map(({ payment }) => ({
        caseId,
        paymentId: payment.id,
        providerSubscriptionId: membershipProviderId(payment),
      })),
    );
    if (input.actorUserId || input.quarantine) {
      await setCardPaymentsBlock(
        {
          userId,
          blocked: true,
          reason: cardPaymentBlockReasons.protectiveRefund,
          actorUserId: input.actorUserId,
          sourceId: caseId,
        },
        tx,
      );
    }

    const memberships = selected.flatMap(({ payment }) => {
      const id = membershipProviderId(payment);
      const sameLocal =
        local &&
        local.provider === payment.provider &&
        local.providerSubscriptionId === id;
      const values = id
        ? membershipValues(
            owner,
            payment.provider,
            id,
            sameLocal ? local : undefined,
          )
        : null;
      return values ? [values] : [];
    });
    if (scope.kind === "user" && local) {
      const membership = membershipValues(
        owner,
        local.provider,
        local.providerSubscriptionId,
        local,
      );
      if (membership) {
        memberships.push(membership);
      }
    }
    if (memberships.length) {
      await tx
        .insert(protectiveRefundMemberships)
        .values(memberships)
        .onConflictDoNothing();
    }
    return success(owner);
  });
}

async function setRiskAction(
  tx: Tx,
  paymentId: string,
  action:
    | typeof PaymentRiskAction.REFUNDED
    | typeof PaymentRiskAction.REFUND_FAILED,
): Promise<void> {
  await tx
    .insert(paymentRiskAssessments)
    .values({
      paymentTransactionId: paymentId,
      level: PaymentRiskLevel.LOW,
      score: 0,
      signals: [],
      action,
      rulesVersion: PAYMENT_RISK_RULES_VERSION,
    })
    .onConflictDoUpdate({
      target: paymentRiskAssessments.paymentTransactionId,
      set: { action },
      setWhere: ne(paymentRiskAssessments.action, PaymentRiskAction.REFUNDED),
    });
}

async function setPaymentFailure(
  marker: CasePayment,
  status: "failed" | "unsupported" | "ambiguous",
  prior: CasePayment["status"],
): Promise<void> {
  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(protectiveRefundPayments)
      .set({ status })
      .where(
        and(
          eq(protectiveRefundPayments.paymentId, marker.paymentId),
          eq(protectiveRefundPayments.status, prior),
        ),
      )
      .returning({ id: protectiveRefundPayments.paymentId });
    if (updated && status !== "ambiguous") {
      await setRiskAction(
        tx,
        marker.paymentId,
        PaymentRiskAction.REFUND_FAILED,
      );
    }
  });
}

async function finalizePayment(
  claim: PaymentClaim,
  logger: EndpointLogger,
): Promise<void> {
  const { marker, payment } = claim;
  if (!marker.receipts?.length) {
    return;
  }
  const paymentMinor = decimalToMinor(payment.amount) ?? 0;
  for (const receipt of marker.receipts) {
    await recordProviderRefund(
      {
        payment: {
          transactionId: payment.id,
          paymentIntentId: null,
          providerSessionId: null,
        },
        providerRefundId: receipt.refundId,
        amountMinor: receipt.amountMinor,
        currency: receipt.currency,
        reversedFraction:
          paymentMinor > 0 ? receipt.amountMinor / paymentMinor : 0,
        refundedAt: new Date(receipt.refundedAt),
        reason: null,
        issuerAlert: false,
        source: "protective",
      },
      logger,
    );
  }
  const result = await PaymentClawbackRepository.reverseCharge(
    {
      kind: "refund",
      transactionId: payment.id,
      paymentIntentId: null,
      providerSessionId: null,
      customerId: null,
      chargeCreatedAt: null,
      reversedFraction: 1,
      sourceRef: marker.receipts[0].refundId,
    },
    logger,
  );
  if (!result.success || !result.data.mapped) {
    return;
  }
  await db.transaction(async (tx) => {
    await setRiskAction(tx, payment.id, PaymentRiskAction.REFUNDED);
    await tx
      .update(protectiveRefundPayments)
      .set({ status: "refunded" })
      .where(
        and(
          eq(protectiveRefundPayments.paymentId, payment.id),
          eq(protectiveRefundPayments.status, "confirmed"),
        ),
      );
  });
}

async function saveConfirmed(
  claim: PaymentClaim,
  inspection: Extract<RefundInspection, { state: "confirmed" }>,
  logger: EndpointLogger,
): Promise<void> {
  const [marker] = await db
    .update(protectiveRefundPayments)
    .set({
      status: "confirmed",
      receipts: inspection.refund.receipts,
      confirmedAmountMinor: inspection.refund.amountMinor,
      confirmedCurrency: inspection.refund.currency,
    })
    .where(
      and(
        eq(protectiveRefundPayments.paymentId, claim.payment.id),
        inArray(protectiveRefundPayments.status, [
          "pending",
          "dispatching",
          "ambiguous",
          "failed",
        ]),
      ),
    )
    .returning();
  if (marker) {
    await finalizePayment({ ...claim, marker }, logger);
  }
}

async function processPayment(
  claim: PaymentClaim,
  inspection: RefundInspection,
  provider: ProtectiveRefundProvider,
  logger: EndpointLogger,
): Promise<void> {
  const { marker, payment } = claim;
  if (inspection.state === "confirmed") {
    await saveConfirmed(claim, inspection, logger);
    return;
  }
  if (
    marker.status === "dispatching" ||
    (marker.status === "ambiguous" && marker.dispatchStartedAt)
  ) {
    // The provider may already have acted, including after an interrupted process.
    return;
  }
  if (inspection.state !== "ready") {
    await setPaymentFailure(marker, inspection.state, marker.status);
    return;
  }
  const [dispatch] = await db
    .update(protectiveRefundPayments)
    .set({ status: "dispatching", dispatchStartedAt: new Date() })
    .where(
      and(
        eq(protectiveRefundPayments.paymentId, payment.id),
        eq(protectiveRefundPayments.status, marker.status),
      ),
    )
    .returning();
  if (!dispatch) {
    return;
  }
  const outcome = await provider.refund(
    inspection.payment,
    dispatch.idempotencyKey,
  );
  const current = await provider.inspectPayment(payment);
  if (current.state === "confirmed") {
    await saveConfirmed(claim, current, logger);
    return;
  }
  await setPaymentFailure(
    marker,
    outcome === "failed" ? "failed" : "ambiguous",
    "dispatching",
  );
}

async function finalizeMembership(membership: Membership): Promise<void> {
  const {
    providerSubscriptionId,
    localSubscriptionId,
    currentPeriodStart,
    userId,
  } = membership;
  if (!userId) {
    return;
  }
  await db.transaction(async (tx) => {
    const now = new Date();
    const match = providerSubscriptionId
      ? eq(subscriptions.providerSubscriptionId, providerSubscriptionId)
      : localSubscriptionId && currentPeriodStart
        ? and(
            eq(subscriptions.id, localSubscriptionId),
            eq(subscriptions.currentPeriodStart, currentPeriodStart),
            isNull(subscriptions.providerSubscriptionId),
          )
        : sql`false`;
    await tx
      .update(subscriptions)
      .set({
        status: SubscriptionStatus.CANCELED,
        cancelAtPeriodEnd: false,
        cancelAt: null,
        canceledAt: sql`coalesce(${subscriptions.canceledAt}, ${now.toISOString()}::timestamptz)`,
        endedAt: sql`coalesce(${subscriptions.endedAt}, ${now.toISOString()}::timestamptz)`,
        currentPeriodEnd: sql`least(${subscriptions.currentPeriodEnd}, ${now.toISOString()}::timestamptz)`,
        paymentFailedAt: null,
        gracePeriodEndsAt: null,
        updatedAt: now,
      })
      .where(
        and(
          match,
          eq(subscriptions.userId, userId),
          eq(subscriptions.provider, membership.provider),
          inArray(subscriptions.status, ACTIVE),
        ),
      );
    await tx
      .update(protectiveRefundMemberships)
      .set({ status: "canceled" })
      .where(eq(protectiveRefundMemberships.id, membership.id));
  });
}

async function processMembership(
  membership: Membership,
  provider: ProtectiveRefundProvider,
): Promise<void> {
  const { providerSubscriptionId, id, status, userId } = membership;
  if (status === "canceled" || !userId) {
    return;
  }
  if (
    !providerSubscriptionId ||
    membership.provider === PaymentProvider.NOWPAYMENTS
  ) {
    await finalizeMembership(membership);
    return;
  }
  const state = await provider.inspectMembership(
    membership.provider,
    providerSubscriptionId,
  );
  if (state === "canceled") {
    await finalizeMembership(membership);
    return;
  }
  if (status === "ambiguous" || status === "dispatching") {
    return;
  }
  const dispatch = await db.transaction(async (tx) => {
    if (!(await lockOwner(tx, userId))) {
      return false;
    }
    const [tracked] = await tx
      .select({ userId: subscriptions.userId })
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.provider, membership.provider),
          eq(subscriptions.providerSubscriptionId, providerSubscriptionId),
        ),
      );
    const [prior] = await tx
      .select({ id: protectiveRefundMemberships.id })
      .from(protectiveRefundMemberships)
      .where(
        and(
          eq(protectiveRefundMemberships.userId, userId),
          eq(
            protectiveRefundMemberships.membershipKey,
            membership.membershipKey,
          ),
          inArray(protectiveRefundMemberships.status, [
            "dispatching",
            "ambiguous",
            "canceled",
          ]),
        ),
      );
    if (prior) {
      return false;
    }
    const canDispatch =
      state === "active" && (!tracked || tracked.userId === userId);
    const [update] = await tx
      .update(protectiveRefundMemberships)
      .set({ status: canDispatch ? "dispatching" : "failed" })
      .where(
        and(
          eq(protectiveRefundMemberships.id, id),
          eq(protectiveRefundMemberships.status, status),
        ),
      )
      .returning({ id: protectiveRefundMemberships.id });
    return canDispatch && Boolean(update);
  });
  if (!dispatch) {
    return;
  }
  const outcome = await provider.cancelMembership(
    membership.provider,
    providerSubscriptionId,
    membership.idempotencyKey,
  );
  if (outcome === "canceled") {
    await finalizeMembership(membership);
    return;
  }
  await db
    .update(protectiveRefundMemberships)
    .set({ status: outcome })
    .where(
      and(
        eq(protectiveRefundMemberships.id, id),
        eq(protectiveRefundMemberships.status, "dispatching"),
      ),
    );
}

/** Recover the intent for legacy checkout/invoice rows so provider events use the same local transaction. */
async function saveStripeIntent(
  claim: PaymentClaim,
  intentId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${intentId}))`);
    const [existing] = await tx
      .select({ id: paymentTransactions.id })
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.provider, PaymentProvider.STRIPE),
          eq(paymentTransactions.providerPaymentIntentId, intentId),
          ne(paymentTransactions.id, claim.payment.id),
        ),
      )
      .limit(1);
    if (existing) {
      return false;
    }
    const [row] = await tx
      .update(paymentTransactions)
      .set({ providerPaymentIntentId: intentId })
      .where(
        and(
          eq(paymentTransactions.id, claim.payment.id),
          or(
            isNull(paymentTransactions.providerPaymentIntentId),
            eq(paymentTransactions.providerPaymentIntentId, intentId),
          ),
        ),
      )
      .returning({ id: paymentTransactions.id });
    return Boolean(row);
  });
}

async function executeCase(
  owner: OwnerCase,
  provider: ProtectiveRefundProvider,
  logger: EndpointLogger,
  reconcilePaymentId?: string,
): Promise<ProtectiveRefundResult> {
  const claims = await db
    .select({ marker: protectiveRefundPayments, payment: paymentTransactions })
    .from(protectiveRefundPayments)
    .innerJoin(
      paymentTransactions,
      eq(protectiveRefundPayments.paymentId, paymentTransactions.id),
    )
    .where(
      and(
        eq(protectiveRefundPayments.caseId, owner.caseId),
        eq(paymentTransactions.userId, owner.userId),
      ),
    )
    .orderBy(paymentTransactions.id);
  const ready: { claim: PaymentClaim; inspection: RefundInspection }[] = [];
  for (const claim of claims) {
    if (
      (reconcilePaymentId && claim.payment.id !== reconcilePaymentId) ||
      claim.marker.status === "confirmed" ||
      claim.marker.status === "refunded" ||
      claim.marker.status === "unsupported"
    ) {
      continue;
    }
    const inspection = await provider.inspectPayment(claim.payment);
    if (
      inspection.paymentIntentId &&
      !(await saveStripeIntent(claim, inspection.paymentIntentId))
    ) {
      ready.push({ claim, inspection: { state: "failed" } });
      continue;
    }
    if (inspection.subscriptionId) {
      const membership = membershipValues(
        owner,
        claim.payment.provider,
        inspection.subscriptionId,
        undefined,
      );
      if (membership) {
        await db.transaction(async (tx) => {
          await tx
            .insert(protectiveRefundMemberships)
            .values(membership)
            .onConflictDoNothing();
          await tx
            .update(protectiveRefundPayments)
            .set({ providerSubscriptionId: inspection.subscriptionId })
            .where(
              and(
                eq(protectiveRefundPayments.paymentId, claim.payment.id),
                isNull(protectiveRefundPayments.providerSubscriptionId),
              ),
            );
        });
      }
    }
    ready.push({ claim, inspection });
  }
  // The case and all discovered membership keys are committed before dispatch.
  for (const { claim, inspection } of ready) {
    if (reconcilePaymentId) {
      if (inspection.state === "confirmed") {
        await saveConfirmed(claim, inspection, logger);
      }
    } else {
      await processPayment(claim, inspection, provider, logger);
    }
  }
  for (const claim of claims) {
    if (claim.marker.status === "confirmed") {
      await finalizePayment(claim, logger);
    }
  }

  const payments = await db
    .select()
    .from(protectiveRefundPayments)
    .where(eq(protectiveRefundPayments.caseId, owner.caseId))
    .orderBy(protectiveRefundPayments.paymentId);
  const memberships = await db
    .select()
    .from(protectiveRefundMemberships)
    .where(eq(protectiveRefundMemberships.caseId, owner.caseId));
  for (const membership of memberships) {
    await processMembership(membership, provider);
  }
  const [outstanding] = await db
    .select({ id: protectiveRefundMemberships.id })
    .from(protectiveRefundMemberships)
    .where(
      and(
        eq(protectiveRefundMemberships.caseId, owner.caseId),
        ne(protectiveRefundMemberships.status, "canceled"),
      ),
    )
    .limit(1);
  const complete =
    payments.length > 0 &&
    payments.every(({ status }) => status === "refunded") &&
    !outstanding;
  if (complete) {
    await db
      .update(protectiveRefundCases)
      .set({ completedAt: new Date() })
      .where(
        and(
          eq(protectiveRefundCases.id, owner.caseId),
          isNull(protectiveRefundCases.completedAt),
        ),
      );
  }
  return {
    ...owner,
    complete,
    payments: payments.map((payment) => ({
      paymentId: payment.paymentId,
      status: payment.status,
      ...(payment.confirmedAmountMinor !== null &&
        payment.confirmedCurrency !== null && {
          amountMinor: payment.confirmedAmountMinor,
          currency: payment.confirmedCurrency,
        }),
    })),
  };
}

async function run(
  input: CaseInput,
  logger: EndpointLogger,
  provider: ProtectiveRefundProvider,
): Promise<ResponseType<ProtectiveRefundResult>> {
  try {
    if (input.actorUserId) {
      await hydrateManualScope(input.scope);
    }
    const claim = await claimCase(input);
    return claim.success
      ? success(await executeCase(claim.data, provider, logger))
      : claim;
  } catch (error) {
    logger.error("Protective refund failed", parseError(error));
    const { t } = scopedTranslation.scopedT(defaultLocale);
    return fail({
      message: t("checkout.errors.serverError.description"),
      errorType: ErrorResponseTypes.INTERNAL_ERROR,
    });
  }
}

export function runProtectiveRefund(
  input: { actorUserId: string; scope: ProtectiveRefundScope },
  logger: EndpointLogger,
  provider = protectiveRefundProvider,
): Promise<ResponseType<ProtectiveRefundResult>> {
  return run(input, logger, provider);
}

/** The verified admission path sets the quarantine marker before granting any entitlement. */
export function runBlockedCardProtectiveRefund(
  input: BlockedCardRefundInput,
  logger: EndpointLogger,
  provider = protectiveRefundProvider,
): Promise<ResponseType<ProtectiveRefundResult>> {
  return run(
    {
      actorUserId: null,
      scope: { kind: "payment", paymentId: input.paymentId },
      quarantine: input,
    },
    logger,
    provider,
  );
}

/** A signed refund webhook can settle an existing claim. It cannot initiate refunds. */
export async function reconcileProtectiveRefund(
  paymentId: string,
  logger: EndpointLogger,
  provider = protectiveRefundProvider,
): Promise<ProtectiveRefundResult | undefined> {
  const [owner] = await db
    .select({
      caseId: protectiveRefundCases.id,
      userId: protectiveRefundCases.userId,
    })
    .from(protectiveRefundPayments)
    .innerJoin(
      protectiveRefundCases,
      eq(protectiveRefundCases.id, protectiveRefundPayments.caseId),
    )
    .where(eq(protectiveRefundPayments.paymentId, paymentId));
  return owner?.userId
    ? executeCase(
        { caseId: owner.caseId, userId: owner.userId },
        provider,
        logger,
        paymentId,
      )
    : undefined;
}
