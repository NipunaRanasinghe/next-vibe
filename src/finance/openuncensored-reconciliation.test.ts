import { generateText } from "ai";
import { describe, expect, it, mock } from "bun:test";
import {
  createOpenUncensored,
  takeOpenUncensoredCharge,
} from "next-vibe/agent/ai-stream/providers/openuncensored";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

import {
  openUncensoredBalanceWindow,
  parseOpenUncensoredFundingEvidence,
  reconcileOpenUncensoredSpend,
  sumOpenUncensoredAttempts,
} from "./openuncensored-reconciliation";

const day = new Date("2031-03-04T00:00:00Z");
const next = new Date("2031-03-05T00:00:00Z");
const from = new Date("2031-03-04T00:02:10Z");
const to = new Date("2031-03-05T00:01:01Z");
const inside = new Date("2031-03-04T14:00:00Z");
const opening = { day, capturedAt: from, remainingUsd: 12, credentialFingerprint: "a" };
const closing = { day: next, capturedAt: to, remainingUsd: 10, credentialFingerprint: "a" };

const window = { status: "ready", from, to, openingUsd: 12, closingUsd: 10 } satisfies Extract<
  ReturnType<typeof openUncensoredBalanceWindow>,
  { status: "ready" }
>;

function funding(
  adjustments: { id: string; at: string; usd: number }[] = [],
): ReturnType<typeof parseOpenUncensoredFundingEvidence> {
  return parseOpenUncensoredFundingEvidence(
    JSON.stringify({
      from: day.toISOString(),
      to: "2031-03-05T01:00:00Z",
      adjustments,
    }),
  );
}

function estimateLedger(
  estimateUsd: number,
): ReturnType<typeof sumOpenUncensoredAttempts> {
  return { attempts: 1, estimateUsd, tariffUsd: 0, reportedUsd: 0, missingEvidence: false };
}

describe("OpenUncensored balance window", () => {
  it("uses capture timestamps and rejects missing, bad or cross-credential boundaries", () => {
    expect(openUncensoredBalanceWindow([opening, closing], day)).toEqual(window);
    expect(openUncensoredBalanceWindow([opening], day)).toEqual({ status: "balanceGap" });
    expect(openUncensoredBalanceWindow([opening, { ...closing, remainingUsd: null }], day)).toEqual(
      { status: "invalidBalance" },
    );
    expect(openUncensoredBalanceWindow([opening, { ...closing, capturedAt: inside }], day)).toEqual(
      { status: "invalidBalance" },
    );
    expect(
      openUncensoredBalanceWindow([opening, { ...closing, credentialFingerprint: "b" }], day),
    ).toEqual({ status: "credentialChanged" });
  });
});

