/**
 * API unlock rules (card fraud, 2026-12-04): pure decisions for every case,
 * then the real chain on the real DB: payment records -> status -> /v1 gate
 * (402 api_unlock_required at the total cap) -> ID check upload -> admin
 * decision. Inference runs through a fake runner; review mails go to the
 * test mail sink; mailbox deletion is stubbed.
 */

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { eq, inArray } from "drizzle-orm";
import { simpleParser } from "mailparser";
import {
  createE2ECreditUser,
  type E2ECreditUser,
} from "next-vibe/agent/ai-stream/testing/e2e-credit-user";
import { getEnvAvailability } from "next-vibe/agent/env-availability";
import { isUncensoredContent } from "next-vibe/agent/models/uncensored-consent/constants";
import { rootlessToolExecutionContext } from "next-vibe/core/execution-context";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { createEndpointLogger } from "next-vibe/logger/server";
import { resolveTestAdminUser } from "next-vibe/tooling/testing/testing-suite/resolve-test-user";
import { sendTestRequest } from "next-vibe/tooling/testing/testing-suite/send-test-request";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { creditTransactions, creditWallets } from "@/credits/db";
import { CreditTransactionType } from "@/credits/enum";
import { CreditUsageChannel } from "@/credits/usage-channel";
import { MAIL_SINK_DIR } from "@/messenger/providers/email/mail-sink";
import { paymentRefunds, paymentTransactions } from "@/payment/db";
import {
  CheckoutMode,
  PaymentProvider,
  PaymentStatus,
  RefundStatus,
} from "@/payment/enum";
import { paymentRiskAssessments } from "@/payment/risk/db";
import { PaymentRiskAction, PaymentRiskLevel } from "@/payment/risk/enum";
import { paymentRiskIdCheckEvents } from "@/payment/risk/id-check/db";
import idCheckEndpoints from "@/payment/risk/id-check/definition";
import { subscriptions } from "@/subscription/db";
import { SubscriptionPlan, SubscriptionStatus } from "@/subscription/enum";

import { V1ChatCompletionsRepository } from "../../v1/chat/completions/repository";
import { scopedTranslation as v1ScopedTranslation } from "../../v1/i18n";
import { gateApiKeyRequest } from "../../v1/shared/gate";
import type { InferenceRunner } from "../../v1/shared/inference";
import { listUserChatModels } from "../../v1/shared/models";
import { mockV1Providers } from "../../v1/test-providers";
import { ApiKeyAuth } from "../auth";
import { userApiKeys } from "../db";
import apiKeysEndpoints from "../definition";
import { resetRateLimit } from "../keys";
import keyReviewEndpoints from "../review/definition";
import { recordKeySpend } from "../spend";
import appealEndpoints from "./appeal/definition";
import { apiUnlockCodes, apiUnlockVerifications } from "./db";
import unlockEndpoints from "./definition";
import {
  ApiUnlockHold,
  ApiUnlockSource,
  ApiVerificationDecision,
  ApiVerificationKind,
  ApiVerificationRejectReason,
  ApiVerificationStatus,
  IdDocumentType,
} from "./enum";
import { scopedTranslation } from "./i18n";
import { ApiUnlockRepository, decodeUpload, sniffUpload } from "./repository";
import { buildReviewMailLines } from "./review-mail";
import {
  type ApiUnlockFacts,
  createSelfieCode,
  decideApiUnlock,
  decideAppeal,
  isSelfieCodeLive,
  selfieCodeExpiresAt,
} from "./rules";
import {
  apiUnlockConfig,
  getApiUnlockStatus,
  getLiveSelfieCode,
  issueSelfieCode,
  resetApiUnlockCache,
} from "./status";

const DAY = 86_400_000;
const NOW = new Date("2026-12-04T12:00:00Z");
const CONFIG = {
  cardWaitDays: 14,
  windowCredits: 800,
  idCheckEnabled: true,
};

function facts(overrides: Partial<ApiUnlockFacts>): ApiUnlockFacts {
  return {
    isAdmin: false,
    hasElevatedPaymentRisk: false,
    firstCardPaymentAt: null,
    lastRefundOrDisputeAt: null,
    firstCardPaymentAfterRefundAt: null,
    latestVerification: null,
    hasRejectedVerification: false,
    trustedCredits: 0,
    apiSpentTotal: 0,
    apiSpentInWindow: 0,
    ...overrides,
  };
}

