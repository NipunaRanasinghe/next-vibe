import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { userApiKeys } from "@/api-keys/db";

import { chatMessages } from "../../agent/chat/db";
import type { db } from "../../database";
import { remoteConnections } from "../../remote-connection/db";
import { cronTasks } from "../../tasks/cron/db";
import { sessions } from "../session/db";

/** Call in the transaction that suspends the account. */
export async function revokeAccountAccess(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: string,
): Promise<void> {
  const now = new Date();
  await tx.delete(sessions).where(eq(sessions.userId, userId));
  await tx
    .update(userApiKeys)
    .set({ revokedAt: now })
    .where(and(eq(userApiKeys.userId, userId), isNull(userApiKeys.revokedAt)));
  await tx
    .update(remoteConnections)
    .set({ isActive: false, token: "", wsConnectedAt: null, updatedAt: now })
    .where(eq(remoteConnections.userId, userId));
  await tx
    .update(cronTasks)
    .set({ enabled: false, updatedAt: now })
    .where(and(eq(cronTasks.userId, userId), eq(cronTasks.enabled, true)));
  await tx
    .update(chatMessages)
    .set({
      metadata: sql`${chatMessages.metadata} - 'isQueued' - 'queuedSettings'`,
    })
    .where(
      and(
        eq(chatMessages.authorId, userId),
        sql`${chatMessages.metadata}->>'isQueued' = 'true'`,
      ),
    );
}
