import { Platform } from "next-vibe/platforms/platforms";
import { createEnumOptions } from "next-vibe/unified-ui/_shared/enum";
import { z } from "zod";

import { scopedTranslation } from "./i18n";

export const {
  enum: CreditUsageChannel,
  options: CreditUsageChannelOptions,
  Value: CreditUsageChannelValue,
} = createEnumOptions(scopedTranslation, {
  WEB: "enums.usageChannel.web",
  INCOGNITO: "enums.usageChannel.incognito",
  NATIVE: "enums.usageChannel.native",
  CLI_MCP: "enums.usageChannel.cliMcp",
  API: "enums.usageChannel.api",
  REMOTE: "enums.usageChannel.remote",
  TASK: "enums.usageChannel.task",
  AI_TOOL: "enums.usageChannel.aiTool",
  UNKNOWN: "enums.usageChannel.unknown",
});

export const CreditUsageChannelDB = [
  CreditUsageChannel.WEB,
  CreditUsageChannel.INCOGNITO,
  CreditUsageChannel.NATIVE,
  CreditUsageChannel.CLI_MCP,
  CreditUsageChannel.API,
  CreditUsageChannel.REMOTE,
  CreditUsageChannel.TASK,
  CreditUsageChannel.AI_TOOL,
  CreditUsageChannel.UNKNOWN,
] as const;

export const creditUsageAttributionSchema = z.discriminatedUnion("channel", [
  z.object({ channel: z.literal(CreditUsageChannel.WEB) }),
  z.object({
    channel: z.literal(CreditUsageChannel.INCOGNITO),
    actorLeadId: z.uuid().optional(),
  }),
  z.object({ channel: z.literal(CreditUsageChannel.NATIVE) }),
  z.object({
    channel: z.literal(CreditUsageChannel.CLI_MCP),
    platform: z.enum([Platform.CLI, Platform.CLI_PACKAGE, Platform.MCP]),
    tool: z.string(),
  }),
  z.object({
    channel: z.literal(CreditUsageChannel.API),
    apiKeyId: z.uuid(),
  }),
  z.object({
    channel: z.literal(CreditUsageChannel.REMOTE),
    remoteConnectionId: z.uuid(),
    remoteInstanceLabel: z.string(),
  }),
  z.object({
    channel: z.literal(CreditUsageChannel.TASK),
    taskId: z.string(),
  }),
  z.object({
    channel: z.literal(CreditUsageChannel.AI_TOOL),
    parentThreadId: z.uuid(),
    parentRunId: z.string().optional(),
    toolCallId: z.string(),
  }),
  z.object({ channel: z.literal(CreditUsageChannel.UNKNOWN) }),
]);

export type CreditUsageAttribution = z.output<
  typeof creditUsageAttributionSchema
>;

export function readCreditUsageAttribution(
  metadata: Parameters<typeof creditUsageAttributionSchema.safeParse>[0],
): CreditUsageAttribution {
  return (
    creditUsageAttributionSchema.safeParse(metadata).data ?? {
      channel: CreditUsageChannel.UNKNOWN,
    }
  );
}