describe("OpenUncensored attempt costs", () => {
  const estimate = {
    id: "ou-estimate",
    usd: 1.2,
    startedAt: from.getTime() - 10,
    endedAt: from.getTime(),
    settlementMultiplier: 1.2,
    billingBasis: "estimate",
  };
  const tariff = {
    ...estimate,
    id: "ou-tariff",
    endedAt: inside.getTime(),
    usd: 2.13,
    settlementMultiplier: 1.065,
    billingBasis: "host-tariff",
  };
  const reported = {
    ...estimate,
    id: "ou-reported",
    endedAt: inside.getTime(),
    usd: 3,
    settlementMultiplier: 1,
    billingBasis: "reported-cost",
  };

  it("deduplicates split debits by request ID and uses the pre-markup attempt USD exactly once", () => {
    const lateDebit = new Date(to.getTime() + 1_000);
    expect(
      sumOpenUncensoredAttempts(
        [
          { createdAt: inside, receipts: [estimate, tariff] },
          { createdAt: inside, receipts: [estimate, tariff] },
          { createdAt: lateDebit, receipts: [reported] },
          { createdAt: lateDebit, receipts: [{ ...tariff, id: "next", endedAt: to.getTime() }] },
          {
            createdAt: inside,
            receipts: [{ ...estimate, id: "prior", usd: 0, endedAt: from.getTime() - 1 }],
          },
        ],
        from,
        to,
      ),
    ).toEqual({
      attempts: 3,
      estimateUsd: 1.2,
      tariffUsd: 2.13,
      reportedUsd: 3,
      missingEvidence: false,
    });
  });

  it("treats ambiguous or missing attempt receipts as incomplete evidence", () => {
    for (const receipts of [
      null,
      [estimate, { ...estimate, usd: 9 }],
      [estimate, { ...estimate, settlementMultiplier: 1.065 }],
      [{ ...estimate, id: null }],
      [{ ...estimate, billingBasis: "no-charge-evidence", usd: 0 }],
      [{ ...estimate, usd: 0 }],
      [{ ...tariff, usd: 0 }],
      [{ ...reported, id: null, usd: 0 }],
      [{ ...reported, endedAt: null, usd: 0 }],
      [{ ...reported, startedAt: reported.endedAt + 1, usd: 0 }],
      [{ ...reported, usd: 0 }, reported],
      [{ ...estimate, endedAt: null }],
      [{ ...estimate, settlementMultiplier: 1 }],
    ]) {
      expect(
        sumOpenUncensoredAttempts([{ createdAt: inside, receipts }], from, to).missingEvidence,
      ).toBe(true);
    }
  });
});