describe("unlock rules", () => {
  it("elevated payment risk has no automatic unlock or credit allowance", () => {
    const oldPayment = new Date(NOW.getTime() - 30 * DAY);
    const risk = facts({
      hasElevatedPaymentRisk: true,
      firstCardPaymentAt: oldPayment,
      trustedCredits: 1_000,
    });
    const hold = {
      unlocked: false,
      source: ApiUnlockSource.LOCKED,
      hold: ApiUnlockHold.PAYMENT_RISK,
      unlocksAt: null,
      allowanceRemaining: 0,
      windowCreditsLeft: 0,
      trustedCreditsLeft: 0,
    };
    expect(decideApiUnlock(risk, CONFIG, NOW)).toEqual(hold);
    expect(
      decideApiUnlock(
        { ...risk, firstCardPaymentAt: null, isAdmin: true },
        CONFIG,
        NOW,
      ),
    ).toEqual(hold);
    expect(
      decideApiUnlock(
        { ...risk, latestVerification: ApiVerificationStatus.APPROVED },
        CONFIG,
        NOW,
      ),
    ).toEqual({ unlocked: true, source: ApiUnlockSource.VERIFIED });
  });

  it("charges one allowance throughout the full window and unlocks at its exact end", () => {
    const first = new Date(NOW.getTime() - 2 * DAY);
    const spent = facts({ firstCardPaymentAt: first, apiSpentInWindow: 50 });
    const ends = first.getTime() + CONFIG.cardWaitDays * DAY;
    const decision = decideApiUnlock(spent, CONFIG, NOW);
    expect(decision.unlocked).toBe(false);
    if (decision.unlocked) {
      return;
    }
    expect(decision.unlocksAt?.getTime()).toBe(ends);
    expect(decision.hold).toBeNull();
    expect(decision.windowCreditsLeft).toBe(750);
    expect(decision.allowanceRemaining).toBe(750);
    expect(decideApiUnlock(spent, CONFIG, new Date(ends - 1))).toMatchObject({
      unlocked: false,
      allowanceRemaining: 750,
    });
    expect(decideApiUnlock(spent, CONFIG, new Date(ends))).toEqual({
      unlocked: true,
      source: ApiUnlockSource.WAITING_PERIOD,
    });
  });

  it("card, old account (grandfathered): unlocked by the waiting period", () => {
    expect(
      decideApiUnlock(
        facts({ firstCardPaymentAt: new Date(NOW.getTime() - 30 * DAY) }),
        CONFIG,
        NOW,
      ),
    ).toEqual({ unlocked: true, source: ApiUnlockSource.WAITING_PERIOD });
  });

  it("crypto only or gifted only (no card payment): unlocked at once", () => {
    expect(
      decideApiUnlock(facts({ trustedCredits: 1000 }), CONFIG, NOW),
    ).toEqual({ unlocked: true, source: ApiUnlockSource.NO_CARD_PAYMENT });
  });

  it("card plus crypto/gifted credits: trusted credits stay usable in full", () => {
    const decision = decideApiUnlock(
      facts({
        firstCardPaymentAt: NOW,
        trustedCredits: 1000,
        apiSpentTotal: 300,
        apiSpentInWindow: 800,
      }),
      CONFIG,
      NOW,
    );
    expect(decision.unlocked).toBe(false);
    if (!decision.unlocked) {
      expect(decision.windowCreditsLeft).toBe(0);
      expect(decision.trustedCreditsLeft).toBe(700);
      expect(decision.allowanceRemaining).toBe(700);
    }
  });

  it("approved ID check: unlocked even right after the first card payment", () => {
    expect(
      decideApiUnlock(
        facts({
          firstCardPaymentAt: NOW,
          latestVerification: ApiVerificationStatus.APPROVED,
        }),
        CONFIG,
        NOW,
      ),
    ).toEqual({ unlocked: true, source: ApiUnlockSource.VERIFIED });
  });

  it("rejected ID check: the waiting period never unlocks the account", () => {
    const decision = decideApiUnlock(
      facts({
        firstCardPaymentAt: new Date(NOW.getTime() - 30 * DAY),
        latestVerification: ApiVerificationStatus.REJECTED,
        hasRejectedVerification: true,
      }),
      CONFIG,
      NOW,
    );
    expect(decision.unlocked).toBe(false);
    if (!decision.unlocked) {
      expect(decision.unlocksAt).toBeNull();
      expect(decision.hold).toBe(ApiUnlockHold.REJECTED_CHECK);
    }
  });

  it("a pending appeal after a rejection does not restart the waiting period", () => {
    const decision = decideApiUnlock(
      facts({
        firstCardPaymentAt: new Date(NOW.getTime() - 30 * DAY),
        latestVerification: ApiVerificationStatus.PENDING,
        hasRejectedVerification: true,
      }),
      CONFIG,
      NOW,
    );
    expect(decision.unlocked).toBe(false);
  });

  it("an approved appeal unlocks despite the earlier rejection", () => {
    expect(
      decideApiUnlock(
        facts({
          firstCardPaymentAt: NOW,
          latestVerification: ApiVerificationStatus.APPROVED,
          hasRejectedVerification: true,
        }),
        CONFIG,
        NOW,
      ),
    ).toEqual({ unlocked: true, source: ApiUnlockSource.VERIFIED });
  });

  it("refund or dispute: locked until the next card payment, no automatic unlock", () => {
    const decision = decideApiUnlock(
      facts({
        firstCardPaymentAt: new Date(NOW.getTime() - 30 * DAY),
        lastRefundOrDisputeAt: new Date(NOW.getTime() - 2 * DAY),
      }),
      CONFIG,
      NOW,
    );
    expect(decision.unlocked).toBe(false);
    if (!decision.unlocked) {
      expect(decision.unlocksAt).toBeNull();
      expect(decision.hold).toBe(ApiUnlockHold.AWAITING_CARD_PAYMENT);
      expect(decision.windowCreditsLeft).toBe(800);
    }
  });

  it("a card payment after a refund starts a fresh waiting period", () => {
    const again = new Date(NOW.getTime() - DAY);
    const decision = decideApiUnlock(
      facts({
        firstCardPaymentAt: new Date(NOW.getTime() - 30 * DAY),
        lastRefundOrDisputeAt: new Date(NOW.getTime() - 2 * DAY),
        firstCardPaymentAfterRefundAt: again,
      }),
      CONFIG,
      NOW,
    );
    expect(decision.unlocked).toBe(false);
    if (!decision.unlocked) {
      expect(decision.unlocksAt?.getTime()).toBe(
        again.getTime() + CONFIG.cardWaitDays * DAY,
      );
      expect(decision.hold).toBeNull();
    }
    expect(
      decideApiUnlock(
        facts({
          firstCardPaymentAt: new Date(NOW.getTime() - 30 * DAY),
          lastRefundOrDisputeAt: new Date(NOW.getTime() - 20 * DAY),
          firstCardPaymentAfterRefundAt: new Date(
            NOW.getTime() - (CONFIG.cardWaitDays + 1) * DAY,
          ),
        }),
        CONFIG,
        NOW,
      ),
    ).toEqual({ unlocked: true, source: ApiUnlockSource.WAITING_PERIOD });
  });

  it("refund plus crypto credits: crypto stays usable on the API in full", () => {
    const decision = decideApiUnlock(
      facts({
        firstCardPaymentAt: new Date(NOW.getTime() - 30 * DAY),
        lastRefundOrDisputeAt: NOW,
        trustedCredits: 500,
      }),
      CONFIG,
      NOW,
    );
    expect(decision.unlocked).toBe(false);
    if (!decision.unlocked) {
      expect(decision.trustedCreditsLeft).toBe(500);
    }
  });

  it("an approved ID check unlocks after a refund too", () => {
    expect(
      decideApiUnlock(
        facts({
          firstCardPaymentAt: NOW,
          lastRefundOrDisputeAt: NOW,
          latestVerification: ApiVerificationStatus.APPROVED,
        }),
        CONFIG,
        NOW,
      ),
    ).toEqual({ unlocked: true, source: ApiUnlockSource.VERIFIED });
  });

  it("admins are never limited", () => {
    expect(
      decideApiUnlock(
        facts({ isAdmin: true, firstCardPaymentAt: NOW }),
        CONFIG,
        NOW,
      ),
    ).toEqual({ unlocked: true, source: ApiUnlockSource.ADMIN });
  });
});

describe("appeal rules", () => {
  const base = {
    unlocked: false,
    hasRejectedVerification: true,
    hasPending: false,
    lastAppealDecidedAt: null,
  };

  it("the first appeal is possible right after the rejection", () => {
    expect(decideAppeal(base, 7, NOW)).toEqual({ allowed: true });
  });

  it("no appeal without a rejection or when already unlocked", () => {
    expect(
      decideAppeal({ ...base, hasRejectedVerification: false }, 7, NOW),
    ).toEqual({ allowed: false, reason: "notRejected", availableAt: null });
    expect(decideAppeal({ ...base, unlocked: true }, 7, NOW)).toEqual({
      allowed: false,
      reason: "unlocked",
      availableAt: null,
    });
  });

  it("at most one open appeal", () => {
    expect(decideAppeal({ ...base, hasPending: true }, 7, NOW)).toEqual({
      allowed: false,
      reason: "pending",
      availableAt: null,
    });
  });

  it("a further appeal only 7 days after the last decision", () => {
    const decided = new Date(NOW.getTime() - 3 * DAY);
    expect(
      decideAppeal({ ...base, lastAppealDecidedAt: decided }, 7, NOW),
    ).toEqual({
      allowed: false,
      reason: "cooldown",
      availableAt: new Date(decided.getTime() + 7 * DAY),
    });
    expect(
      decideAppeal(
        { ...base, lastAppealDecidedAt: new Date(NOW.getTime() - 7 * DAY) },
        7,
        NOW,
      ),
    ).toEqual({ allowed: true });
  });
});

