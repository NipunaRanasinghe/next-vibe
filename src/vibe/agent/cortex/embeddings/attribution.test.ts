import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  createTestUser,
  deleteTestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";

import { creditHolds, creditTransactions, creditWallets } from "@/credits/db";
import { CreditTransactionType } from "@/credits/enum";
import { scopedTranslation as creditsTranslation } from "@/credits/i18n";
import { CreditRepository } from "@/credits/repository";

import { absorbedCostUsd } from "../../ai-stream/provider-costs/absorbed";
import { providerGenerationAttempts } from "../../ai-stream/provider-costs/db";
import {
  type ProviderCostsDeps,
  ProviderCostsRepository,
} from "../../ai-stream/provider-costs/repository";
import * as fixtureFetch from "../../ai-stream/testing/fetch-cache";
import { agentEnv } from "../../env";
import { ApiProvider } from "../../models/models";
import { cortexNodes } from "../db";
import {
  CORTEX_CREDIT_FEATURE,
  CortexCreditFeature,
  CortexNodeType,
} from "../enum";
import { scopedTranslation as searchTranslation } from "../search/i18n";
import { CortexSearchRepository } from "../search/repository";
import { embedNodeNow } from "./auto-embed";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  embeddingCreditsForCost,
} from "./service";
import { syncVirtualNodeToEmbedding } from "./sync-virtual";

const logger = createEndpointLogger(false, defaultLocale);
const originalKey = agentEnv.OPENROUTER_API_KEY;
const originalDeps = ProviderCostsRepository.deps;
const receiptUsd = 0.000002;
const embedding = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) =>
  i === 0 ? 1 : 0,
);

function localEmbeddingFetch(id?: string): typeof globalThis.fetch {
  return Object.assign(
    (): Promise<Response> =>
      Promise.resolve(
        Response.json({
          id,
          data: [{ embedding, index: 0 }],
          usage: { prompt_tokens: 200, cost: receiptUsd },
        }),
      ),
    { preconnect: (): void => undefined },
  );
}

async function waitForAttempts(threadId: string, count: number) {
  const deadline = Date.now() + 3000;
  for (;;) {
    const rows = await db
      .select()
      .from(providerGenerationAttempts)
      .where(
        and(
          eq(providerGenerationAttempts.threadId, threadId),
          isNotNull(providerGenerationAttempts.endedAt),
        ),
      );
    if (rows.length >= count || Date.now() >= deadline) {
      expect(rows).toHaveLength(count);
      return rows;
    }
    await Bun.sleep(20);
  }
}

async function usageRows(user: JwtPrivatePayloadType) {
  return db
    .select({
      amount: creditTransactions.amount,
      feature: creditTransactions.feature,
      modelId: creditTransactions.modelId,
      providerJobId: creditTransactions.providerJobId,
    })
    .from(creditTransactions)
    .innerJoin(creditWallets, eq(creditTransactions.walletId, creditWallets.id))
    .where(
      and(
        or(
          eq(creditWallets.userId, user.id),
          eq(creditWallets.leadId, user.leadId),
        ),
        eq(creditTransactions.type, CreditTransactionType.USAGE),
      ),
    );
}

afterEach(() => {
  mock.restore();
  agentEnv.OPENROUTER_API_KEY = originalKey;
  ProviderCostsRepository.deps = originalDeps;
});

