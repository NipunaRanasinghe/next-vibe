/**
 * Suspended (banned / deactivated) accounts: no login, no live token, no API
 * key. Suspending through the admin user-update path ends sessions and
 * revokes keys at once (incident 2026-11-17: is_banned was never enforced).
 */

import { eq, inArray } from "drizzle-orm";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import {
  isBannedGuestLead,
  watchForAccessRevocation,
} from "next-vibe/identity/auth/account-access";
import {
  AuthRepository,
  isAccountSuspended,
} from "next-vibe/identity/auth/repository";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import {
  activeWsAccounts,
  validateWsSession,
} from "next-vibe/identity/auth/ws-auth";
import { leads } from "next-vibe/identity/lead/db";
import { LeadSource } from "next-vibe/identity/lead/enum";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { sessions } from "next-vibe/identity/session/db";
import { users } from "next-vibe/identity/user/db";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  remoteConnections,
  SyncScopeSchema,
} from "next-vibe/remote-connection/db";
import { RemoteConnectionRepository } from "next-vibe/remote-connection/repository";
import { cronTasks } from "next-vibe/tasks/cron/db";
import { resolveTaskOwnerUser } from "next-vibe/tasks/cron/resolve-task-user";
import { CronTaskPriority, TaskCategory } from "next-vibe/tasks/enum";
import { clearLoginAttempts } from "next-vibe/tooling/testing/testing-suite/login-attempts";
import { resolveTestAdminUser } from "next-vibe/tooling/testing/testing-suite/resolve-test-user";
import { sendTestRequest } from "next-vibe/tooling/testing/testing-suite/send-test-request";
import {
  createTestUser,
  deleteTestUser,
  TEST_USER_PASSWORD,
} from "next-vibe/tooling/testing/testing-suite/test-users";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { userApiKeys } from "@/api-keys/db";
import { findActiveKey, generateApiKey } from "@/api-keys/keys";
import { UserByIdRepository } from "@/users/user/[id]/repository";

import loginEndpoints from "./definition";

const logger = createEndpointLogger(false, defaultLocale);
const TIMEOUT_MS = 60_000;

