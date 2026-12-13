import "server-only";

import { eq, sql } from "drizzle-orm";
import { db } from "next-vibe/database";

import { currentCreditUsageChannel } from "../usage-channel-context";
import { creditNativeWalletRuns } from "./db";
import type { NativeWalletRunKey } from "./identity";

type WalletRun = typeof creditNativeWalletRuns.$inferSelect;
type WalletTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface NativeWalletSettlementScope extends NativeWalletRunKey {
  actorId: string;
  modelId: string;
}

export function ownsNativeWalletRun(
  row: WalletRun,
  scope: NativeWalletSettlementScope,
): boolean {
  return (
    row.actorId === scope.actorId &&
    row.threadId === scope.threadId &&
    row.modelId === scope.modelId
  );
}

export async function readNativeWalletRun(
  runId: string,
): Promise<WalletRun | undefined> {
  const [row] = await db
    .select()
    .from(creditNativeWalletRuns)
    .where(eq(creditNativeWalletRuns.runId, runId));
  return row;
}

/** Lock after taking the spending pool lock, for both reservations and debits. */
export async function lockNativeWalletRun(
  tx: WalletTransaction,
  scope: NativeWalletSettlementScope,
): Promise<WalletRun | null> {
  await tx
    .insert(creditNativeWalletRuns)
    .values({ ...scope, usageAttribution: currentCreditUsageChannel() })
    .onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(creditNativeWalletRuns)
    .where(eq(creditNativeWalletRuns.runId, scope.runId))
    .for("update");
  return row && ownsNativeWalletRun(row, scope) ? row : null;
}

export async function recordNativeWalletHold(
  tx: WalletTransaction,
  runId: string,
  holdId: string,
): Promise<void> {
  await tx
    .update(creditNativeWalletRuns)
    .set({
      holdIds: sql`array_append(${creditNativeWalletRuns.holdIds}, ${holdId}::uuid)`,
    })
    .where(eq(creditNativeWalletRuns.runId, runId));
}

export async function recordNativeWalletDebit(
  tx: WalletTransaction,
  runId: string,
  requested: number,
  deducted: number,
): Promise<void> {
  await tx
    .update(creditNativeWalletRuns)
    .set({
      requested: requested.toFixed(6),
      deducted: deducted.toFixed(6),
      partial: deducted < requested,
      holdIds: [],
      settledAt: new Date(),
    })
    .where(eq(creditNativeWalletRuns.runId, runId));
}