describe("Cortex embedding attribution", () => {
  it("includes a virtual-file background receipt without a generation ID in absorbed cost", async () => {
    const threadId = crypto.randomUUID();
    const created = await createTestUser(
      `embedding-system-${threadId}@example.com`,
    );
    if (!created.success) {
      return expect.unreachable("The test user must be created");
    }
    const { user } = created.data;
    try {
      agentEnv.OPENROUTER_API_KEY = "local-provider-fixture";
      const fetchSpy = spyOn(
        fixtureFetch,
        "createFixtureFetch",
      ).mockReturnValue(localEmbeddingFetch());
      const path = "/skills/system-attribution.md";
      await syncVirtualNodeToEmbedding(
        user.id,
        path,
        "Background virtual file indexing",
        { ...rootlessToolExecutionContext(), threadId },
        logger,
      );
      const [attempt] = await waitForAttempts(threadId, 1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(attempt).toMatchObject({
        absorptionReason: "system-embedding",
        generationId: null,
        lookupState: "no-id",
        ledgered: false,
        providerCostUsd: receiptUsd,
      });
      expect(
        await absorbedCostUsd({
          from: attempt.startedAt,
          to: new Date(attempt.startedAt.getTime() + 1),
          apiProviders: [ApiProvider.OPENROUTER],
        }),
      ).toBe(receiptUsd);
      expect(await usageRows(user)).toEqual([]);
    } finally {
      await db
        .delete(providerGenerationAttempts)
        .where(eq(providerGenerationAttempts.threadId, threadId));
      await deleteTestUser(user.id);
    }
  });

  it("keeps reserved writes and billable searches tied to their customer usage rows", async () => {
    const threadId = crypto.randomUUID();
    const writeId = `gen-${threadId}-write`;
    const searchId = `gen-${threadId}-search`;
    const created = await createTestUser(
      `embedding-customer-${threadId}@example.com`,
    );
    if (!created.success) {
      return expect.unreachable("The test user must be created");
    }
    const { user } = created.data;
    try {
      const funded = await CreditRepository.addUserCredits(
        user.id,
        10,
        "permanent",
        logger,
        creditsTranslation.scopedT(defaultLocale).t,
      );
      expect(funded.success).toBe(true);
      agentEnv.OPENROUTER_API_KEY = "local-provider-fixture";
      const toolExecutionContext = {
        ...rootlessToolExecutionContext(),
        threadId,
      };
      const fetchSpy = spyOn(fixtureFetch, "createFixtureFetch")
        .mockReturnValueOnce(localEmbeddingFetch(writeId))
        .mockReturnValue(localEmbeddingFetch(searchId));
      const reserveSpy = spyOn(CreditRepository, "reserveModelRequest");
      const path = "/documents/attribution.md";
      const content = "Customer embedding attribution";
      const [node] = await db
        .insert(cortexNodes)
        .values({
          userId: user.id,
          path,
          content,
          nodeType: CortexNodeType.FILE,
        })
        .returning({ id: cortexNodes.id });
      expect(
        await embedNodeNow(node.id, path, content, {
          billCredits: true,
          user,
          locale: defaultLocale,
          logger,
          feature: CortexCreditFeature.WRITE,
          toolExecutionContext,
        }),
      ).toBe(true);
      expect(reserveSpy).toHaveBeenCalledTimes(1);
      const reserveCall = reserveSpy.mock.results[0];
      const reservation =
        reserveCall?.type === "return" ? await reserveCall.value : null;
      if (!reservation?.success || !reservation.data.holdId) {
        return expect.unreachable(
          "The write must reserve a hold before embedding",
        );
      }
      expect(
        await db
          .select()
          .from(creditHolds)
          .where(eq(creditHolds.id, reservation.data.holdId)),
      ).toEqual([]);

      const search = await CortexSearchRepository.search({
        userId: user.id,
        user,
        query: "attribution",
        path: "/documents",
        maxResults: 5,
        logger,
        t: searchTranslation.scopedT(defaultLocale).t,
        locale: defaultLocale,
        toolExecutionContext,
      });
      expect(search).toMatchObject({
        success: true,
        data: { searchMode: "hybrid" },
      });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const attempts = await waitForAttempts(threadId, 2);
      const ledger = await usageRows(user);
      expect(ledger).toHaveLength(2);
      for (const [generationId, feature] of [
        [writeId, CortexCreditFeature.WRITE],
        [searchId, CortexCreditFeature.SEARCH],
      ] satisfies [string, keyof typeof CORTEX_CREDIT_FEATURE][]) {
        expect(
          ledger.find((row) => row.providerJobId === generationId),
        ).toEqual({
          amount: -embeddingCreditsForCost(receiptUsd),
          feature: CORTEX_CREDIT_FEATURE[feature],
          modelId: EMBEDDING_MODEL,
          providerJobId: generationId,
        });
        expect(
          attempts.find((row) => row.generationId === generationId),
        ).toMatchObject({
          absorptionReason: null,
          ledgered: null,
          providerCostUsd: receiptUsd,
        });
      }

      const attemptIds = attempts.map(({ id }) => id);
      // Make only these attempts the oldest due rows in the local test database.
      await db
        .update(providerGenerationAttempts)
        .set({ nextLookupAt: new Date(0) })
        .where(inArray(providerGenerationAttempts.id, attemptIds));
      const lookup = mock<ProviderCostsDeps["lookup"]>((generationId) =>
        Promise.resolve({
          kind: "unavailable",
          reason: "lookup-disabled-outside-production",
          generationId,
          attempts: 0,
          elapsedMs: 0,
          lastFailure: null,
          responseStatuses: [],
        }),
      );
      ProviderCostsRepository.deps = { ...originalDeps, lookup };
      const settled = await ProviderCostsRepository.settle(
        { batchSize: 2, dryRun: false },
        logger,
        defaultLocale,
      );
      expect(settled).toMatchObject({
        success: true,
        data: { ledgered: 2, absorbedCostUsd: 0 },
      });
      expect(lookup).not.toHaveBeenCalled();
      const rows = await db
        .select()
        .from(providerGenerationAttempts)
        .where(inArray(providerGenerationAttempts.id, attemptIds));
      expect(rows.map(({ ledgered }) => ledgered)).toEqual([true, true]);
    } finally {
      await db
        .delete(providerGenerationAttempts)
        .where(eq(providerGenerationAttempts.threadId, threadId));
      await deleteTestUser(user.id);
    }
  });
});
