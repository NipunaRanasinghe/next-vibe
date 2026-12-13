import "server-only";

import { and, eq, inArray, like, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { freePoolClaims } from "@/credits/anti-farming/db";

import { paymentTransactions, paymentWebhooks } from "../../db";
import {
  PaymentProvider,
  type PaymentProviderValue,
  PaymentStatus,
} from "../../enum";
import { WHOP_PAYMENT_PREFIX, whopPaymentData } from "../provider-evidence";
import { stripeChargeIntent, webhookPayload } from "../provider-payload";
import { paymentCardIdentities } from "./db";
import {
  type ProviderIdentityPayload,
  stripeCardLinkKeys,
  whopCardLinkKeys,
} from "./keys";
import { loadPaymentNetworkAnchors } from "./network";

const uuid = z.uuid();
const paidStatuses = [PaymentStatus.SUCCEEDED, PaymentStatus.REFUNDED];

export async function resolveRelatedCardPaymentAnchors(
  userId: string,
  logger: EndpointLogger,
  presentedKeys: readonly string[] = [],
  observedAt = new Date(),
): Promise<{ userIds: string[]; deletedUserRefs: string[] }> {
  const member = `user:${userId}`;
  const peer = alias(freePoolClaims, "related_peer");
  const matchingIdentities = alias(paymentCardIdentities, "known_identity");
  const ownIdentities = db
    .select({ key: paymentCardIdentities.identityKey })
    .from(paymentCardIdentities)
    .innerJoin(
      paymentTransactions,
      eq(paymentTransactions.id, paymentCardIdentities.paymentId),
    )
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        like(paymentCardIdentities.identityKey, "v2:%"),
        lte(paymentTransactions.createdAt, observedAt),
      ),
    );
  const [persisted, identityMatches, networkMatches] = await Promise.all([
    db
      .selectDistinct({ anchor: freePoolClaims.subnet, member: peer.poolKey })
      .from(freePoolClaims)
      .innerJoin(
        peer,
        and(
          eq(peer.kind, "related"),
          eq(peer.period, freePoolClaims.period),
          eq(peer.subnet, freePoolClaims.subnet),
          lte(peer.createdAt, observedAt),
        ),
      )
      .where(
        and(
          eq(freePoolClaims.kind, "related"),
          eq(freePoolClaims.poolKey, member),
          sql`${freePoolClaims.subnet} not like 'asn:%'`,
          ne(peer.poolKey, member),
          lte(freePoolClaims.createdAt, observedAt),
        ),
      ),
    db
      .selectDistinct({
        userId: paymentTransactions.userId,
        deletedUserRef: paymentTransactions.deletedUserRef,
      })
      .from(matchingIdentities)
      .innerJoin(
        paymentTransactions,
        eq(paymentTransactions.id, matchingIdentities.paymentId),
      )
      .where(
        and(
          sql`${paymentTransactions.userId} is distinct from ${userId}::uuid`,
          like(matchingIdentities.identityKey, "v2:%"),
          lte(paymentTransactions.createdAt, observedAt),
          or(
            presentedKeys.length > 0
              ? inArray(matchingIdentities.identityKey, presentedKeys)
              : undefined,
            inArray(matchingIdentities.identityKey, ownIdentities),
          ),
        ),
      ),
    loadPaymentNetworkAnchors(userId, logger, observedAt),
  ]);
  const userIds = new Set(networkMatches);
  const deletedUserRefs = new Set<string>();
  const keys = persisted.flatMap((row) => [row.anchor, row.member]);
  for (const key of keys) {
    if (key.startsWith("user:")) {
      const raw = uuid.safeParse(key.slice(5));
      if (raw.success && raw.data !== userId) {
        userIds.add(raw.data);
      }
    }
  }
  for (const match of identityMatches) {
    if (match.userId) {
      userIds.add(match.userId);
    } else if (match.deletedUserRef) {
      deletedUserRefs.add(match.deletedUserRef);
    }
  }
  if (userIds.size || deletedUserRefs.size) {
    logger.debug("Card payment history matched related accounts", {
      activeAccounts: userIds.size,
      retainedAccounts: deletedUserRefs.size,
    });
  }
  return { userIds: [...userIds], deletedUserRefs: [...deletedUserRefs] };
}

async function signedEvidence(
  provider: typeof PaymentProviderValue,
  id: string,
): Promise<ProviderIdentityPayload[]> {
  if (provider === PaymentProvider.WHOP) {
    const [row] = await db
      .select({ data: sql<ProviderIdentityPayload>`${whopPaymentData}` })
      .from(paymentWebhooks)
      .where(eq(paymentWebhooks.providerEventId, `${WHOP_PAYMENT_PREFIX}${id}`))
      .limit(1);
    return row ? [row.data] : [];
  }
  if (provider === PaymentProvider.STRIPE) {
    const rows = await db
      .select({
        data: sql<ProviderIdentityPayload>`${webhookPayload(paymentWebhooks.data)}->'data'->'object'`,
      })
      .from(paymentWebhooks)
      .where(
        and(
          inArray(paymentWebhooks.eventType, [
            "charge.succeeded",
            "charge.updated",
          ]),
          eq(stripeChargeIntent(paymentWebhooks.data), id),
        ),
      );
    return rows.map(({ data }) => data);
  }
  return [];
}

export async function cardLinkKeysForPayment(
  provider: typeof PaymentProviderValue,
  id: string,
): Promise<string[]> {
  const evidence = await signedEvidence(provider, id);
  return [
    ...new Set(
      evidence.flatMap(
        provider === PaymentProvider.WHOP
          ? whopCardLinkKeys
          : stripeCardLinkKeys,
      ),
    ),
  ];
}

export async function recordCardPaymentIdentity(
  paymentId: string,
  keys: readonly string[],
): Promise<void> {
  if (keys.length > 0) {
    await db
      .insert(paymentCardIdentities)
      .values(keys.map((identityKey) => ({ paymentId, identityKey })))
      .onConflictDoNothing();
  }
}

/** Seed approved operator holds with attributable, pre-existing signed card evidence. */
export async function hydrateAccountCardIdentities(
  userId: string,
): Promise<void> {
  const history = await db
    .select({
      id: paymentTransactions.id,
      intent: paymentTransactions.providerPaymentIntentId,
      provider: paymentTransactions.provider,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.userId, userId),
        inArray(paymentTransactions.status, paidStatuses),
      ),
    );
  for (const payment of history) {
    if (payment.intent) {
      await recordCardPaymentIdentity(
        payment.id,
        await cardLinkKeysForPayment(payment.provider, payment.intent),
      );
    }
  }
}
