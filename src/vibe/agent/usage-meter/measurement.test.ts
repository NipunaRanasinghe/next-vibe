import { expect, it } from "bun:test";

import { measureLocalUsage, resolveUsageSource } from "./measurement";

it("uses the serving route to distinguish an API key from a CLI subscription", () => {
  expect(resolveUsageSource("openrouter", "claude-code")).toEqual({
    kind: "api-key",
    provider: "openrouter",
  });
  expect(resolveUsageSource("brave", null)).toEqual({
    kind: "api-key",
    provider: "brave",
  });
  expect(resolveUsageSource("native-agent", "codex")).toEqual({
    kind: "subscription",
    provider: "codex",
  });
  expect(resolveUsageSource("claude-code", "claude-code")).toEqual({
    kind: "subscription",
    provider: "claude-code",
  });
  for (const provider of ["unbottled", "unregistered-provider", null]) {
    expect(resolveUsageSource(provider, "codex")).toEqual({
      kind: "undetermined",
      provider: provider ?? "unspecified",
    });
  }
});

it("preserves account-wide quota snapshots without allocating their delta to a run", () => {
  const before = {
    capturedAt: "2026-12-13T04:12:00Z",
    weekly: { usedPercent: 43, resetsAt: "2026-12-16T00:00:00Z" },
    fiveHour: null,
  };
  const after = {
    ...before,
    capturedAt: "2026-12-13T04:17:00Z",
    weekly: { ...before.weekly, usedPercent: 44 },
  };
  expect(
    measureLocalUsage({
      source: { kind: "subscription", provider: "codex" },
      provider: "native-agent",
      providerModel: "codex:fixture",
      listValue: { basis: "listed-tariff", usd: 0.02 },
      settlement: "ended-early",
      nativeReportedUsd: 0.05,
      quotaBefore: before,
      quotaAfter: after,
    }),
  ).toMatchObject({
    cashCost: { basis: "subscription", usd: 0 },
    evidence: {
      nativeReportedUsd: 0.05,
      quotaShare: {
        kind: "account-window-change",
        weeklyPercent: 1,
        fiveHourPercent: null,
        before,
        after,
      },
    },
  });
  for (const later of [
    before,
    {...after, capturedAt:"2026-12-13T04:11:00Z"},
    {...after, weekly:{...after.weekly, usedPercent:20}},
    {...after, capturedAt:"2026-12-16T00:00:00Z"},
    {...after, weekly:{...after.weekly, resetsAt:"2026-12-23T00:00:00Z"}},
  ]) {
    const entry = measureLocalUsage({
      source:{kind:"subscription", provider:"codex"}, provider:"native-agent", providerModel:"codex:fixture",
      listValue:{basis:"listed-tariff", usd:0.02}, settlement:"completed-turn", quotaBefore:before, quotaAfter:later,
    });
    expect(entry.evidence.quotaShare?.kind).toBe("unavailable");
  }
});

it("reports an observed zero for a fresh weekly sample and omits a five-hour pair sampled before that window opened", () => {
  const windows = {
    weekly: { usedPercent: 43, resetsAt: "2026-12-16T00:00:00Z" },
    fiveHour: { usedPercent: 20, resetsAt: "2026-12-13T10:00:00Z" },
  };
  const entry = measureLocalUsage({
    source: { kind: "subscription", provider: "codex" },
    provider: "native-agent",
    providerModel: "codex:fixture",
    listValue: { basis: "listed-tariff", usd: 0.02 },
    settlement: "completed-turn",
    quotaBefore: { ...windows, capturedAt: "2026-12-13T04:59:59Z" },
    quotaAfter: { ...windows, capturedAt: "2026-12-13T05:10:00Z" },
  });
  expect(entry.evidence.quotaShare).toMatchObject({
    kind: "account-window-change",
    weeklyPercent: 0,
    fiveHourPercent: null,
  });
});

it("keeps reported upstream cash separate from tariff estimates across retries", () => {
  const measurement = measureLocalUsage({
    source: { kind: "api-key", provider: "fixture" },
    provider: "fixture",
    providerModel: "fixture-model",
    listValue: { basis: "listed-tariff", usd: 0.02 },
    settlement: "ended-early",
    upstreamCost: {
      upstreamCostUsd: 0.08,
      fallbackCostUsd: 0,
      upstreamProvider: "fixture-upstream",
      billingBasis: "upstream_cost",
      providerRequests: [
        {
          id: "receipt-1",
          host: null,
          usd: 0.03,
          attempt: 1,
          billingBasis: "reported-cost",
          status: 200,
          endedBy: "body-error",
          toolOutput: false,
        },
        {
          id: "receipt-2",
          host: null,
          usd: 0.05,
          attempt: 2,
          billingBasis: "host-tariff",
          status: 200,
          endedBy: "cancelled",
          toolOutput: false,
        },
      ],
    },
  });
  expect(measurement.cashCost).toEqual({
    basis: "mixed",
    reportedUsd: 0.03,
    estimatedUsd: 0.05,
  });
  expect(measurement.listValue).toEqual({ basis: "listed-tariff", usd: 0.02 });
  expect(
    measurement.evidence.attempts.map(({ id, endedBy }) => ({ id, endedBy })),
  ).toEqual([
    { id: "receipt-1", endedBy: "body-error" },
    { id: "receipt-2", endedBy: "cancelled" },
  ]);
});