describe("OpenUncensored spend reconciliation", () => {
  it("counts an exact zero receipt and its paid retry once each across split debits", async () => {
    const logger = createEndpointLogger(false, defaultLocale);
    let requests = 0;
    const fetchImpl = Object.assign(
      (input: RequestInfo | URL): Promise<Response> => {
        expect(String(input).endsWith("/chat/completions")).toBe(true);
        requests += 1;
        const headers = {
          "x-request-id": requests === 1 ? "req_zero" : "req_paid",
        };
        return Promise.resolve(
          requests === 1
            ? Response.json(
                { error: { message: "provider failed" }, usage: { cost: 0 } },
                { status: 500, headers },
              )
            : Response.json(
                {
                  id: "completion_paid",
                  choices: [
                    {
                      index: 0,
                      message: { role: "assistant", content: "Hi" },
                      finish_reason: "stop",
                    },
                  ],
                  usage: {
                    prompt_tokens: 12,
                    completion_tokens: 2,
                    total_tokens: 14,
                    cost: 1,
                  },
                },
                { headers },
              ),
        );
      },
      { preconnect: fetch.preconnect },
    );
    const model = createOpenUncensored(
      { ...logger, error: mock<typeof logger.error>(() => undefined) },
      fetchImpl,
    ).chat("glm-fixture");

    const retryFrom = new Date();
    const result = await generateText({
      model,
      prompt: "Receipt fixture",
      maxRetries: 1,
    });
    const charge = await takeOpenUncensoredCharge(model, "v1");
    const retryTo = new Date(Date.now() + 1);
    expect(result.text).toBe("Hi");
    expect(requests).toBe(2);
    expect(charge?.credits).toBeGreaterThan(0);
    const receipts = charge?.upstreamCost.providerRequests?.map((receipt) => ({
      ...receipt,
    }));
    expect(receipts).toMatchObject([
      { id: "req_zero", status: 500, billingBasis: "reported-cost", usd: 0 },
      { id: "req_paid", status: 200, billingBasis: "reported-cost", usd: 1 },
    ]);

    const debit = { createdAt: retryTo, receipts: receipts ?? null };
    const ledger = sumOpenUncensoredAttempts([debit, debit], retryFrom, retryTo);
    const evidence = parseOpenUncensoredFundingEvidence(
      JSON.stringify({
        from: retryFrom.toISOString(),
        to: retryTo.toISOString(),
        adjustments: [],
      }),
    );
    const retryWindow = { ...window, from: retryFrom, to: retryTo };
    const matched = reconcileOpenUncensoredSpend(
      { ...retryWindow, closingUsd: 11 },
      ledger,
      evidence,
    );
    const drifted = reconcileOpenUncensoredSpend(retryWindow, ledger, evidence);
    expect({ ledger, matched, drifted }).toEqual({
      ledger: { attempts: 2, estimateUsd: 0, tariffUsd: 0, reportedUsd: 1, missingEvidence: false },
      matched: { status: "withinLimit", actualUsd: 1, fundingUsd: 0, ledgerUsd: 1, driftPercent: 0 },
      drifted: { status: "drift", actualUsd: 2, fundingUsd: 0, ledgerUsd: 1, driftPercent: -50 },
    });
  });

  it("adds only actual signed adjustments posted in the capture window", () => {
    const evidence = funding([
      { id: "before-opening", at: day.toISOString(), usd: 25 },
      { id: "top-up", at: inside.toISOString(), usd: 10 },
      { id: "reversal", at: inside.toISOString(), usd: -2 },
      { id: "next-window", at: to.toISOString(), usd: 40 },
    ]);
    expect(reconcileOpenUncensoredSpend(window, estimateLedger(10), evidence)).toEqual({
      status: "withinLimit",
      actualUsd: 10,
      fundingUsd: 8,
      ledgerUsd: 10,
      driftPercent: 0,
    });
  });

  it.each([
    { ledgerUsd: 1.89, expected: "drift" },
    { ledgerUsd: 1.9, expected: "withinLimit" },
    { ledgerUsd: 2.1, expected: "withinLimit" },
    { ledgerUsd: 2.11, expected: "drift" },
  ])("compares $ledgerUsd in recorded costs to $2 of account spend", ({ ledgerUsd, expected }) => {
    expect(reconcileOpenUncensoredSpend(window, estimateLedger(ledgerUsd), funding()).status).toBe(
      expected,
    );
  });

  it("leaves missing, contradictory or short funding coverage unresolved", () => {
    const short = parseOpenUncensoredFundingEvidence(
      JSON.stringify({
        from: day.toISOString(),
        to: next.toISOString(),
        adjustments: [],
      }),
    );
    expect(reconcileOpenUncensoredSpend(window, estimateLedger(2), short)).toEqual({
      status: "fundingUnresolved",
      reason: "windowNotCovered",
    });
    expect(reconcileOpenUncensoredSpend(window, estimateLedger(2), null)).toEqual({
      status: "fundingUnresolved",
      reason: "missingOrInvalid",
    });
    expect(
      reconcileOpenUncensoredSpend({ ...window, closingUsd: 13 }, estimateLedger(2), funding()),
    ).toEqual({ status: "fundingUnresolved", reason: "balanceInconsistent" });
    expect(
      funding([
        { id: "duplicate", at: inside.toISOString(), usd: 10 },
        { id: "duplicate", at: inside.toISOString(), usd: 10 },
      ]),
    ).toBeNull();
  });

  it("reports incomplete attempts and handles a zero account-spend denominator", () => {
    expect(
      reconcileOpenUncensoredSpend(
        window,
        { ...estimateLedger(1.75), missingEvidence: true },
        funding(),
      ),
    ).toEqual({
      status: "missingAttempts",
      actualUsd: 2,
      fundingUsd: 0,
      recordedUsd: 1.75,
      recordedDriftPercent: -12.5,
    });
    expect(
      reconcileOpenUncensoredSpend(window, { ...estimateLedger(0), attempts: 0 }, funding()),
    ).toEqual({
      status: "missingAttempts",
      actualUsd: 2,
      fundingUsd: 0,
      recordedUsd: null,
      recordedDriftPercent: null,
    });
    expect(
      reconcileOpenUncensoredSpend({ ...window, closingUsd: 12 }, estimateLedger(2), funding()),
    ).toMatchObject({ status: "drift", actualUsd: 0, driftPercent: null });
  });
});
