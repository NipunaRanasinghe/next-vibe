import {
  DefaultFolderId,
  type ToolExecutionContext,
} from "next-vibe/core/execution-context";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { z } from "zod";

export interface NativeWalletRunKey {
  runId: string;
  threadId: string;
}

const uuid = z.uuid();

/** Only ordinary stored runs on this instance receive wallet receipts. */
export function nativeWalletRunKey(
  execution: ToolExecutionContext,
  user: JwtPayloadType,
): NativeWalletRunKey | undefined {
  const { threadId, streamRunId, rootFolderId } = execution;
  if (
    user.isPublic ||
    rootFolderId === DefaultFolderId.INCOGNITO ||
    !threadId ||
    !uuid.safeParse(threadId).success ||
    !streamRunId ||
    !uuid.safeParse(streamRunId).success ||
    execution.relayReceiver ||
    execution.remoteHttpDispatch ||
    execution.remoteOriginInstanceId
  ) {
    return undefined;
  }
  return { runId: streamRunId, threadId };
}
