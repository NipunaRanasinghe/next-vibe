import { describe, expect, it } from "vitest";

import { FinanceSource, RevenueEventKind } from "../enum";
import { excludeOwnerSelfPurchaseEvents } from "./revenue";
import type { RevenueEventInput } from "./types";

describe("excludeOwnerSelfPurchaseEvents", () => {
  const occurredAt = new Date("2026-11-28T10:00:00.000Z");

  it("drops owner self-purchase charges and refunds while keeping third-party fees and customer revenue", () => {
    const events: RevenueEventInput[] = [
      {
        source: FinanceSource.STRIPE,
        kind: RevenueEventKind.CHARGE,
        externalId: "txn_owner_1",
        amountUsd: 8,
        feeUsd: 0.55,
        currency: "usd",
        occurredAt,
      },
      {
        source: FinanceSource.WHOP,
        kind: RevenueEventKind.CHARGE,
        externalId: "pay_owner_2",
        amountUsd: 5,
        feeUsd: 0,
        currency: "usd",
        occurredAt,
      },
      {
        source: FinanceSource.WHOP,
        kind: RevenueEventKind.REFUND,
        externalId: "pay_owner_2",
        amountUsd: 5,
        feeUsd: 0,
        currency: "usd",
        occurredAt,
      },
      {
        source: FinanceSource.STRIPE,
        kind: RevenueEventKind.PAYOUT,
        externalId: "txn_owner_1",
        amountUsd: 100,
        feeUsd: 0,
        currency: "eur",
        occurredAt,
      },
      {
        source: FinanceSource.WHOP,
        kind: RevenueEventKind.CHARGE,
        externalId: "pay_customer_1",
        amountUsd: 20,
        feeUsd: 0,
        currency: "usd",
        occurredAt,
      },
    ];

    const filtered = excludeOwnerSelfPurchaseEvents(
      events,
      new Set(["txn_owner_1", "pay_owner_2"]),
    );

    expect(filtered).toEqual([
      {
        source: FinanceSource.STRIPE,
        kind: RevenueEventKind.FEE,
        externalId: "txn_owner_1",
        amountUsd: 0.55,
        feeUsd: 0,
        currency: "usd",
        occurredAt,
      },
      {
        source: FinanceSource.STRIPE,
        kind: RevenueEventKind.PAYOUT,
        externalId: "txn_owner_1",
        amountUsd: 100,
        feeUsd: 0,
        currency: "eur",
        occurredAt,
      },
      {
        source: FinanceSource.WHOP,
        kind: RevenueEventKind.CHARGE,
        externalId: "pay_customer_1",
        amountUsd: 20,
        feeUsd: 0,
        currency: "usd",
        occurredAt,
      },
    ]);
  });
});