describe("selfie code", () => {
  it("is the prefix plus four digits, zero padded", () => {
    expect(createSelfieCode("UB-", () => 7)).toBe("UB-0007");
    expect(createSelfieCode("UB-", () => 4821)).toBe("UB-4821");
    for (let i = 0; i < 50; i++) {
      expect(
        createSelfieCode("UB-", (max) => Math.floor(Math.random() * max)),
      ).toMatch(/^UB-\d{4}$/);
    }
  });

  it("expires 24 hours after it was issued", () => {
    const expires = selfieCodeExpiresAt(NOW, 24);
    expect(expires.getTime()).toBe(NOW.getTime() + DAY);
    expect(isSelfieCodeLive(expires, new Date(expires.getTime() - 1))).toBe(
      true,
    );
    expect(isSelfieCodeLive(expires, expires)).toBe(false);
  });

  it("is in the review mail so the reviewer can compare it", () => {
    const lines = buildReviewMailLines({
      verificationId: "00000000-0000-0000-0000-000000000000",
      kind: ApiVerificationKind.ID_CHECK,
      userId: "00000000-0000-0000-0000-000000000001",
      email: "buyer@example.com",
      accountName: "Buyer",
      accountCreatedAt: NOW,
      documentType: IdDocumentType.PASSPORT,
      document: {
        bytes: Buffer.from("x"),
        mime: "image/png",
        extension: "png",
      },
      selfie: { bytes: Buffer.from("y"), mime: "image/png", extension: "png" },
      sameDocumentAccounts: 0,
      payments: [],
      appealMessage: null,
      lastRejectReason: null,
      selfieCode: "UB-4821",
    });
    expect(lines.some((line) => line.includes("UB-4821"))).toBe(true);
  });
});

describe("upload checks", () => {
  const png = Buffer.from(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000",
    "hex",
  );
  it("recognizes files by content, not by name", () => {
    expect(sniffUpload(png, true)?.mime).toBe("image/png");
    expect(sniffUpload(Buffer.from("%PDF-1.7 ..."), true)?.mime).toBe(
      "application/pdf",
    );
    expect(sniffUpload(Buffer.from("%PDF-1.7 ..."), false)).toBeNull();
    expect(sniffUpload(Buffer.from("<html>"), true)).toBeNull();
  });
  it("decodes base64 and data URLs, rejects empty input", () => {
    expect(decodeUpload(png.toString("base64"))?.equals(png)).toBe(true);
    expect(
      decodeUpload(`data:image/png;base64,${png.toString("base64")}`)?.equals(
        png,
      ),
    ).toBe(true);
    expect(decodeUpload("")).toBeNull();
  });
});

const logger = createEndpointLogger(false, defaultLocale);
const { t: v1T } = v1ScopedTranslation.scopedT(defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);
const errorBody = z.object({
  error: z.object({ code: z.string().nullable(), message: z.string() }),
});
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==";

const fakeRunner: InferenceRunner = {
  generate: () =>
    Promise.resolve({
      text: "ok",
      toolCalls: [],
      parts: [{ type: "text", text: "ok" }],
      finishReason: "stop",
      usage: {
        inputTokens: 200,
        outputTokens: 20,
        cachedInputTokens: 0,
        reasoningTokens: 0,
      },
    }),
  async *stream() {
    yield { type: "text", text: "ok" };
    yield {
      type: "finish",
      finishReason: "stop",
      usage: {
        inputTokens: 200,
        outputTokens: 20,
        cachedInputTokens: 0,
        reasoningTokens: 0,
      },
    };
  },
};

