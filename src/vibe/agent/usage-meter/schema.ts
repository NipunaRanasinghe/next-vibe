import { z } from "zod";

const usd = z.number().nonnegative();
const quotaWindow = z.object({
  usedPercent: z.number().min(0).max(100),
  resetsAt: z.string().nullable(),
});

export const usageQuotaSnapshotSchema = z.object({
  capturedAt: z.string().nullable(),
  weekly: quotaWindow.nullable(),
  fiveHour: quotaWindow.nullable(),
});
export type UsageQuotaSnapshot = z.infer<typeof usageQuotaSnapshotSchema>;

const snapshotPair = {
  before: usageQuotaSnapshotSchema.nullable(),
  after: usageQuotaSnapshotSchema.nullable(),
};

const quotaShare = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("unavailable"),
    reason: z.enum([
      "account-wide-snapshots",
      "no-snapshot",
      "untracked-window",
    ]),
    ...snapshotPair,
  }),
  z.object({
    kind: z.literal("account-window-change"),
    weeklyPercent: z.number().min(0).max(100).nullable(),
    fiveHourPercent: z.number().min(0).max(100).nullable(),
    ...snapshotPair,
  }),
]);

export const usageSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("api-key"), provider: z.string() }),
  z.object({ kind: z.literal("subscription"), provider: z.string() }),
  z.object({ kind: z.literal("remote-wallet"), instanceId: z.string() }),
  z.object({ kind: z.literal("undetermined"), provider: z.string() }),
]);
export type UsageSource = z.infer<typeof usageSourceSchema>;

const cashCost = z.discriminatedUnion("basis", [
  z.object({ basis: z.literal("reported"), usd }),
  z.object({ basis: z.literal("estimated"), usd }),
  z.object({ basis: z.literal("mixed"), reportedUsd: usd, estimatedUsd: usd }),
  z.object({ basis: z.literal("subscription"), usd: z.literal(0) }),
  z.object({
    basis: z.literal("remote-wallet"),
    usd,
    credits: z.number().nonnegative(),
  }),
  z.object({ basis: z.literal("unavailable") }),
]);
export type UsageCashCost = z.infer<typeof cashCost>;

const listValue = z.discriminatedUnion("basis", [
  z.object({
    basis: z.enum(["listed-tariff", "estimated-usage", "remote-retail"]),
    usd,
  }),
  z.object({ basis: z.literal("unavailable") }),
]);
export type UsageListValue = z.infer<typeof listValue>;

export const usageMeterEntrySchema = z.object({
  id: z.uuid(),
  source: usageSourceSchema,
  cashCost,
  listValue,
  settlement: z.enum(["completed-turn", "ended-early", "nested", "remote"]),
  evidence: z.object({
    provider: z.string().nullable(),
    providerModel: z.string().nullable(),
    upstreamProvider: z.string().nullable(),
    requestCount: z.number().int().nonnegative().nullable(),
    providerRequestIds: z.array(z.string()),
    attempts: z.array(
      z.object({
        id: z.string().nullable(),
        attempt: z.number(),
        usd,
        basis: z.enum([
          "reported-cost",
          "host-tariff",
          "estimate",
          "no-charge-evidence",
        ]),
        endedBy: z.enum([
          "body",
          "body-error",
          "cancelled",
          "transport-error",
          "settlement",
        ]),
        status: z.number().nullable(),
      }),
    ),
    nativeReportedUsd: usd.nullable(),
    quotaShare: quotaShare.nullable(),
  }),
});
export type UsageMeterEntry = z.infer<typeof usageMeterEntrySchema>;

export const usageMeterMetadataSchema = z.record(
  z.uuid(),
  usageMeterEntrySchema,
);
export type UsageMeterMetadata = z.infer<typeof usageMeterMetadataSchema>;
