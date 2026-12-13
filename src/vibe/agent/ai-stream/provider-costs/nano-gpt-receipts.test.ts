import { describe, expect, it, mock } from "bun:test";

import { lookupNanoGptReceipt, nextNanoGptLookup } from "./nano-gpt-receipts";

const requestId = "nano-receipt-fixture";
const createdAt = "2026-12-12T10:00:00Z";
const receipt = {
  object: "request_billing",
  request_id: requestId,
  created_at: createdAt,
  cost: "0.235344",
  currency: "USD",
  cost_scope: "primary_charge",
};

function fakeFetch(response: Response): typeof globalThis.fetch {
  return Object.assign(mock(async () => response), { preconnect: fetch.preconnect });
}

describe("NanoGPT receipt lookup", () => {
  it("uses the provider's recorded USD charge and accounting time", async () => {
    expect(await lookupNanoGptReceipt(requestId, {
      apiKey: "test-key",
      fetchImpl: fakeFetch(Response.json(receipt)),
    })).toEqual({ kind: "receipt", usd: 0.235344, accountedAt: new Date(createdAt) });
  });

  it("leaves a 404 unpriced and honors Retry-After within the receipt window", async () => {
    const now = new Date();
    const result = await lookupNanoGptReceipt(requestId, {
      apiKey: "test-key",
      fetchImpl: fakeFetch(new Response(null, {
        status: 404,
        headers: { "Retry-After": "7200" },
      })),
    });
    expect(result.kind).toBe("retry");
    if (result.kind !== "retry") {
      return;
    }
    expect(nextNanoGptLookup(now, now, result.retryAt, 1, () => 0)?.getTime()).toBe(result.retryAt);
    const old = new Date(now.getTime() - 23 * 60 * 60_000);
    expect(nextNanoGptLookup(old, now, result.retryAt, 1, () => 0)).toBeNull();
  });

  it.each([
    { ...receipt, request_id: "another-receipt" },
    { ...receipt, currency: "XNO" },
  ])("rejects a receipt outside the requested USD charge", async (reported) => {
    expect(await lookupNanoGptReceipt(requestId, {
      apiKey: "test-key",
      fetchImpl: fakeFetch(Response.json(reported)),
    })).toMatchObject({ kind: "failed" });
  });
});
