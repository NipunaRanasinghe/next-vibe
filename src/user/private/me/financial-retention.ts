import "server-only";

import { and, eq, inArray, ne, notExists, or, sql } from "drizzle-orm";
import type { db } from "next-vibe/database";
import { leads, userLeadLinks } from "next-vibe/identity/lead/db";

import {
  creditGrantAudit,
  creditTransactions,
  creditWallets,
} from "@/credits/db";
import { deletedAccountReference } from "@/credits/deleted-account-reference";
import {
  paymentDisputes,
  paymentInvoices,
  paymentRefunds,
  paymentTransactions,
} from "@/payment/db";
import { paymentRiskAppeals } from "@/payment/risk/appeal/db";
import {
  cardPaymentBlockDecisions,
  cardPaymentBlockReasons,
} from "@/payment/risk/card-block/db";
import {
  protectiveRefundCases,
  protectiveRefundMemberships,
} from "@/payment/risk/protective-refund/db";
import { subscriptions } from "@/subscription/db";
import { SubscriptionStatus } from "@/subscription/enum";

export async function retainDeletedAccountFinances(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: string,
  leadIds: string[],
): Promise<void> {
  const deletedUserRef = deletedAccountReference(userId);
  // A browser can be linked to more than one account. Archive its wallet
  // only when there is no other account that can still spend from it.
  const exclusiveLeads = leadIds.length
    ? await tx
        .select({ id: leads.id })
        .from(leads)
        .where(
          and(
            inArray(leads.id, leadIds),
            notExists(
              tx
                .select({ id: userLeadLinks.id })
                .from(userLeadLinks)
                .where(
                  and(
                    eq(userLeadLinks.leadId, leads.id),
                    ne(userLeadLinks.userId, userId),
                  ),
                ),
            ),
          ),
        )
        .for("update")
    : [];
  const exclusiveLeadIds = exclusiveLeads.map(({ id }) => id);
  const walletOwner = or(
    eq(creditWallets.userId, userId),
    exclusiveLeadIds.length
      ? inArray(creditWallets.leadId, exclusiveLeadIds)
      : undefined,
  );
  const wallets = await tx
    .update(creditWallets)
    .set({ userId: null, leadId: null, deletedUserRef })
    .where(walletOwner)
    .returning({ id: creditWallets.id });

  // Financial amounts and provider receipts stay. Remove device identifiers,
  // raw account IDs, anti-abuse fingerprints and free-form notes.
  if (wallets.length) {
    await tx
      .update(creditTransactions)
      .set({
        metadata: sql`${creditTransactions.metadata}
          - ARRAY['actorLeadId', 'fromLeadId', 'publicCapUserId', 'publicCapPoolKey',
                  'clusterPrefix', 'clusterFingerprint', 'userId', 'sourceUserId',
                  'sourceUserEmail', 'note']
          - CASE WHEN position(${userId} in ${creditTransactions.metadata}->>'grantKey') > 0
            THEN 'grantKey' ELSE '' END`,
      })
      .where(
        inArray(
          creditTransactions.walletId,
          wallets.map(({ id }) => id),
        ),
      );
  }
  await tx
    .update(creditTransactions)
    .set({
      metadata: sql`${creditTransactions.metadata} - ARRAY['sourceUserId', 'sourceUserEmail']`,
    })
    .where(sql`${creditTransactions.metadata}->>'sourceUserId' = ${userId}`);
  await tx
    .update(creditTransactions)
    .set({ metadata: sql`${creditTransactions.metadata} - 'adminId'` })
    .where(sql`${creditTransactions.metadata}->>'adminId' = ${userId}`);

  await tx
    .update(creditGrantAudit)
    .set({ targetUserId: null, deletedTargetUserRef: deletedUserRef })
    .where(eq(creditGrantAudit.targetUserId, userId));
  await tx
    .update(creditGrantAudit)
    .set({
      actorUserId: null,
      actorLeadId: null,
      deletedActorUserRef: deletedUserRef,
      ip: null,
      remoteUserId: null,
    })
    .where(
      or(
        eq(creditGrantAudit.actorUserId, userId),
        exclusiveLeadIds.length
          ? and(
              sql`${creditGrantAudit.actorUserId} IS NULL`,
              inArray(creditGrantAudit.actorLeadId, exclusiveLeadIds),
            )
          : undefined,
      ),
    );

  const ownerMetadataKeys = sql`ARRAY['userId', 'user_id', 'leadId', 'email', 'name',
    'userEmail', 'userName', 'customerEmail', 'customer_email', 'customerName',
    'customer_name', 'firstName', 'lastName', 'billingAddress', 'address']`;
  await tx
    .update(paymentTransactions)
    .set({
      userId: null,
      deletedUserRef,
      failureMessage: null,
      metadata: sql`${paymentTransactions.metadata} - ${ownerMetadataKeys}`,
    })
    .where(eq(paymentTransactions.userId, userId));
  await tx
    .update(paymentRefunds)
    .set({
      userId: null,
      deletedUserRef,
      metadata: sql`${paymentRefunds.metadata} - ${ownerMetadataKeys}`,
    })
    .where(eq(paymentRefunds.userId, userId));
  await tx
    .update(paymentDisputes)
    .set({
      userId: null,
      deletedUserRef,
      metadata: sql`${paymentDisputes.metadata} - ${ownerMetadataKeys}`,
    })
    .where(eq(paymentDisputes.userId, userId));
  await tx
    .update(paymentInvoices)
    .set({ userId: null, deletedUserRef })
    .where(eq(paymentInvoices.userId, userId));
  await tx
    .update(paymentRiskAppeals)
    .set({ userId: null, deletedUserRef, message: "", reviewNote: null })
    .where(eq(paymentRiskAppeals.userId, userId));
  const retainedCardBlockReason = sql`CASE
    WHEN ${inArray(cardPaymentBlockDecisions.reason, Object.values(cardPaymentBlockReasons))}
      THEN ${cardPaymentBlockDecisions.reason}
    ELSE 'manual_decision'
  END`;
  await tx
    .update(cardPaymentBlockDecisions)
    .set({ userId: null, deletedUserRef, reason: retainedCardBlockReason })
    .where(eq(cardPaymentBlockDecisions.userId, userId));
  await tx
    .update(cardPaymentBlockDecisions)
    .set({
      actorUserId: null,
      deletedActorUserRef: deletedUserRef,
      reason: retainedCardBlockReason,
    })
    .where(eq(cardPaymentBlockDecisions.actorUserId, userId));
  await tx
    .update(protectiveRefundCases)
    .set({ userId: null, deletedUserRef })
    .where(eq(protectiveRefundCases.userId, userId));
  await tx
    .update(protectiveRefundCases)
    .set({ actorUserId: null, deletedActorUserRef: deletedUserRef })
    .where(eq(protectiveRefundCases.actorUserId, userId));
  await tx
    .update(protectiveRefundMemberships)
    .set({ userId: null, deletedUserRef })
    .where(eq(protectiveRefundMemberships.userId, userId));
  await tx
    .update(subscriptions)
    .set({
      userId: null,
      deletedUserRef,
      // Free-form feedback can contain personal data. Keep the structured
      // cancellation reason, trigger, source and dates.
      cancellationFeedback: null,
      cancellationComment: null,
      status: sql`CASE WHEN ${subscriptions.status} = ${SubscriptionStatus.INCOMPLETE_EXPIRED}
        THEN ${subscriptions.status} ELSE ${SubscriptionStatus.CANCELED} END`,
      canceledAt: sql`coalesce(${subscriptions.canceledAt}, now())`,
      endedAt: sql`coalesce(${subscriptions.endedAt}, now())`,
    })
    .where(eq(subscriptions.userId, userId));
}