async function complete(bearer: string, model: string): Promise<Response> {
  const body = { model, messages: [{ role: "user" as const, content: "hi" }] };
  const request = new Request(
    "http://localhost/api/en-US/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearer}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
  const auth = await ApiKeyAuth.authenticateRequest(
    request,
    defaultLocale,
    logger,
  );
  if (!auth?.success || auth.data.isPublic) {
    expect(auth?.success && !auth.data.isPublic).toBe(true);
    return new Response(null, { status: 401 });
  }
  const out = await V1ChatCompletionsRepository.complete({
    data: body,
    user: auth.data,
    locale: defaultLocale,
    logger,
    request,
    t: v1T,
    toolExecutionContext: rootlessToolExecutionContext(),
    runner: fakeRunner,
  });
  return out.response;
}

async function createKey(user: JwtPrivatePayloadType): Promise<{
  id: string;
  key: string;
}> {
  const res = await sendTestRequest({
    endpoint: apiKeysEndpoints.POST,
    data: { name: "unlock test", acceptProviderPolicies: true },
    user,
    toolExecutionContext: undefined,
  });
  expect(res.success, JSON.stringify(res)).toBe(true);
  return res.success
    ? { id: res.data.id, key: res.data.key }
    : { id: "", key: "" };
}

async function keyGate(
  key: string,
  user: JwtPrivatePayloadType,
  options: Parameters<typeof gateApiKeyRequest>[5],
): ReturnType<typeof gateApiKeyRequest> {
  const request = new Request("http://localhost/api/en-US/v1/models", {
    headers: { Authorization: `Bearer ${key}` },
  });
  return gateApiKeyRequest(user, request, defaultLocale, v1T, logger, options);
}

/** ID checks are switched off by default; these tests switch them on. */
const idCheckOn = (): ReturnType<typeof apiUnlockConfig> => ({
  ...apiUnlockConfig(),
  idCheckEnabled: true,
});

async function submitIdCheck(
  user: JwtPrivatePayloadType,
  documentType: (typeof IdDocumentType)[keyof typeof IdDocumentType],
): ReturnType<typeof ApiUnlockRepository.submit> {
  // The page shows the code before the upload; tests issue it directly.
  await issueSelfieCode(user.id);
  return ApiUnlockRepository.submit(
    user,
    {
      documentType,
      document: PNG_BASE64,
      selfie: PNG_BASE64,
      consent: true,
      biometricConsent: true,
    },
    logger,
    t,
    idCheckOn(),
  );
}

describe("unlock chain on the real DB", () => {
  let cardNew: E2ECreditUser;
  let cardOld: E2ECreditUser;
  let crypto: E2ECreditUser;
  let rejected: E2ECreditUser;
  let refund: E2ECreditUser;
  let coded: E2ECreditUser;
  let modelId = "";
  const paymentIds: string[] = [];
  let restoreProviders: (() => void) | undefined;

  async function addPayment(
    user: JwtPrivatePayloadType,
    provider: (typeof PaymentProvider)[keyof typeof PaymentProvider],
    createdAt: Date,
  ): Promise<string> {
    const [row] = await db
      .insert(paymentTransactions)
      .values({
        userId: user.id,
        amount: "20.00",
        currency: "USD",
        status: PaymentStatus.SUCCEEDED,
        provider,
        mode: CheckoutMode.PAYMENT,
        createdAt,
        updatedAt: createdAt,
      })
      .returning({ id: paymentTransactions.id });
    if (row) {
      paymentIds.push(row.id);
    }
    resetApiUnlockCache(user.id);
    return row?.id ?? "";
  }

  beforeAll(async () => {
    restoreProviders = mockV1Providers({ uncensoredAI: true });
    cardNew = await createE2ECreditUser("api-unlock-card-new", 2000);
    refund = await createE2ECreditUser("api-unlock-refund", 500);
    coded = await createE2ECreditUser("api-unlock-coded", 500);
    await addPayment(coded.user, PaymentProvider.WHOP, new Date());
    cardOld = await createE2ECreditUser("api-unlock-card-old", 500);
    crypto = await createE2ECreditUser("api-unlock-crypto", 500);
    rejected = await createE2ECreditUser("api-unlock-rejected", 500);
    await addPayment(
      cardNew.user,
      PaymentProvider.WHOP,
      new Date(Date.now() - 3 * DAY),
    );
    await addPayment(
      cardOld.user,
      PaymentProvider.WHOP,
      new Date(Date.now() - 30 * DAY),
    );
    await addPayment(crypto.user, PaymentProvider.NOWPAYMENTS, new Date());
    await addPayment(rejected.user, PaymentProvider.WHOP, new Date());
    const models = listUserChatModels(cardNew.user, await getEnvAvailability());
    modelId = models.find((m) => !isUncensoredContent(m.content))?.id ?? "";
  }, 90_000);

  afterAll(async () => {
    restoreProviders?.();
    resetRateLimit();
    resetApiUnlockCache();
    if (paymentIds.length > 0) {
      await db
        .delete(paymentTransactions)
        .where(inArray(paymentTransactions.id, paymentIds));
    }
    await cardNew?.remove();
    await cardOld?.remove();
    await crypto?.remove();
    await rejected?.remove();
    await refund?.remove();
    await coded?.remove();
  }, 90_000);

  it("status: new card buyer is limited, old card buyer and crypto buyer are not", async () => {
    const fresh = await getApiUnlockStatus(cardNew.user);
    expect(fresh.unlocked).toBe(false);
    expect(fresh.source).toBe(ApiUnlockSource.LOCKED);
    expect(fresh.windowCreditLimit).toBe(apiUnlockConfig().windowCredits);
    expect(fresh.unlocksAt).not.toBeNull();
    expect((await getApiUnlockStatus(cardOld.user)).source).toBe(
      ApiUnlockSource.WAITING_PERIOD,
    );
    expect((await getApiUnlockStatus(crypto.user)).source).toBe(
      ApiUnlockSource.NO_CARD_PAYMENT,
    );
  });

  it("the API keys list carries the unlock status", async () => {
    const list = await sendTestRequest({
      endpoint: apiKeysEndpoints.GET,
      user: cardNew.user,
      toolExecutionContext: undefined,
    });
    expect(list.success).toBe(true);
    if (list.success) {
      expect(list.data.apiUnlock.unlocked).toBe(false);
    }
  });

  it("audits a reversible manual hold and blocks an existing API key pending fresh approval", async () => {
    const buyer = await createE2ECreditUser("api-unlock-manual-risk", 500);
    try {
      const actor = await resolveTestAdminUser();
      await addPayment(
        buyer.user,
        PaymentProvider.WHOP,
        new Date(Date.now() - 30 * DAY),
      );
      const { key } = await createKey(buyer.user);
      await db.insert(apiUnlockVerifications).values({
        userId: buyer.user.id,
        status: ApiVerificationStatus.APPROVED,
        decidedAt: new Date(Date.now() - DAY),
      });
      expect((await keyGate(key, buyer.user, { chargeable: false })).ok).toBe(
        true,
      );
      const require = {
        endpoint: idCheckEndpoints.POST,
        data: {
          userId: buyer.user.id,
          required: true,
          reason: "Synthetic payment review",
        },
        toolExecutionContext: undefined,
      };
      expect(
        (await sendTestRequest({ ...require, user: buyer.user })).success,
      ).toBe(false);
      const applied = await sendTestRequest({ ...require, user: actor });
      expect(applied).toMatchObject({
        success: true,
        data: { manualRequired: true, changed: true },
      });
      const repeated = await sendTestRequest({ ...require, user: actor });
      expect(repeated).toMatchObject({
        success: true,
        data: { manualRequired: true, changed: false },
      });
      expect((await getApiUnlockStatus(buyer.user)).hold).toBe(
        ApiUnlockHold.PAYMENT_RISK,
      );
      expect(
        await keyGate(key, buyer.user, { chargeable: false }),
      ).toMatchObject({
        ok: false,
        error: { status: 402, code: "api_unlock_required" },
      });
      const released = await sendTestRequest({
        ...require,
        user: actor,
        data: {
          ...require.data,
          required: false,
          reason: "Synthetic release after review",
        },
      });
      expect(released).toMatchObject({
        success: true,
        data: { manualRequired: false, changed: true },
      });
      expect((await keyGate(key, buyer.user, { chargeable: false })).ok).toBe(
        true,
      );
      const appliedAgain = await sendTestRequest({ ...require, user: actor });
      expect(appliedAgain).toMatchObject({
        success: true,
        data: { changed: true },
      });
      expect((await getApiUnlockStatus(buyer.user)).unlocked).toBe(false);
      await db.insert(apiUnlockVerifications).values({
        userId: buyer.user.id,
        status: ApiVerificationStatus.APPROVED,
        decidedAt: new Date(),
      });
      expect((await keyGate(key, buyer.user, { chargeable: false })).ok).toBe(
        true,
      );
      const events = await db
        .select({
          actorId: paymentRiskIdCheckEvents.actorId,
          reason: paymentRiskIdCheckEvents.reason,
          required: paymentRiskIdCheckEvents.required,
        })
        .from(paymentRiskIdCheckEvents)
        .where(eq(paymentRiskIdCheckEvents.userId, buyer.user.id))
        .orderBy(paymentRiskIdCheckEvents.createdAt);
      expect(events).toEqual([
        {
          actorId: actor.id,
          reason: "Synthetic payment review",
          required: true,
        },
        {
          actorId: actor.id,
          reason: "Synthetic release after review",
          required: false,
        },
        {
          actorId: actor.id,
          reason: "Synthetic payment review",
          required: true,
        },
      ]);
    } finally {
      await db
        .delete(paymentRiskIdCheckEvents)
        .where(eq(paymentRiskIdCheckEvents.userId, buyer.user.id));
      await buyer.remove();
    }
  });

  it("persisted high and clear risk hold old keys and stale creation quotes until a review is approved", async () => {
    const buyer = await createE2ECreditUser("api-unlock-risk", 500);
    try {
      const historical = new Date(Date.now() - 30 * DAY);
      const paymentId = await addPayment(
        buyer.user,
        PaymentProvider.WHOP,
        historical,
      );
      const { key } = await createKey(buyer.user);
      expect((await keyGate(key, buyer.user, { chargeable: false })).ok).toBe(
        true,
      );
      const draft = {
        kind: "create",
        name: "reviewed fixture",
        requestRevision: globalThis.crypto.randomUUID(),
      } satisfies (typeof keyReviewEndpoints.GET.types.RequestOutput)["review"];
      const evaluate = (): ReturnType<
        typeof sendTestRequest<typeof keyReviewEndpoints.GET>
      > =>
        sendTestRequest({
          endpoint: keyReviewEndpoints.GET,
          data: { review: draft },
          user: buyer.user,
          toolExecutionContext: undefined,
        });
      const quote = await evaluate();
      expect(quote.success && quote.data.evaluation.outcome.status).toBe(
        "eligible",
      );
      if (
        !quote.success ||
        quote.data.evaluation.outcome.status !== "eligible"
      ) {
        return;
      }
      const create = (review?: {
        requestRevision: string;
        quoteId: string;
      }): ReturnType<typeof sendTestRequest<typeof apiKeysEndpoints.POST>> =>
        sendTestRequest({
          endpoint: apiKeysEndpoints.POST,
          data: { name: draft.name, acceptProviderPolicies: true, review },
          user: buyer.user,
          toolExecutionContext: undefined,
        });
      await db.insert(paymentRiskAssessments).values({
        paymentTransactionId: paymentId,
        level: PaymentRiskLevel.HIGH_UNCLEAR,
        action: PaymentRiskAction.IDENTITY_REVIEW,
        rulesVersion: 1,
        score: 75,
        signals: [],
      });
      expect(await getApiUnlockStatus(buyer.user)).toMatchObject({
        unlocked: false,
        hold: ApiUnlockHold.PAYMENT_RISK,
        unlocksAt: null,
        windowCreditLimit: 0,
        trustedCreditsLeft: 0,
      });
      const ineligible = await evaluate();
      expect(ineligible.success && ineligible.data.evaluation.outcome).toEqual({
        status: "ineligible",
        reason: "paymentRiskVerification",
      });
      const direct = await create();
      expect(direct).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.PAYMENT_REQUIRED,
      });
      const stale = await create({
        requestRevision: draft.requestRevision,
        quoteId: quote.data.evaluation.outcome.quoteId,
      });
      expect(stale).toMatchObject({
        success: false,
        errorType: ErrorResponseTypes.PAYMENT_REQUIRED,
      });

      const blocked = await keyGate(key, buyer.user, { chargeable: false });
      expect(blocked).toMatchObject({
        ok: false,
        error: {
          status: 402,
          code: "api_unlock_required",
          inferenceAccess: {
            reason: "id_check_required",
            remainingCredits: 0,
            unlocksAt: null,
            verificationUrl: `http://localhost/${defaultLocale}/user/api-keys?verify=1`,
          },
        },
      });
      if (!blocked.ok) {
        expect(blocked.error.message).toBe(
          t("status.widget.remoteErrorWithPrivacy", {
            reason: t("status.widget.paymentRiskError", {
              url: `http://localhost/${defaultLocale}/user/api-keys?verify=1`,
            }),
            privacy: t("status.widget.remoteReviewPrivacy"),
          }),
        );
      }
      const completion = await complete(key, modelId);
      expect(completion.status).toBe(402);
      expect(errorBody.parse(await completion.json()).error.code).toBe(
        "api_unlock_required",
      );

      await db
        .update(paymentRiskAssessments)
        .set({
          level: PaymentRiskLevel.CLEAR,
          action: PaymentRiskAction.REFUNDED,
        })
        .where(eq(paymentRiskAssessments.paymentTransactionId, paymentId));
      await db
        .update(paymentTransactions)
        .set({ status: PaymentStatus.REFUNDED })
        .where(eq(paymentTransactions.id, paymentId));
      const [check] = await db
        .insert(apiUnlockVerifications)
        .values({
          userId: buyer.user.id,
          status: ApiVerificationStatus.PENDING,
        })
        .returning({ id: apiUnlockVerifications.id });
      expect(await getApiUnlockStatus(buyer.user)).toMatchObject({
        hold: ApiUnlockHold.PAYMENT_RISK,
        verification: { status: ApiVerificationStatus.PENDING },
        appealAllowed: false,
      });
      expect(
        await keyGate(key, buyer.user, { consumeRateLimit: false }),
      ).toMatchObject({
        ok: false,
        error: { code: "api_unlock_required" },
      });
      if (!check) {
        return;
      }
      await db
        .update(apiUnlockVerifications)
        .set({
          status: ApiVerificationStatus.REJECTED,
          decidedAt: new Date(),
        })
        .where(eq(apiUnlockVerifications.id, check.id));
      expect(await getApiUnlockStatus(buyer.user)).toMatchObject({
        hold: ApiUnlockHold.PAYMENT_RISK,
        appealAllowed: true,
      });
      await db.insert(apiUnlockVerifications).values({
        userId: buyer.user.id,
        kind: ApiVerificationKind.APPEAL,
        status: ApiVerificationStatus.APPROVED,
        decidedAt: new Date(Date.now() + 1),
      });
      expect(await getApiUnlockStatus(buyer.user)).toMatchObject({
        unlocked: true,
        source: ApiUnlockSource.VERIFIED,
      });
      expect(
        (await keyGate(key, buyer.user, { consumeRateLimit: false })).ok,
      ).toBe(true);
      expect((await create()).success).toBe(true);
    } finally {
      await buyer.remove();
    }
  }, 60_000);

  it("historical ID approval survives new risk but cannot replace an expired paid entitlement", async () => {
    const buyer = await createE2ECreditUser("api-unlock-expired-plan", 0);
    try {
      const historical = new Date(Date.now() - 30 * DAY);
      const paymentId = await addPayment(
        buyer.user,
        PaymentProvider.STRIPE,
        historical,
      );
      await db
        .update(paymentTransactions)
        .set({ status: PaymentStatus.REFUNDED })
        .where(eq(paymentTransactions.id, paymentId));
      await db.insert(subscriptions).values({
        userId: buyer.user.id,
        planId: SubscriptionPlan.SUBSCRIPTION,
        status: SubscriptionStatus.PAST_DUE,
        gracePeriodEndsAt: new Date(Date.now() + DAY),
      });
      await db.insert(apiUnlockVerifications).values({
        userId: buyer.user.id,
        status: ApiVerificationStatus.APPROVED,
        createdAt: historical,
        decidedAt: historical,
      });
      await db.insert(apiUnlockVerifications).values({
        userId: buyer.user.id,
        kind: ApiVerificationKind.APPEAL,
        status: ApiVerificationStatus.PENDING,
      });
      await db.insert(paymentRiskAssessments).values({
        paymentTransactionId: paymentId,
        level: PaymentRiskLevel.HIGH_UNCLEAR,
        action: PaymentRiskAction.IDENTITY_REVIEW,
        rulesVersion: 1,
        score: 75,
        signals: [],
      });
      const { key } = await createKey(buyer.user);
      expect((await keyGate(key, buyer.user, { chargeable: false })).ok).toBe(
        true,
      );
      await db
        .update(subscriptions)
        .set({ gracePeriodEndsAt: historical })
        .where(eq(subscriptions.userId, buyer.user.id));
      expect(await getApiUnlockStatus(buyer.user)).toMatchObject({
        unlocked: true,
        source: ApiUnlockSource.VERIFIED,
        verification: {
          kind: ApiVerificationKind.ID_CHECK,
          status: ApiVerificationStatus.APPROVED,
        },
      });
      expect(
        await keyGate(key, buyer.user, { chargeable: false }),
      ).toMatchObject({
        ok: false,
        error: { code: "paid_plan_required" },
      });
      const creation = await sendTestRequest({
        endpoint: apiKeysEndpoints.POST,
        data: { name: "expired plan", acceptProviderPolicies: true },
        user: buyer.user,
        toolExecutionContext: undefined,
      });
      expect(creation.success).toBe(false);
    } finally {
      await buyer.remove();
    }
  }, 60_000);

  it("enforces one account allowance across UTC days and revoked keys", async () => {
    expect(modelId).not.toBe("");
    expect(apiUnlockConfig()).toMatchObject({
      windowCredits: 800,
      cardWaitDays: 14,
    });
    const yesterday = new Date(Date.now() - DAY);
    const cap = apiUnlockConfig().windowCredits;
    const old = await createKey(cardNew.user);
    const current = await createKey(cardNew.user);
    await db
      .update(userApiKeys)
      .set({ createdAt: yesterday })
      .where(eq(userApiKeys.id, old.id));
    await recordKeySpend(old.id, cap / 2, logger, yesterday);
    await db
      .update(userApiKeys)
      .set({ revokedAt: new Date() })
      .where(eq(userApiKeys.id, old.id));
    expect((await getApiUnlockStatus(cardNew.user)).windowCreditsUsed).toBe(
      cap / 2,
    );
    expect((await complete(current.key, modelId)).status).toBe(200);
    await recordKeySpend(current.id, cap / 2, logger);
    const blocked = await complete(current.key, modelId);
    expect(blocked.status).toBe(402);
    const body = errorBody.parse(await blocked.json());
    expect(body.error.code).toBe("api_unlock_required");
    expect(body.error.message).toContain(String(cap));
    expect(body.error.message).toContain(
      `http://localhost/${defaultLocale}/user/api-keys`,
    );
    // Two real /v1 completions: well over the 5 s default on a cold model.
  }, 60_000);

  it("ID check: upload, no duplicate while pending, approval unlocks the API", async () => {
    const sent = await submitIdCheck(cardNew.user, IdDocumentType.PASSPORT);
    expect(sent.success, JSON.stringify(sent)).toBe(true);
    if (!sent.success) {
      return;
    }
    expect(sent.data.verificationStatus).toBe(ApiVerificationStatus.PENDING);
    const [stored] = await db
      .select()
      .from(apiUnlockVerifications)
      .where(eq(apiUnlockVerifications.id, sent.data.verificationId));
    // Only the hash and the mail handle are stored, never the image.
    expect(stored?.documentSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(stored?.reviewMailId).toBeTruthy();

    const again = await submitIdCheck(cardNew.user, IdDocumentType.PASSPORT);
    expect(again.success).toBe(false);

    const deleted: string[] = [];
    const decided = await ApiUnlockRepository.decide(
      await resolveTestAdminUser(),
      {
        verificationId: sent.data.verificationId,
        decision: ApiVerificationDecision.APPROVE,
      },
      logger,
      undefined,
      t,
      (messageId) => {
        deleted.push(messageId);
        return Promise.resolve(true);
      },
    );
    expect(decided.success).toBe(true);
    if (decided.success) {
      expect(decided.data.status).toBe(ApiVerificationStatus.APPROVED);
      expect(decided.data.documentDeleted).toBe(true);
    }
    expect(deleted).toEqual([stored?.reviewMailId]);
    const [after] = await db
      .select()
      .from(apiUnlockVerifications)
      .where(eq(apiUnlockVerifications.id, sent.data.verificationId));
    expect(after?.reviewMailId).toBeNull();
    expect(after?.documentDeletedAt).not.toBeNull();

    const status = await getApiUnlockStatus(cardNew.user);
    expect(status.source).toBe(ApiUnlockSource.VERIFIED);
    // Approval lifts the exhausted waiting-period allowance.
    const keys = await sendTestRequest({
      endpoint: apiKeysEndpoints.POST,
      data: { name: "after approval", acceptProviderPolicies: true },
      user: cardNew.user,
      toolExecutionContext: undefined,
    });
    expect(keys.success).toBe(true);
    if (keys.success) {
      expect((await complete(keys.data.key, modelId)).status).toBe(200);
    }
  }, 60_000);

  it("an already unlocked account cannot send an ID check", async () => {
    const res = await submitIdCheck(cardOld.user, IdDocumentType.ID_CARD);
    expect(res.success).toBe(false);
  });

  it("a rejection keeps the account limited, without automatic unlock", async () => {
    const sent = await submitIdCheck(
      rejected.user,
      IdDocumentType.DRIVING_LICENCE,
    );
    expect(sent.success, JSON.stringify(sent)).toBe(true);
    if (!sent.success) {
      return;
    }
    const noReason = await ApiUnlockRepository.decide(
      await resolveTestAdminUser(),
      {
        verificationId: sent.data.verificationId,
        decision: ApiVerificationDecision.REJECT,
      },
      logger,
      undefined,
      t,
      () => Promise.resolve(true),
    );
    expect(noReason.success).toBe(false);
    const decided = await ApiUnlockRepository.decide(
      await resolveTestAdminUser(),
      {
        verificationId: sent.data.verificationId,
        decision: ApiVerificationDecision.REJECT,
        rejectReason: ApiVerificationRejectReason.NAME_MISMATCH,
      },
      logger,
      undefined,
      t,
      () => Promise.resolve(false),
    );
    expect(decided.success).toBe(true);
    if (decided.success) {
      expect(decided.data.documentDeleted).toBe(false);
    }
    const [review] = await db
      .select({
        reviewMailId: apiUnlockVerifications.reviewMailId,
        documentDeletedAt: apiUnlockVerifications.documentDeletedAt,
      })
      .from(apiUnlockVerifications)
      .where(eq(apiUnlockVerifications.id, sent.data.verificationId));
    expect(review?.reviewMailId).toBeTruthy();
    expect(review?.documentDeletedAt).toBeNull();

    const files = await readdir(MAIL_SINK_DIR);
    const messages = await Promise.all(
      files
        .filter((name) => name.includes(`-${rejected.email}-`))
        .map(async (name) =>
          simpleParser(await readFile(join(MAIL_SINK_DIR, name))),
        ),
    );
    const email = messages.find(
      (message) => message.subject === t("mail.rejected.subject"),
    );
    expect(email?.text).toBeDefined();
    expect(email?.text).not.toContain(t("mail.deleted"));

    const status = await getApiUnlockStatus(rejected.user);
    expect(status.unlocked).toBe(false);
    expect(status.unlocksAt).toBeNull();
    expect(status.verification?.rejectReason).toBe(
      ApiVerificationRejectReason.NAME_MISMATCH,
    );
    // Deciding twice is refused.
    const twice = await ApiUnlockRepository.decide(
      await resolveTestAdminUser(),
      {
        verificationId: sent.data.verificationId,
        decision: ApiVerificationDecision.APPROVE,
      },
      logger,
      undefined,
      t,
      () => Promise.resolve(true),
    );
    expect(twice.success).toBe(false);
  }, 60_000);
  it("ID checks are off unless API_UNLOCK_ID_CHECK_ENABLED is set", async () => {
    const config = apiUnlockConfig();
    const status = await getApiUnlockStatus(cardNew.user);
    expect(status.idCheckEnabled).toBe(config.idCheckEnabled);
    if (config.idCheckEnabled) {
      return;
    }
    // Off: the upload is refused through the real route, nothing is stored.
    const res = await sendTestRequest({
      endpoint: unlockEndpoints.POST,
      data: {
        documentType: IdDocumentType.PASSPORT,
        document: PNG_BASE64,
        selfie: PNG_BASE64,
        consent: true,
        biometricConsent: true,
      },
      user: refund.user,
      toolExecutionContext: undefined,
    });
    expect(res.success).toBe(false);
    const rows = await db
      .select({ id: apiUnlockVerifications.id })
      .from(apiUnlockVerifications)
      .where(eq(apiUnlockVerifications.userId, refund.user.id));
    expect(rows).toHaveLength(0);
  });

  it("after a rejection: no new ID check, but one appeal at a time with a 7-day gap", async () => {
    // A new ID check is refused: the appeal is the only way back.
    const retry = await submitIdCheck(rejected.user, IdDocumentType.PASSPORT);
    expect(retry.success).toBe(false);

    const before = await getApiUnlockStatus(rejected.user);
    expect(before.hold).toBe(ApiUnlockHold.REJECTED_CHECK);
    expect(before.appealAllowed).toBe(true);

    // A document on an appeal needs the ID check switch.
    const withDocOff = await ApiUnlockRepository.appeal(
      rejected.user,
      {
        message: "Here is a sharper photo of my passport.",
        documentType: IdDocumentType.PASSPORT,
        document: PNG_BASE64,
        consent: true,
        biometricConsent: true,
      },
      logger,
      t,
      defaultLocale,
      { ...apiUnlockConfig(), idCheckEnabled: false },
    );
    expect(withDocOff.success).toBe(false);

    const first = await sendTestRequest({
      endpoint: appealEndpoints.POST,
      data: {
        message: "The card belongs to my partner, we share this account.",
      },
      user: rejected.user,
      toolExecutionContext: undefined,
    });
    expect(first.success, JSON.stringify(first)).toBe(true);
    if (!first.success) {
      return;
    }
    const [stored] = await db
      .select()
      .from(apiUnlockVerifications)
      .where(eq(apiUnlockVerifications.id, first.data.verificationId));
    expect(stored?.kind).toBe(ApiVerificationKind.APPEAL);
    expect(stored?.documentSha256).toBeNull();
    expect(stored?.reviewMailId).toBeTruthy();

    // It shows up in the admin review list with the message.
    const list = await ApiUnlockRepository.listPending(logger, t);
    expect(list.success).toBe(true);
    if (list.success) {
      const item = list.data.pending.find(
        (row) => row.id === first.data.verificationId,
      );
      expect(item?.kind).toBe(ApiVerificationKind.APPEAL);
      expect(item?.message).toContain("partner");
    }

    // At most one open appeal.
    const second = await ApiUnlockRepository.appeal(
      rejected.user,
      { message: "Any news on my request?" },
      logger,
      t,
      defaultLocale,
    );
    expect(second.success).toBe(false);
    expect((await getApiUnlockStatus(rejected.user)).unlocked).toBe(false);

    // Rejecting an appeal needs no reason and keeps the account limited.
    const rejectedAppeal = await ApiUnlockRepository.decide(
      await resolveTestAdminUser(),
      {
        verificationId: first.data.verificationId,
        decision: ApiVerificationDecision.REJECT,
      },
      logger,
      undefined,
      t,
      () => Promise.resolve(true),
    );
    expect(rejectedAppeal.success, JSON.stringify(rejectedAppeal)).toBe(true);
    const afterReject = await getApiUnlockStatus(rejected.user);
    expect(afterReject.unlocked).toBe(false);
    expect(afterReject.unlocksAt).toBeNull();
    expect(afterReject.appealAllowed).toBe(false);
    expect(afterReject.appealAvailableAt).not.toBeNull();

    // A second appeal only 7 days after the last decision.
    const tooSoon = await ApiUnlockRepository.appeal(
      rejected.user,
      { message: "Please look again, I can explain the card." },
      logger,
      t,
      defaultLocale,
    );
    expect(tooSoon.success).toBe(false);
    await db
      .update(apiUnlockVerifications)
      .set({ decidedAt: new Date(Date.now() - 8 * DAY) })
      .where(eq(apiUnlockVerifications.id, first.data.verificationId));
    const later = await ApiUnlockRepository.appeal(
      rejected.user,
      { message: "Please look again, I can explain the card." },
      logger,
      t,
      defaultLocale,
    );
    expect(later.success, JSON.stringify(later)).toBe(true);
    if (!later.success) {
      return;
    }

    // An approved appeal unlocks the API.
    const approved = await ApiUnlockRepository.decide(
      await resolveTestAdminUser(),
      {
        verificationId: later.data.verificationId,
        decision: ApiVerificationDecision.APPROVE,
      },
      logger,
      undefined,
      t,
      () => Promise.resolve(true),
    );
    expect(approved.success).toBe(true);
    const unlocked = await getApiUnlockStatus(rejected.user);
    expect(unlocked.unlocked).toBe(true);
    expect(unlocked.source).toBe(ApiUnlockSource.VERIFIED);
    expect(unlocked.verification?.kind).toBe(ApiVerificationKind.APPEAL);
  }, 60_000);

  it("a refund locks until the next card payment, which starts a fresh wait", async () => {
    const oldPayment = await addPayment(
      refund.user,
      PaymentProvider.WHOP,
      new Date(Date.now() - 30 * DAY),
    );
    expect((await getApiUnlockStatus(refund.user)).source).toBe(
      ApiUnlockSource.WAITING_PERIOD,
    );
    const oldKey = await createKey(refund.user);
    const earlier = new Date(Date.now() - 3 * DAY);
    await db
      .update(userApiKeys)
      .set({ createdAt: earlier })
      .where(eq(userApiKeys.id, oldKey.id));
    await recordKeySpend(oldKey.id, 500, logger, earlier);
    await db.insert(paymentRefunds).values({
      userId: refund.user.id,
      transactionId: oldPayment,
      providerRefundId: `re_test_${oldPayment}`,
      amount: "20.00",
      currency: "USD",
      status: RefundStatus.SUCCEEDED,
      createdAt: new Date(Date.now() - 20 * DAY),
    });
    resetApiUnlockCache(refund.user.id);
    const refunded = await getApiUnlockStatus(refund.user);
    expect(refunded.unlocked).toBe(false);
    expect(refunded.hold).toBe(ApiUnlockHold.AWAITING_CARD_PAYMENT);
    expect(refunded.unlocksAt).toBeNull();
    // Not a permanent block: no appeal, the next purchase is the way back.
    expect(refunded.appealAllowed).toBe(false);

    const newPayment = await addPayment(
      refund.user,
      PaymentProvider.WHOP,
      new Date(Date.now() - DAY),
    );
    const [wallet] = await db
      .select({ id: creditWallets.id })
      .from(creditWallets)
      .where(eq(creditWallets.userId, refund.user.id));
    const attribution = {
      channel: CreditUsageChannel.API,
      apiKeyId: oldKey.id,
    };
    await db.insert(creditTransactions).values([
      {
        walletId: wallet.id,
        amount: -500,
        balanceAfter: 500,
        type: CreditTransactionType.USAGE,
        metadata: { ...attribution, cost: 500 },
        createdAt: earlier,
      },
      {
        walletId: wallet.id,
        amount: -80,
        balanceAfter: 420,
        type: CreditTransactionType.USAGE,
        metadata: { ...attribution, cost: 80 },
        createdAt: new Date(),
      },
      {
        walletId: wallet.id,
        amount: -20,
        balanceAfter: 400,
        type: CreditTransactionType.USAGE,
        metadata: { channel: CreditUsageChannel.WEB, cost: 20 },
        createdAt: new Date(),
      },
    ]);
    const fresh = await getApiUnlockStatus(refund.user);
    expect(fresh.unlocked).toBe(false);
    expect(fresh.hold).toBeNull();
    expect(fresh.unlocksAt).not.toBeNull();
    expect(fresh.windowCreditsUsed).toBe(80);
    const expected = Date.now() - DAY + apiUnlockConfig().cardWaitDays * DAY;
    expect(
      Math.abs(
        (fresh.unlocksAt ? new Date(fresh.unlocksAt).getTime() : 0) - expected,
      ),
    ).toBeLessThan(60_000);

    await db
      .update(paymentTransactions)
      .set({
        createdAt: new Date(
          Date.now() - (apiUnlockConfig().cardWaitDays + 1) * DAY,
        ),
      })
      .where(eq(paymentTransactions.id, newPayment));
    expect((await getApiUnlockStatus(refund.user)).source).toBe(
      ApiUnlockSource.WAITING_PERIOD,
    );
  }, 60_000);
  it("selfie code: both photos required, expired codes refused, the code goes onto the check", async () => {
    const config = idCheckOn();
    const noSelfie = await ApiUnlockRepository.submit(
      coded.user,
      {
        documentType: IdDocumentType.PASSPORT,
        document: PNG_BASE64,
        selfie: "",
        consent: true,
        biometricConsent: true,
      },
      logger,
      t,
      config,
    );
    expect(noSelfie.success).toBe(false);

    const issued = await issueSelfieCode(coded.user.id);
    expect(issued.code).toMatch(/^UB-\d{4}$/);
    expect(issued.expiresAt.getTime()).toBeGreaterThan(
      Date.now() + 23 * 3_600_000,
    );
    // Asking again within the validity returns the same code.
    expect((await issueSelfieCode(coded.user.id)).code).toBe(issued.code);

    // Expired: refused, and the next lookup issues a fresh valid code.
    await db
      .update(apiUnlockCodes)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(apiUnlockCodes.userId, coded.user.id));
    expect(await getLiveSelfieCode(coded.user.id)).toBeNull();
    const expired = await ApiUnlockRepository.submit(
      coded.user,
      {
        documentType: IdDocumentType.PASSPORT,
        document: PNG_BASE64,
        selfie: PNG_BASE64,
        consent: true,
        biometricConsent: true,
      },
      logger,
      t,
      config,
    );
    expect(expired.success).toBe(false);
    if (!expired.success) {
      expect(expired.message).toBe(t("submit.errors.codeExpired"));
    }

    const fresh = await issueSelfieCode(coded.user.id);
    expect(fresh.expiresAt.getTime()).toBeGreaterThan(Date.now());
    const sent = await ApiUnlockRepository.submit(
      coded.user,
      {
        documentType: IdDocumentType.PASSPORT,
        document: PNG_BASE64,
        selfie: PNG_BASE64,
        consent: true,
        biometricConsent: true,
      },
      logger,
      t,
      config,
    );
    expect(sent.success, JSON.stringify(sent)).toBe(true);
    if (!sent.success) {
      return;
    }
    const [row] = await db
      .select()
      .from(apiUnlockVerifications)
      .where(eq(apiUnlockVerifications.id, sent.data.verificationId));
    expect(row?.selfieCode).toBe(fresh.code);
    expect(row?.hasSelfie).toBe(true);
    // Used up: the next attempt gets a new code.
    expect(await getLiveSelfieCode(coded.user.id)).toBeNull();
    const list = await ApiUnlockRepository.listPending(logger, t);
    if (list.success) {
      expect(
        list.data.pending.find((item) => item.id === sent.data.verificationId)
          ?.selfieCode,
      ).toBe(fresh.code);
    }
  }, 60_000);
});
