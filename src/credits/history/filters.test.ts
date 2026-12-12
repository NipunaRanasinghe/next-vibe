/**
 * Credit history filters for every viewer (Flow T-80): direction (credits in
 * vs usage), what usage paid for (message / image / video / audio / tools)
 * and where incoming credits came from (plans and packs / free and bonus /
 * referrals). Rows are written straight into a disposable account's wallet,
 * then read back through the endpoint with each filter.
 * Requires the dev DB, like the other credits repository tests.
 */

import "server-only";

import { eq } from "drizzle-orm";
import { ChatModelId } from "next-vibe/agent/ai-stream/models";
import { IMAGE_GEN_ALIAS } from "next-vibe/agent/image-generation/constants";
import { ImageGenModelId } from "next-vibe/agent/image-generation/models";
import { VIDEO_GEN_ALIAS } from "next-vibe/agent/video-generation/constants";
import { VideoGenModelId } from "next-vibe/agent/video-generation/models";
import { WEB_SEARCH_ALIAS } from "next-vibe/agent/web-search/constants";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { createEndpointLogger } from "next-vibe/logger/server";
import { sendTestRequest } from "next-vibe/tooling/testing/testing-suite/send-test-request";
import {
  createTestUser,
  deleteTestUser,
  type TestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { creditTransactions, creditWallets } from "../db";
import {
  CreditFeature,
  CreditHistoryDirection,
  CreditHistorySource,
  CreditHistoryUsageKind,
  CreditTransactionType,
} from "../enum";
import { scopedTranslation } from "../i18n";
import { CreditRepository } from "../repository";
import definitions, { type CreditsHistoryGetRequestOutput } from "./definition";

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);
const stamp = Date.now();
const DAY = "2025-11-18";

