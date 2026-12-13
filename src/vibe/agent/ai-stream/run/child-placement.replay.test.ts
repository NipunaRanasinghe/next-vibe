import { afterEach, beforeAll, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { DefaultFolderId, makeHeadlessContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { pgliteReady } from "next-vibe/database/client";
import { createEndpointLogger } from "next-vibe/logger/server";

import { leads, userLeadLinks } from "next-vibe/identity/lead/db";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { userRoles, users } from "next-vibe/identity/user/db";
import { CreditRepository } from "@/credits/repository";
import { scopedTranslation as creditsTranslation } from "@/credits/i18n";
import { agentUsageLedger } from "../../usage-meter/db";
import { createE2EUser } from "../../chat/testing/e2e-seed";
import { chatFolders, chatThreads } from "../../chat/db";
import { ChatModelId } from "../models";
import { isolateNativeIndexing } from "../providers/native-agent/tests/replay-user";
import { AiStreamRepository } from "../repository";
import { scopedTranslation } from "../stream/i18n";
import { seedFixtureThread } from "../testing/fixture-seed";
import { fixtures } from "../testing/fixtures.db";
import endpoints from "./definition";

const cleanup: Array<() => Promise<void>> = [];
const logger = createEndpointLogger(false, defaultLocale);
isolateNativeIndexing();
beforeAll(async () => {
  await pgliteReady;
});
afterEach(async () => {
  for (const remove of cleanup.splice(0).reverse()) {
    await remove();
  }
});

const recordings = [
  {model:ChatModelId.NATIVE_CLAUDE_HAIKU,promptTokens:28660,completionTokens:15},
  {model:ChatModelId.NATIVE_CODEX_SOL,promptTokens:21267,completionTokens:9},
  {model:ChatModelId.NATIVE_AGY_NEON,promptTokens:16312,completionTokens:85},
];

for (const {model,promptTokens,completionTokens} of recordings) {
it.skipIf(process.env.VIBE_FIXTURE_REPLAY_ONLY !== "1")(
  `replays ${model} from a private parent and persists the recorded reply in its own background folder`,
  async () => {
    const { user } = await createE2EUser(`child-replay-${crypto.randomUUID()}@example.invalid`);
    cleanup.push(async () => {
      await db.delete(agentUsageLedger).where(eq(agentUsageLedger.actorId, user.id));
      await db.delete(userRoles).where(eq(userRoles.userId, user.id));
      await db.delete(userLeadLinks).where(eq(userLeadLinks.userId, user.id));
      await db.delete(users).where(eq(users.id, user.id));
      await db.delete(leads).where(eq(leads.id, user.leadId));
    });
    user.roles.push(UserPermissionRole.ADMIN);
    await db.insert(userRoles).values({ userId: user.id, role: UserPermissionRole.ADMIN });
    const credit = await CreditRepository.addUserCredits(
      user.id,
      100,
      "permanent",
      logger,
      creditsTranslation.scopedT(defaultLocale).t,
    );
    expect(credit.success).toBe(true);
    const parentId = crypto.randomUUID();
    cleanup.push(async () => {
      await db.delete(fixtures).where(eq(fixtures.threadId, parentId));
    });
    await db
      .insert(chatThreads)
      .values({
        id: parentId,
        userId: user.id,
        title: "Parent",
        rootFolderId: DefaultFolderId.PRIVATE,
      });
    await seedFixtureThread(parentId, "native-subscription-smoke", false);
    const prompt = "Reply with exactly NATIVE_PARITY_OK. Use no tools.";
    const context = makeHeadlessContext(undefined, undefined, "UTC");
    context.rootFolderId = DefaultFolderId.PRIVATE;
    context.callerToolCallId = "synthetic-child-dispatch";
    context.threadId = parentId;
    context.fixtureScopeId = parentId;
    const result = await AiStreamRepository.runAndWait({
      user,
      logger,
      locale: defaultLocale,
      t: scopedTranslation.scopedT(defaultLocale).t,
      toolExecutionContext: context,
      data: endpoints.POST.requestSchema.parse({
        prompt,
        model,
        rootFolderId: DefaultFolderId.PRIVATE,
        excludeMemories: true,
        availableTools: [],
      }),
    });
    expect(result).toMatchObject({
      success: true,
      data: { text: "NATIVE_PARITY_OK", promptTokens, completionTokens },
    });
    if (!result.success || !result.data.threadId) return;
    const [child] = await db
      .select({
        owner: chatThreads.userId,
        parent: chatThreads.parentThreadId,
        root: chatThreads.rootFolderId,
        origin: chatThreads.originInstanceId,
        loop: chatThreads.loopInstanceId,
        folder: chatFolders.name,
        folderOwner: chatFolders.userId,
        folderRoot: chatFolders.rootFolderId,
      })
      .from(chatThreads)
      .innerJoin(chatFolders, eq(chatFolders.id, chatThreads.folderId))
      .where(eq(chatThreads.id, result.data.threadId));
    expect(child).toEqual({
      owner: user.id,
      parent: parentId,
      root: DefaultFolderId.BACKGROUND,
      origin: null,
      loop: null,
      folder: prompt,
      folderOwner: user.id,
      folderRoot: DefaultFolderId.BACKGROUND,
    });
    const [played] = await db.select().from(fixtures).where(eq(fixtures.threadId, parentId));
    expect(played?.counter).toBe(1);
  },
);
}