describe("suspended accounts", () => {
  let admin: JwtPrivatePayloadType;
  let userId = "";
  let leadId = "";
  const guestIds = [crypto.randomUUID(), crypto.randomUUID()];
  const email = `suspended-${String(Date.now())}@example-test.invalid`;

  beforeAll(async () => {
    admin = await resolveTestAdminUser();
    const created = await createTestUser(email);
    expect(created.success, JSON.stringify(created)).toBe(true);
    if (created.success && !created.data.user.isPublic) {
      userId = created.data.user.id;
      leadId = created.data.user.leadId;
    }
  }, TIMEOUT_MS);

  afterAll(async () => {
    await clearLoginAttempts(email);
    await db.delete(leads).where(inArray(leads.id, guestIds));
    if (userId) {
      await deleteTestUser(userId);
    }
  });

  async function login(): Promise<
    Awaited<ReturnType<typeof sendTestRequest<typeof loginEndpoints.POST>>>
  > {
    return await sendTestRequest({
      toolExecutionContext: undefined,
      endpoint: loginEndpoints.POST,
      data: { email, password: TEST_USER_PASSWORD, rememberMe: false },
      user: { isPublic: true, leadId, roles: [UserPermissionRole.PUBLIC] },
    });
  }

  it(
    "admin ban revokes existing sessions, API keys, remote access, cron, and matching guests",
    async () => {
      expect((await login()).success).toBe(true);
      const generated = generateApiKey();
      await db.insert(userApiKeys).values({
        userId,
        name: "suspend-test",
        keyPrefix: generated.keyPrefix,
        hashedKey: generated.hashedKey,
      });
      expect(await isAccountSuspended(userId)).toBe(false);
      const [oldSession] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.userId, userId));
      expect(oldSession).toBeDefined();
      const instanceId = "suspend-fixture";
      await db.insert(remoteConnections).values({
        userId,
        instanceId,
        remoteUrl: "https://peer.example",
        token: "fixture-token",
        leadId,
        syncScope: SyncScopeSchema.parse({}),
      });
      const taskId = crypto.randomUUID();
      await db.insert(cronTasks).values({
        id: taskId,
        userId,
        shortId: taskId.slice(0, 8),
        routeId: "fixture",
        displayName: "Fixture",
        category: TaskCategory.MAINTENANCE,
        priority: CronTaskPriority.LOW,
        schedule: "0 0 1 1 *",
      });
      const guestIp = "9.90.91.92";
      const userAgent = "Example security test browser";
      await db
        .update(leads)
        .set({ ipAddress: guestIp, userAgent })
        .where(eq(leads.id, leadId));
      await db.insert(leads).values(
        guestIds.map((id, index): typeof leads.$inferInsert => ({
          id,
          businessName: "Guest fixture",
          source: LeadSource.WEBSITE,
          country: "GLOBAL",
          language: "en",
          ipAddress: guestIp,
          userAgent: index === 0 ? userAgent : "Another fixture browser",
        })),
      );
      const owner = { type: "user", userId } satisfies {
        type: "user";
        userId: string;
      };
      expect(
        await resolveTaskOwnerUser(owner, defaultLocale, logger),
      ).not.toBeNull();
      expect(await activeWsAccounts([userId])).toEqual(new Set([userId]));
      expect(await isBannedGuestLead(leadId)).toBe(false);

      const banned = await UserByIdRepository.updateUser(
        { isBanned: true, bannedReason: "test" },
        { id: userId },
        admin,
        logger,
        defaultLocale,
      );
      expect(banned.success, JSON.stringify(banned)).toBe(true);
      expect(await isAccountSuspended(userId)).toBe(true);
      expect(
        await db.select().from(sessions).where(eq(sessions.userId, userId)),
      ).toHaveLength(0);
      expect(await findActiveKey(generated.plaintext)).toBeUndefined();
      expect(
        await AuthRepository.authenticateUserByEmail(
          email,
          defaultLocale,
          logger,
        ),
      ).toMatchObject({ success: false });
      expect(
        await AuthRepository.createCliToken(userId, defaultLocale, logger),
      ).toMatchObject({
        success: false,
      });
      if (oldSession) {
        expect(
          await validateWsSession(
            oldSession.token,
            userId,
            defaultLocale,
            logger,
          ),
        ).toBeNull();
        expect(
          await AuthRepository.validateSession(
            oldSession.token,
            userId,
            defaultLocale,
            logger,
          ),
        ).toBeNull();
      }
      expect(await activeWsAccounts([userId])).toEqual(new Set());
      expect(
        await resolveTaskOwnerUser(owner, defaultLocale, logger),
      ).toBeNull();
      expect(
        await db
          .select({ enabled: cronTasks.enabled })
          .from(cronTasks)
          .where(eq(cronTasks.id, taskId)),
      ).toEqual([{ enabled: false }]);
      expect(
        await RemoteConnectionRepository.getConnectionTransportForInstance(
          userId,
          instanceId,
        ),
      ).toBeNull();
      expect(
        await db
          .select({
            active: remoteConnections.isActive,
            token: remoteConnections.token,
          })
          .from(remoteConnections)
          .where(eq(remoteConnections.userId, userId)),
      ).toEqual([{ active: false, token: "" }]);
      expect(await isBannedGuestLead(leadId)).toBe(true);
      expect(await Promise.all(guestIds.map(isBannedGuestLead))).toEqual([
        true,
        false,
      ]);
      const stopped = Promise.withResolvers<boolean>();
      const stopWatching = watchForAccessRevocation(
        () => isAccountSuspended(userId),
        () => stopped.resolve(true),
        logger,
      );
      try {
        expect(
          await Promise.race([
            stopped.promise,
            Bun.sleep(8_000).then(() => false),
          ]),
        ).toBe(true);
      } finally {
        stopWatching();
      }

      const refused = await login();
      expect(refused.success).toBe(false);
      if (!refused.success) {
        expect(refused.errorType?.errorCode).toBe(
          ErrorResponseTypes.FORBIDDEN.errorCode,
        );
      }

      await db
        .update(users)
        .set({ isBanned: false })
        .where(eq(users.id, userId));
      expect((await login()).success).toBe(true);
      expect(await isBannedGuestLead(leadId)).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    "deactivated accounts are suspended too",
    async () => {
      await db
        .update(users)
        .set({ isActive: false })
        .where(eq(users.id, userId));
      try {
        expect(await isAccountSuspended(userId)).toBe(true);
        expect((await login()).success).toBe(false);
      } finally {
        await db
          .update(users)
          .set({ isActive: true })
          .where(eq(users.id, userId));
      }
    },
    TIMEOUT_MS,
  );
});
