import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import type { ToolExecutionContext } from "next-vibe/core/execution-context";
import {
  CREDIT_USAGE_NATIVE_HEADER,
  Platform,
} from "next-vibe/platforms/platforms";

import {
  type CreditUsageAttribution,
  CreditUsageChannel,
} from "./usage-channel";

declare global {
  var __vibeCreditUsageChannel:
    | AsyncLocalStorage<CreditUsageAttribution>
    | undefined;
}

function storage(): AsyncLocalStorage<CreditUsageAttribution> {
  globalThis.__vibeCreditUsageChannel ??= new AsyncLocalStorage();
  return globalThis.__vibeCreditUsageChannel;
}

export function currentCreditUsageChannel():
  | CreditUsageAttribution
  | undefined {
  return storage().getStore();
}

export function runWithCreditUsageChannel<T>(
  attribution: CreditUsageAttribution | undefined,
  run: () => T,
): T {
  return attribution ? storage().run(attribution, run) : run();
}

export function runWithApiKeyUsageChannel<T>(
  apiKeyId: string | null | undefined,
  run: () => T,
): T {
  return runWithCreditUsageChannel(
    apiKeyId ? { channel: CreditUsageChannel.API, apiKeyId } : undefined,
    run,
  );
}

export function remoteCreditUsageChannel(
  context: ToolExecutionContext,
): CreditUsageAttribution | undefined {
  if (context.remoteConnectionId && context.remoteOriginInstanceId) {
    return {
      channel: CreditUsageChannel.REMOTE,
      remoteConnectionId: context.remoteConnectionId,
      remoteInstanceLabel: context.remoteOriginInstanceId,
    };
  }
  return undefined;
}

export function endpointCreditUsageChannel({
  platform,
  tool,
  headers,
  context,
  taskId,
  isPublic,
  leadId,
}: {
  platform: Platform;
  tool: string;
  headers: Headers | undefined;
  context: ToolExecutionContext;
  taskId: string | undefined;
  isPublic: boolean;
  leadId: string | undefined;
}): CreditUsageAttribution | undefined {
  const parent = currentCreditUsageChannel();
  if (
    parent?.channel === CreditUsageChannel.REMOTE ||
    parent?.channel === CreditUsageChannel.API
  ) {
    return parent;
  }
  const remote = remoteCreditUsageChannel(context);
  if (remote) {
    return remote;
  }
  if (
    platform === Platform.AI &&
    context.threadId &&
    context.callerToolCallId
  ) {
    return {
      channel: CreditUsageChannel.AI_TOOL,
      parentThreadId: context.threadId,
      parentRunId: context.streamRunId,
      toolCallId: context.callerToolCallId,
    };
  }
  if (taskId) {
    return { channel: CreditUsageChannel.TASK, taskId };
  }
  if (
    platform === Platform.CLI ||
    platform === Platform.CLI_PACKAGE ||
    platform === Platform.MCP
  ) {
    return { channel: CreditUsageChannel.CLI_MCP, platform, tool };
  }
  if (parent) {
    return parent;
  }
  if (
    platform === Platform.ELECTRON ||
    headers?.get(CREDIT_USAGE_NATIVE_HEADER) === "react-native"
  ) {
    return { channel: CreditUsageChannel.NATIVE };
  }
  if (
    platform === Platform.NEXT_API ||
    platform === Platform.NEXT_PAGE ||
    platform === Platform.FRAME ||
    platform === Platform.TRPC
  ) {
    return isPublic
      ? { channel: CreditUsageChannel.INCOGNITO, actorLeadId: leadId }
      : { channel: CreditUsageChannel.WEB };
  }
  return undefined;
}