describe("credit history filters", () => {
  let owner: TestUser;
  /** Row id per scenario name */
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const created = await createTestUser(`history-filters-${stamp}@example.com`);
    expect(created.success).toBe(true);
    if (!created.success) {
      return;
    }
    owner = created.data;
    // Creates the account wallet
    const granted = await CreditRepository.addUserCredits(
      owner.user.id,
      1,
      "permanent",
      logger,
      t,
      undefined,
      `history-filters-${stamp}`,
    );
    expect(granted.success).toBe(true);
    const [wallet] = await db
      .select({ id: creditWallets.id })
      .from(creditWallets)
      .where(eq(creditWallets.userId, owner.user.id))
      .limit(1);
    expect(wallet).toBeDefined();
    if (!wallet) {
      return;
    }
    const rows = {
      message: {
        amount: -1,
        type: CreditTransactionType.USAGE,
        modelId: ChatModelId.GPT_5_MINI,
        feature: null,
      },
      image: {
        amount: -2,
        type: CreditTransactionType.USAGE,
        modelId: ImageGenModelId.FLUX_PRO,
        feature: IMAGE_GEN_ALIAS,
      },
      video: {
        amount: -3,
        type: CreditTransactionType.USAGE,
        modelId: Object.values(VideoGenModelId)[0] ?? null,
        feature: VIDEO_GEN_ALIAS,
      },
      audio: {
        amount: -4,
        type: CreditTransactionType.USAGE,
        modelId: null,
        feature: CreditFeature.TEXT_TO_SPEECH,
      },
      tools: {
        amount: -5,
        type: CreditTransactionType.USAGE,
        modelId: null,
        feature: WEB_SEARCH_ALIAS,
      },
      subscription: {
        amount: 100,
        type: CreditTransactionType.SUBSCRIPTION,
        modelId: null,
        feature: null,
      },
      bonus: {
        amount: 50,
        type: CreditTransactionType.PURCHASE,
        modelId: null,
        feature: null,
        metadata: { bonusGrant: true as const },
      },
      freeGrant: {
        amount: 20,
        type: CreditTransactionType.FREE_GRANT,
        modelId: null,
        feature: null,
      },
      referral: {
        amount: 7,
        type: CreditTransactionType.REFERRAL_EARNING,
        modelId: null,
        feature: null,
      },
    };
    const dates: Record<string, Date> = {
      message: new Date(`${DAY}T00:00:00.000Z`),
      audio: new Date(`${DAY}T23:59:59.999Z`),
      tools: new Date("2025-11-17T23:59:59.999Z"),
      referral: new Date("2025-11-19T00:00:00.000Z"),
    };
    for (const [name, row] of Object.entries(rows)) {
      const [inserted] = await db
        .insert(creditTransactions)
        .values({
          walletId: wallet.id,
          amount: row.amount,
          balanceAfter: 0,
          type: row.type,
          modelId: row.modelId,
          feature: row.feature,
          metadata: "metadata" in row ? row.metadata : {},
          createdAt:
            dates[name] ?? new Date(`${DAY}T12:00:00Z`),
        })
        .returning({ id: creditTransactions.id });
      if (inserted) {
        ids[name] = inserted.id;
      }
    }
  });

  afterAll(async () => {
    // Deleting the user cascades to its wallet and ledger rows.
    if (owner) {
      await deleteTestUser(owner.user.id);
    }
  });

  const request = (filter: Partial<CreditsHistoryGetRequestOutput>) =>
    sendTestRequest({
      endpoint: definitions.GET,
      data: { paginationInfo: { page: 1, limit: 100 }, ...filter },
      user: owner.user,
      toolExecutionContext: undefined,
    });

  async function shown(
    filter: Partial<CreditsHistoryGetRequestOutput>,
  ): Promise<string[]> {
    const history = await request(filter);
    expect(history.success, JSON.stringify(history)).toBe(true);
    if (!history.success) {
      return [];
    }
    const names = new Map(Object.entries(ids).map(([name, id]) => [id, name]));
    return history.data.transactions
      .flatMap((row) => {
        const name = names.get(row.id);
        return name ? [name] : [];
      })
      .toSorted();
  }

  async function expectFilteredHistory(
    filter: Partial<CreditsHistoryGetRequestOutput>,
    names: string[],
    totals: { spent: number; granted: number },
    totalCount = names.length,
  ): Promise<void> {
    const history = await request(filter);
    expect(history.success, JSON.stringify(history)).toBe(true);
    if (history.success) {
      expect(history.data.transactions.map((row) => row.id).toSorted()).toEqual(
        names.map((name) => ids[name]).toSorted(),
      );
      expect(history.data.totals).toEqual(totals);
      expect(history.data.paginationInfo.totalCount).toBe(totalCount);
    }
  }

  it("no filter: every row", async () => {
    expect(await shown({})).toEqual(Object.keys(ids).toSorted());
  });

  it("direction splits credits in from usage", async () => {
    expect(await shown({ direction: CreditHistoryDirection.OUT })).toEqual(
      ["audio", "image", "message", "tools", "video"],
    );
    expect(await shown({ direction: CreditHistoryDirection.IN })).toEqual([
      "bonus",
      "freeGrant",
      "referral",
      "subscription",
    ]);
  });

  it("usage kind matches model family or feature", async () => {
    for (const [kind, expected] of [
      [CreditHistoryUsageKind.MESSAGE, ["message"]],
      [CreditHistoryUsageKind.IMAGE, ["image"]],
      [CreditHistoryUsageKind.VIDEO, ["video"]],
      [CreditHistoryUsageKind.AUDIO, ["audio"]],
      [CreditHistoryUsageKind.TOOLS, ["tools"]],
    ] as const) {
      expect(await shown({ usageKind: kind }), kind).toEqual(expected);
    }
  });

  it("includes the full UTC day and returns totals across pages", async () => {
    const range = { from: DAY, to: DAY };
    const totals = { spent: 10, granted: 170 };
    await expectFilteredHistory(
      range,
      ["message", "image", "video", "audio", "subscription", "bonus", "freeGrant"],
      totals,
    );
    await expectFilteredHistory(
      { ...range, paginationInfo: { page: 1, limit: 1 } },
      ["audio"],
      totals,
      7,
    );
    await expectFilteredHistory(
      { ...range, paginationInfo: { page: 8, limit: 1 } },
      [],
      totals,
      7,
    );
    await expectFilteredHistory(
      { from: "2025-11-16", to: "2025-11-16" },
      [],
      { spent: 0, granted: 0 },
    );
  });

  it("intersects dates, direction and usage kind for rows and totals", async () => {
    const range = { from: DAY, to: DAY };
    await expectFilteredHistory(
      { ...range, direction: CreditHistoryDirection.IN },
      ["subscription", "bonus", "freeGrant"],
      { spent: 0, granted: 170 },
    );
    await expectFilteredHistory(
      { ...range, direction: CreditHistoryDirection.OUT },
      ["message", "image", "video", "audio"],
      { spent: 10, granted: 0 },
    );
    for (const [usageKind, name, spent] of [
      [CreditHistoryUsageKind.MESSAGE, "message", 1],
      [CreditHistoryUsageKind.IMAGE, "image", 2],
      [CreditHistoryUsageKind.VIDEO, "video", 3],
      [CreditHistoryUsageKind.AUDIO, "audio", 4],
    ] as const) {
      await expectFilteredHistory(
        { ...range, direction: CreditHistoryDirection.OUT, usageKind },
        [name],
        { spent, granted: 0 },
      );
    }
  });

  it("source splits plan and pack purchases from grants and referrals", async () => {
    expect(await shown({ source: CreditHistorySource.PURCHASE })).toEqual([
      "subscription",
    ]);
    expect(await shown({ source: CreditHistorySource.GRANT })).toEqual([
      "bonus",
      "freeGrant",
    ]);
    expect(await shown({ source: CreditHistorySource.REFERRAL })).toEqual([
      "referral",
    ]);
  });
});
