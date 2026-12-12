import "server-only";

import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { createEndpointEmitter } from "next-vibe/realtime/core/emitter";
import type { ResolvedRelayContext } from "next-vibe/realtime/core/relay-context";

import { ThreadStatus, type ThreadStreamingState } from "../enum";
import { createFolderContentsEmitter } from "../folder-contents/[rootFolderId]/emitter";
import threadsDefinitions, {
  type ThreadsGetWsEmit,
  type ThreadsPostWsEmit,
} from "./definition";

/**
 * The threads list channel key. Threads GET marks rootFolderId + subFolderId as
 * includeInCacheKey, so the client subscribes per folder view — the emitter MUST
 * carry the same values, or it emits to a different channel than the one watched.
 */
export interface ThreadsChannelRouting {
  rootFolderId: DefaultFolderId;
  subFolderId: string | null;
  resolvedRelayContext?: ResolvedRelayContext;
}

// Threads list is `scope:"user"` (channel = owner's `user/{id}`) keyed by the
// folder view's rootFolderId + subFolderId.
export function createThreadsGetEmitter(
  logger: EndpointLogger,
  user: JwtPayloadType,
  routing: ThreadsChannelRouting,
): ThreadsGetWsEmit {
  return createEndpointEmitter(threadsDefinitions.GET, logger, user, {
    requestData: {
      rootFolderId: routing.rootFolderId,
      subFolderId: routing.subFolderId,
    },
    resolvedRelayContext: routing.resolvedRelayContext,
  });
}

export function createThreadsPostEmitter(
  logger: EndpointLogger,
  user: JwtPayloadType,
  options?: { resolvedRelayContext?: ResolvedRelayContext },
): ThreadsPostWsEmit {
  // threads POST has no url params and no cache-key fields → no channel binding.
  return createEndpointEmitter(threadsDefinitions.POST, logger, user, {
    resolvedRelayContext: options?.resolvedRelayContext,
  });
}

/** Publishes a newly persisted thread to peers and the sidebar of its folder. */
export function emitThreadCreated({
  id,
  title,
  rootFolderId,
  subFolderId,
  streamingState,
  createdAt,
  updatedAt,
  logger,
  user,
  resolvedRelayContext,
}: ThreadsChannelRouting & {
  id: string;
  title: string;
  streamingState: ThreadStreamingState;
  createdAt: Date;
  updatedAt: Date;
  logger: EndpointLogger;
  user: JwtPayloadType;
}): void {
  if (rootFolderId === DefaultFolderId.INCOGNITO) {
    return;
  }
  createThreadsPostEmitter(logger, user, { resolvedRelayContext })(
    "thread-created",
    {
      requestData: {
        id,
        title,
        rootFolderId,
        subFolderId: subFolderId ?? undefined,
      },
    },
  );
  createFolderContentsEmitter(logger, user, rootFolderId, {
    subFolderId,
    resolvedRelayContext,
  })("thread-created", {
    responseData: {
      items: [
        {
          id,
          type: "thread",
          title,
          rootFolderId,
          folderId: subFolderId,
          status: ThreadStatus.ACTIVE,
          streamingState,
          createdAt,
          updatedAt,
        },
      ],
    },
  });
}
