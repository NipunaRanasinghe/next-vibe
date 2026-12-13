import "server-only";

import { desc, eq, inArray, type SQL } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { PaymentProvider, type PaymentProviderValue } from "../../enum";
import { paymentEnv } from "../../env";
import { resolveRelatedCardPaymentAnchors } from "../card-identity/resolver";
import { cardPaymentBlockDecisions } from "./db";
import { scopedTranslation } from "./i18n";

type CardPaymentDb = Pick<typeof db, "insert" | "select">;

const decisions = cardPaymentBlockDecisions;
const decisionOrder = [
  desc(decisions.decidedAt),
  desc(decisions.blocked),
  desc(decisions.id),
];

export { cardPaymentBlockReasons } from "./db";

interface SetCardPaymentsBlockParams {
  userId: string;
  blocked: boolean;
  reason: string;
  actorUserId: string | null;
  /** Stable case or approval ID, so a replay cannot move the decision forward. */
  sourceId?: string;
  /** Original approval time. A hold at the same time or later still applies. */
  decidedAt?: Date | SQL;
}

/** Use the caller's transaction to commit the decision alongside its source. */
export async function setCardPaymentsBlock(
  params: SetCardPaymentsBlockParams,
  client: CardPaymentDb = db,
): Promise<{ auditId: string } | undefined> {
  const [recorded] = await client
    .insert(decisions)
    .values(params)
    .onConflictDoNothing({ target: decisions.sourceId })
    .returning({ auditId: decisions.id });
  if (recorded || !params.sourceId) {
    return recorded;
  }
  const [existing] = await client
    .select({ auditId: decisions.id })
    .from(decisions)
    .where(eq(decisions.sourceId, params.sourceId));
  return existing;
}

async function loadLatestCardPaymentDecision(
  userId: string,
): Promise<
  | Pick<typeof decisions.$inferSelect, "blocked" | "reason" | "decidedAt">
  | undefined
> {
  const [decision] = await db
    .select({
      blocked: decisions.blocked,
      reason: decisions.reason,
      decidedAt: decisions.decidedAt,
    })
    .from(decisions)
    .where(eq(decisions.userId, userId))
    .orderBy(...decisionOrder)
    .limit(1);
  return decision;
}

export async function loadCardPaymentsBlock(
  userId: string,
): Promise<{ blocked: boolean; reason?: string }> {
  const latest = await loadLatestCardPaymentDecision(userId);
  return latest?.blocked
    ? { blocked: true, reason: latest.reason }
    : { blocked: false };
}

export interface CardPaymentAnchors {
  userIds?: readonly string[];
  deletedUserRefs?: readonly string[];
}

/** Match only each anchor's latest decision, including retained deleted accounts. */
export async function findBlockedCardPaymentAnchors({
  userIds = [],
  deletedUserRefs = [],
}: CardPaymentAnchors): Promise<
  Pick<
    typeof decisions.$inferSelect,
    "userId" | "deletedUserRef" | "decidedAt"
  >[]
> {
  const columns = {
    userId: decisions.userId,
    deletedUserRef: decisions.deletedUserRef,
    decidedAt: decisions.decidedAt,
    blocked: decisions.blocked,
  };
  const [active, deleted] = await Promise.all([
    userIds.length
      ? db
          .selectDistinctOn([decisions.userId], columns)
          .from(decisions)
          .where(inArray(decisions.userId, userIds))
          .orderBy(decisions.userId, ...decisionOrder)
      : [],
    deletedUserRefs.length
      ? db
          .selectDistinctOn([decisions.deletedUserRef], columns)
          .from(decisions)
          .where(inArray(decisions.deletedUserRef, deletedUserRefs))
          .orderBy(decisions.deletedUserRef, ...decisionOrder)
      : [],
  ]);
  return [...active, ...deleted].filter(({ blocked }) => blocked);
}

export type ResolveRelatedCardPaymentAnchors = (
  userId: string,
  logger: EndpointLogger,
) => Promise<CardPaymentAnchors>;

/** A hosted checkout that can take a card must pass the card policy. */
export async function checkCardCheckout(
  userId: string,
  provider: typeof PaymentProviderValue,
  locale: CountryLanguage,
  logger: EndpointLogger,
  resolveRelatedAnchors: ResolveRelatedCardPaymentAnchors = resolveRelatedCardPaymentAnchors,
): Promise<ErrorResponseType | null> {
  if (
    provider === PaymentProvider.NOWPAYMENTS &&
    paymentEnv.NOWPAYMENTS_FIAT_ENABLED !== "true"
  ) {
    return null;
  }
  const latest = await loadLatestCardPaymentDecision(userId);
  if (!latest?.blocked) {
    const anchors = await resolveRelatedAnchors(userId, logger);
    const blocked = await findBlockedCardPaymentAnchors(anchors);
    if (
      !blocked.some(({ decidedAt }) => !latest || decidedAt >= latest.decidedAt)
    ) {
      return null;
    }
  }
  const { t } = scopedTranslation.scopedT(locale);
  return fail({
    message: t("errors.checkoutBlocked"),
    errorType: ErrorResponseTypes.FORBIDDEN,
    cardPaymentAccess: { reason: "CARD_PAYMENTS_BLOCKED" },
    expected: true,
  });
}
