import { afterAll, beforeAll, expect, it, spyOn } from "bun:test";
import { and, eq, inArray, or } from "drizzle-orm";
import { FETCH_URL_ALIAS } from "next-vibe/agent/fetch-url-content/constants";
import fetchDefinition from "next-vibe/agent/fetch-url-content/definition";
import { FetchUrlContentRepository } from "next-vibe/agent/fetch-url-content/repository";
import { GET as fetchRoute } from "next-vibe/agent/fetch-url-content/route";
import { makeHeadlessContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { success } from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import { runEndpointByName } from "next-vibe/execute-tool/repository/run-endpoint-by-name";
import { REMOTE_ORIGIN_INSTANCE_HEADER } from "next-vibe/execute-tool/constants";
import { remoteConnections, SyncScopeSchema } from "next-vibe/remote-connection/db";
import { UserRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";
import { createTestSessionToken } from "next-vibe/tooling/testing/e2e/auth";
import { sendTestRequest } from "next-vibe/tooling/testing/testing-suite/send-test-request";
import { createTestUser, deleteTestUser, type TestUser } from "next-vibe/tooling/testing/testing-suite/test-users";
import { NextRequest } from "next-vibe/ui/lib/request";

import { BEARER_LEAD_ID_SEPARATOR } from "@/env/constants";

import { creditTransactions, creditWallets } from "./db";
import { deletedAccountReference } from "./deleted-account-reference";
import { CreditTransactionType } from "./enum";
import { CreditUsageChannel, readCreditUsageAttribution } from "./usage-channel";

const logger = createEndpointLogger(false, defaultLocale);
const data = { url: "https://example.com" };
let account: TestUser | undefined;
const testedWallets = new Set<string>();

beforeAll(async () => {
  const created = await createTestUser(`usage-channel-${crypto.randomUUID()}@example.com`);
  if (created.success) {
    account = created.data;
  }
  expect(created.success).toBe(true);
});

afterAll(async () => {
  if (account) {
    await deleteTestUser(account.user.id);
    await db
      .delete(creditWallets)
      .where(or(
        eq(creditWallets.deletedUserRef, deletedAccountReference(account.user.id)),
        inArray(creditWallets.id, [...testedWallets]),
      ));
  }
});

async function usage(account: TestUser): Promise<Map<string, ReturnType<typeof readCreditUsageAttribution>>> {
  const wallets = await db
    .select({ id: creditWallets.id })
    .from(creditWallets)
    .where(or(eq(creditWallets.userId, account.user.id), eq(creditWallets.leadId, account.user.leadId)));
  for (const { id } of wallets) {
    testedWallets.add(id);
  }
  const rows = await db
    .select({ id: creditTransactions.id, metadata: creditTransactions.metadata })
    .from(creditTransactions)
    .where(and(inArray(creditTransactions.walletId, wallets.map(({ id }) => id)), eq(creditTransactions.type, CreditTransactionType.USAGE)));
  return new Map(rows.map(({ id, metadata }) => [id, readCreditUsageAttribution(metadata)]));
}

it("records the platform, authenticated account, task and parent run at the priced endpoint", async () => {
  const customer = account;
  expect(customer).toBeDefined();
  if (!customer) {
    return;
  }
  const fetchUrl = spyOn(FetchUrlContentRepository, "fetchUrl").mockResolvedValue(
    success(fetchDefinition.GET.examples.responses.default),
  );
  const threadId = crypto.randomUUID();
  const taskId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const leadId = customer.user.leadId;
  const tool = FETCH_URL_ALIAS;
  const baseContext = makeHeadlessContext(undefined, undefined, "UTC");
  try {
    let before = await usage(customer);
    const assertCharge = async (
      expected: ReturnType<typeof readCreditUsageAttribution>,
    ): Promise<void> => {
      const after = await usage(customer);
      const inserted = [...after].filter(([id]) => !before.has(id));
      expect(inserted.length).toBeGreaterThan(0);
      for (const [, attribution] of inserted) {
        expect(attribution).toMatchObject(expected);
      }
      before = after;
    };

    for (const user of [
      customer.user,
      { isPublic: true, leadId, roles: [UserRole.PUBLIC] },
    ] satisfies Array<Parameters<typeof sendTestRequest>[0]["user"]>) {
      if (!user) {
        continue;
      }
      const result = await sendTestRequest({
        endpoint: fetchDefinition.GET,
        data,
        user,
        toolExecutionContext: baseContext,
      });
      expect(result.success).toBe(true);
      await assertCharge(user.isPublic
        ? { channel: CreditUsageChannel.INCOGNITO, actorLeadId: leadId }
        : { channel: CreditUsageChannel.WEB });
    }

    const session = await createTestSessionToken(customer.user);
    expect(session.success).toBe(true);
    if (!session.success) {
      return;
    }
    const routeUrl = new URL(`http://localhost:3413/api/${defaultLocale}/vibe/agent/fetch-url-content`);
    routeUrl.searchParams.set("url", data.url);
    const auth = `Bearer ${session.data}${BEARER_LEAD_ID_SEPARATOR}${leadId}`;
    const routeParams = { params: Promise.resolve({ locale: defaultLocale }) };
    const native = await fetchRoute(
      new NextRequest(routeUrl, {
        headers: { authorization: auth, "x-vibe-client-platform": "react-native" },
      }),
      routeParams,
    );
    expect(native.status).toBe(200);
    await assertCharge({ channel: CreditUsageChannel.NATIVE });

    const remoteInstanceLabel = "synthetic-peer";
    const [remote] = await db.insert(remoteConnections).values({
      userId: customer.user.id,
      instanceId: remoteInstanceLabel,
      remoteUrl: "https://example.test",
      token: "synthetic-token",
      leadId,
      isActive: true,
      syncScope: SyncScopeSchema.parse({}),
    }).returning();
    const relayed = await fetchRoute(
      new NextRequest(routeUrl, {
        headers: {
          [REMOTE_ORIGIN_INSTANCE_HEADER]: remoteInstanceLabel,
          authorization: auth,
        },
      }),
      routeParams,
    );
    expect(relayed.status).toBe(200);
    await assertCharge({
      channel: CreditUsageChannel.REMOTE,
      remoteConnectionId: remote.id,
      remoteInstanceLabel,
    });

    const toolPlatforms: Array<Platform.CLI | Platform.MCP> = [Platform.CLI, Platform.MCP];
    for (const platform of toolPlatforms) {
      const result = await runEndpointByName({
        toolName: tool,
        input: data,
        user: customer.user,
        logger,
        locale: defaultLocale,
        platform,
        toolExecutionContext: baseContext,
      });
      expect(result.success).toBe(true);
      await assertCharge({ channel: CreditUsageChannel.CLI_MCP, platform, tool });
    }
    const task = await runEndpointByName({
      toolName: tool,
      input: data,
      user: customer.user,
      logger,
      locale: defaultLocale,
      platform: Platform.CRON,
      toolExecutionContext: { ...baseContext, cronTaskId: taskId },
    });
    expect(task.success).toBe(true);
    await assertCharge({ channel: CreditUsageChannel.TASK, taskId });

    const toolCallId = "synthetic-tool-call";
    const ai = await runEndpointByName({
      toolName: tool,
      input: data,
      user: customer.user,
      logger,
      locale: defaultLocale,
      platform: Platform.AI,
      toolExecutionContext: {
        ...baseContext,
        threadId,
        streamRunId: runId,
        callerToolCallId: toolCallId,
      },
    });
    expect(ai.success).toBe(true);
    await assertCharge({
      channel: CreditUsageChannel.AI_TOOL,
      parentThreadId: threadId,
      parentRunId: runId,
      toolCallId,
    });
  } finally {
    fetchUrl.mockRestore();
  }
});
