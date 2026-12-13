import { eq } from "drizzle-orm";
import { runWsProviderStream } from "next-vibe/agent/ai-stream/repository/relay/receiver";
import streamDefinition from "next-vibe/agent/ai-stream/stream/definition";
import { scopedTranslation as streamTranslation } from "next-vibe/agent/ai-stream/stream/i18n";
import { createE2ECreditUser } from "next-vibe/agent/ai-stream/testing/e2e-credit-user";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  remoteConnections,
  SyncScopeSchema,
} from "next-vibe/remote-connection/db";
import { expect, it } from "vitest";

import { creditTransactions, creditWallets } from "@/credits/db";
import { CreditTransactionType } from "@/credits/enum";
import { scopedTranslation as creditTranslation } from "@/credits/i18n";
import { CreditRepository } from "@/credits/repository";
import { CreditUsageChannel } from "@/credits/usage-channel";
import { runWithCreditUsageChannel } from "@/credits/usage-channel-context";
import { paymentTransactions } from "@/payment/db";
import { PaymentProvider, PaymentStatus } from "@/payment/enum";
import { paymentRiskAssessments } from "@/payment/risk/db";
import { PaymentRiskAction, PaymentRiskLevel } from "@/payment/risk/enum";
import { scopedTranslation as v1Translation } from "@/v1/i18n";
import { anthropicErrorResponse } from "@/v1/shared/anthropic";
import { apiUnlockRequiredError } from "@/v1/shared/gate";
import { openAiErrorResponse } from "@/v1/shared/openai";

import { userApiKeys } from "../db";
import { apiUnlockVerifications } from "./db";
import { ApiVerificationStatus } from "./enum";
import { readRemoteInferenceRestriction } from "./remote-inference";
import {
  apiUnlockConfig,
  getApiUnlockStatus,
  resetApiUnlockCache,
} from "./status";

const locale = defaultLocale;
const logger = createEndpointLogger(false, locale);

it("shares the window across remote and API spending and applies the same approval", async () => {
  const buyer = await createE2ECreditUser("remote-inference-window", 2000);
  const { user } = buyer;
  const instanceId = "fixture-billing-peer";
  const config = apiUnlockConfig();
  const firstPayment = new Date(Date.now() - 3 * 86_400_000);
  try {
    const [payment] = await db
      .insert(paymentTransactions)
      .values({
        userId: user.id,
        provider: PaymentProvider.WHOP,
        status: PaymentStatus.SUCCEEDED,
        amount: "20.00",
        currency: "USD",
        createdAt: firstPayment,
      })
      .returning({ id: paymentTransactions.id });
    const [connection] = await db
      .insert(remoteConnections)
      .values({
        userId: user.id,
        instanceId,
        remoteUrl: "https://example.test",
        leadId: user.leadId,
        token: "fixture-token",
        isActive: true,
        syncScope: SyncScopeSchema.parse({}),
      })
      .returning({ id: remoteConnections.id });
    const attribution = {
      channel: CreditUsageChannel.REMOTE,
      remoteConnectionId: connection.id,
      remoteInstanceLabel: instanceId,
    };
    const { t: creditT } = creditTranslation.scopedT(locale);
    const reserve = (
      desired: number,
      minimum: number,
    ): ReturnType<typeof CreditRepository.reserveModelRequest> =>
      runWithCreditUsageChannel(attribution, () =>
        CreditRepository.reserveModelRequest(
          { user, desired, minimum },
          logger,
          creditT,
          locale,
        ),
      );
    const [wallet] = await db
      .select({ id: creditWallets.id })
      .from(creditWallets)
      .where(eq(creditWallets.userId, user.id));
    const apiCredits = config.windowCredits / 2;
    const remoteCredits = config.windowCredits / 4;
    await db.insert(userApiKeys).values({
      userId: user.id,
      hashedKey: crypto.randomUUID(),
      name: "Fixture old key",
      keyPrefix: "fixture",
      spentTotal: apiCredits,
      revokedAt: new Date(),
    });
    await db.insert(creditTransactions).values([
      {
        walletId: wallet.id,
        amount: -remoteCredits,
        balanceAfter: 1500,
        type: CreditTransactionType.USAGE,
        metadata: { ...attribution, cost: remoteCredits },
      },
      {
        walletId: wallet.id,
        amount: -remoteCredits,
        balanceAfter: 1400,
        type: CreditTransactionType.USAGE,
        metadata: { channel: CreditUsageChannel.WEB, cost: remoteCredits },
      },
    ]);
    expect(await getApiUnlockStatus(user)).toMatchObject({
      windowCreditsUsed: apiCredits + remoteCredits,
      windowCreditLimit: config.windowCredits,
    });
    const reservation = await reserve(config.windowCredits, 1);
    expect(reservation).toMatchObject({
      success: true,
      data: { granted: remoteCredits, inferenceLimited: true },
    });
    if (!reservation.success || !reservation.data.holdId) {
      return;
    }
    const concurrent = await reserve(1, 1);
    expect(concurrent).toMatchObject({
      success: false,
      inferenceAccess: {
        reason: "cap_reached",
        remainingCredits: 0,
        unlocksAt: new Date(
          firstPayment.getTime() + config.cardWaitDays * 86_400_000,
        ).toISOString(),
      },
    });
    await CreditRepository.releaseCreditHolds(
      [reservation.data.holdId],
      logger,
    );

    await db.insert(paymentRiskAssessments).values({
      paymentTransactionId: payment.id,
      level: PaymentRiskLevel.HIGH_UNCLEAR,
      action: PaymentRiskAction.IDENTITY_REVIEW,
      rulesVersion: 1,
      score: 75,
      signals: [],
    });
    const data = streamDefinition.POST.requestSchema.parse({
      ...streamDefinition.POST.examples.requests.default,
      executionContext: { mode: "inference-provider", instanceId },
    });
    if (data.executionContext.mode === "local") {
      return;
    }
    const remote = await runWsProviderStream({
      data,
      executionContext: data.executionContext,
      user,
      locale,
      logger,
      t: streamTranslation.scopedT(locale).t,
    });
    expect(remote).toMatchObject({
      success: false,
      errorType: { errorCode: 402 },
      inferenceAccess: {
        reason: "id_check_required",
        remainingCredits: 0,
        unlocksAt: null,
      },
    });
    const locked = await readRemoteInferenceRestriction(user);
    expect(locked).not.toBeNull();
    if (!locked) {
      return;
    }
    const wire = apiUnlockRequiredError(
      locked,
      new Request("https://example.test/api/v1/models"),
      locale,
      v1Translation.scopedT(locale).t,
    );
    expect(wire.inferenceAccess?.verificationUrl).toBe(
      `https://example.test/${locale}/user/api-keys?verify=1`,
    );
    for (const result of [
      openAiErrorResponse(wire),
      anthropicErrorResponse(wire),
    ]) {
      expect(await result.response.json()).toMatchObject({
        error: { inferenceAccess: wire.inferenceAccess },
      });
    }
    await db.insert(apiUnlockVerifications).values({
      userId: user.id,
      status: ApiVerificationStatus.APPROVED,
      decidedAt: new Date(),
    });
    expect(await readRemoteInferenceRestriction(user)).toBeNull();
    expect((await getApiUnlockStatus(user)).unlocked).toBe(true);
  } finally {
    resetApiUnlockCache(user.id);
    await db
      .delete(paymentTransactions)
      .where(eq(paymentTransactions.userId, user.id));
    await buyer.remove();
  }
}, 60_000);
