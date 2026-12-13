/// <reference path="./jsdom.d.ts" />

import { QueryObserver } from "@tanstack/react-query";
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { JSDOM } from "jsdom";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { JSX } from "react";

/**
 * Prod report 2026-12-05 (Android Chrome): back from another tab, the answer
 * had finished on the server but the chat still showed it running. When the
 * replay gap is too old the subscription refetches; the refetch restores the
 * cache but not what the missed stream-finished did outside it (aborting
 * spinner, pending flags). Events with `replayOnResync` now run their onEvent
 * once when the fresh data shows they happened.
 */

const resyncHandlers: Array<{
  handler: () => void;
  canReadServerSnapshot: () => boolean;
}> = [];
let subscribeCount = 0;

void mock.module("../../realtime/client/client", () => ({
  subscribeToChannel: (): (() => void) => {
    subscribeCount++;
    return (): void => undefined;
  },
  getChannelCursor: (): number | null => null,
  onChannelResync: (
    _channel: string,
    handler: () => void,
    canReadServerSnapshot: () => boolean = () => true,
  ): (() => void) => {
    const entry = { handler, canReadServerSnapshot };
    resyncHandlers.push(entry);
    return (): void => {
      const idx = resyncHandlers.indexOf(entry);
      if (idx !== -1) {
        resyncHandlers.splice(idx, 1);
      }
    };
  },
}));
void mock.module("../../realtime/core/channel", () => ({
  buildWsChannel: (): string => "ws-path-channel",
  buildUserWsChannel: (): string => "user/u1/ws-path-channel",
}));

const dom = new JSDOM("<!doctype html><html><body></body></html>");
// jsdom without a URL has no localStorage; the incognito cleanup reads it.
const storage = new Map<string, string>();
const localStorageStub = {
  getItem: (key: string): string | null => storage.get(key) ?? null,
  setItem: (key: string, value: string): void => {
    storage.set(key, value);
  },
  removeItem: (key: string): void => {
    storage.delete(key);
  },
};

beforeAll(() => {
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    localStorage: localStorageStub,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
});

afterAll(() => {
  dom.window.close();
});

const user: JwtPayloadType = {
  isPublic: false,
  id: "u1",
  leadId: "lead-1",
  roles: [],
};
const logger: EndpointLogger = {
  isDebugEnabled: false,
  debug: () => undefined,
  info: () => undefined,
  warn: mock<EndpointLogger["warn"]>(),
  vibe: () => undefined,
  error: () => undefined,
};
const CACHE_KEY = "messages-thread-resync";
const THREAD_ID = "thread-resync";

async function mountSubscription(
  initialReadEnabled = true,
  initialThreadId = THREAD_ID,
): Promise<{
  setReadEnabled: (next: boolean) => Promise<void>;
  setThreadId: (next: string) => Promise<void>;
  unmount: () => Promise<void>;
}> {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { useEndpointSubscription } = await import(
    "./use-endpoint-subscription"
  );
  const { default: messagesDefinition } = await import(
    "../../agent/chat/threads/[threadId]/messages/definition"
  );
  function Subscriber({
    readEnabled,
    threadId,
  }: {
    readEnabled: boolean;
    threadId: string;
  }): JSX.Element | null {
    useEndpointSubscription(
      messagesDefinition.GET,
      true,
      { threadId },
      { rootFolderId: "private", ...(threadId ? {} : { threadId: THREAD_ID }) },
      logger,
      CACHE_KEY,
      user,
      "en-US",
      readEnabled,
      "navigation-stack",
    );
    return null;
  }
  const container = dom.window.document.createElement("div");
  const root = createRoot(container);
  let readEnabled = initialReadEnabled;
  let threadId = initialThreadId;
  const render = async (): Promise<void> => {
    await act(async () => {
      root.render(<Subscriber readEnabled={readEnabled} threadId={threadId} />);
    });
  };
  await render();
  return {
    setReadEnabled: async (next: boolean): Promise<void> => {
      readEnabled = next;
      await render();
    },
    setThreadId: async (next: string): Promise<void> => {
      threadId = next;
      await render();
    },
    unmount: async (): Promise<void> => {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

async function resync(): Promise<void> {
  for (const { handler } of resyncHandlers) {
    handler();
  }
  // Microtask coalescing, the invalidation and the async onEvent.
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("useEndpointSubscription resync replays missed side effects", () => {
  it("replays a gap once the subscription receives its missing thread id", async () => {
    const { queryClient } = await import("./store");
    const response = {
      success: true,
      data: { streamingState: "idle", backgroundTasks: [], messages: [] },
    };
    const queryFn = mock(() => Promise.resolve(response));
    const observer = new QueryObserver(queryClient, {
      queryKey: [CACHE_KEY],
      queryFn,
      staleTime: Infinity,
    });
    queryClient.setQueryData([CACHE_KEY], response);
    const stopObserving = observer.subscribe(() => undefined);
    const handlerCount = resyncHandlers.length;
    const subscription = await mountSubscription(true, "");
    try {
      expect(resyncHandlers).toHaveLength(handlerCount);
      expect(logger.warn).toHaveBeenCalledWith(
        "[WS] Subscription skipped: path parameter missing",
        expect.objectContaining({
          subscriptionSource: "navigation-stack",
          pathParamKeys: ["threadId"],
          missingParamsInForm: ["threadId"],
          readEnabled: true,
        }),
      );
      await subscription.setThreadId(THREAD_ID);
      expect(resyncHandlers.length).toBeGreaterThan(handlerCount);
      await resync();
      expect(queryFn).toHaveBeenCalledTimes(1);
    } finally {
      stopObserving();
      await subscription.unmount();
      queryClient.removeQueries({ queryKey: [CACHE_KEY], exact: true });
    }
  });

  it("clears a stuck stop state only after a fresh idle response", async () => {
    const { useAIStreamStore } = await import(
      "../../agent/ai-stream/stream/hooks/store"
    );
    const { queryClient } = await import("./store");
    const response = (streamingState: string) => ({
      success: true,
      data: { streamingState, backgroundTasks: [], messages: [] },
    });
    const store = useAIStreamStore.getState();
    const { unmount } = await mountSubscription();
    let streamingState = "streaming";
    let failRefetch = true;
    const observer = new QueryObserver(queryClient, {
      queryKey: [CACHE_KEY],
      queryFn: () =>
        failRefetch
          ? Promise.reject(new Error("Fixture transport failure"))
          : Promise.resolve(response(streamingState)),
      retry: false,
      staleTime: Infinity,
    });
    queryClient.setQueryData([CACHE_KEY], response("idle"));
    const stopObserving = observer.subscribe(() => undefined);
    try {
      store.setAborting(THREAD_ID, true);
      store.setPending(THREAD_ID, true);

      // The failed fetch leaves an idle response from before the run.
      await resync();
      expect(observer.getCurrentResult().isRefetchError).toBe(true);
      expect(store.isAborting(THREAD_ID)).toBe(true);
      expect(store.isPending(THREAD_ID)).toBe(true);

      failRefetch = false;
      await resync();
      expect(store.isAborting(THREAD_ID)).toBe(true);
      expect(store.isPending(THREAD_ID)).toBe(true);

      streamingState = "idle";
      await resync();
      expect(store.isAborting(THREAD_ID)).toBe(false);
      expect(store.isPending(THREAD_ID)).toBe(false);
    } finally {
      stopObserving();
      await unmount();
      queryClient.removeQueries({ queryKey: [CACHE_KEY], exact: true });
    }
  });

  it("skips server snapshot resyncs while readEnabled is false and enables them without re-subscribing", async () => {
    const { queryClient } = await import("./store");
    const response = {
      success: true,
      data: { streamingState: "idle", backgroundTasks: [], messages: [] },
    };
    subscribeCount = 0;
    const { setReadEnabled, unmount } = await mountSubscription(false);
    const initialSubscribes = subscribeCount;
    const queryFn = mock(() => Promise.resolve(response));
    const observer = new QueryObserver(queryClient, {
      queryKey: [CACHE_KEY],
      queryFn,
      retry: false,
      staleTime: Infinity,
    });
    queryClient.setQueryData([CACHE_KEY], response);
    const stopObserving = observer.subscribe(() => undefined);
    try {
      expect(resyncHandlers.length).toBeGreaterThan(0);
      expect(
        resyncHandlers.every((entry) => entry.canReadServerSnapshot() === false),
      ).toBe(true);

      // Provisional thread: tab resume or replay gap must not GET the server yet.
      await resync();
      expect(queryFn).not.toHaveBeenCalled();

      // Once the server confirms the thread, snapshot reads re-enable in place
      // without tearing down or re-subscribing the WS channels.
      await setReadEnabled(true);
      expect(subscribeCount).toBe(initialSubscribes);
      expect(
        resyncHandlers.every((entry) => entry.canReadServerSnapshot() === true),
      ).toBe(true);

      await resync();
      expect(queryFn).toHaveBeenCalledTimes(1);
    } finally {
      stopObserving();
      await unmount();
      queryClient.removeQueries({ queryKey: [CACHE_KEY], exact: true });
    }
  });

  it("reuses an already in-flight fetch on tab-resume resync instead of spawning an overlapping duplicate", async () => {
    const { useAIStreamStore } = await import(
      "../../agent/ai-stream/stream/hooks/store"
    );
    const { queryClient } = await import("./store");
    const response = {
      success: true,
      data: { streamingState: "idle", backgroundTasks: [], messages: [] },
    };
    const store = useAIStreamStore.getState();
    const { unmount } = await mountSubscription();
    let resolveInFlight: ((value: typeof response) => void) | undefined;
    const queryFn = mock(
      () =>
        new Promise<typeof response>((resolve) => {
          resolveInFlight = resolve;
        }),
    );
    const observer = new QueryObserver(queryClient, {
      queryKey: [CACHE_KEY],
      queryFn,
      retry: false,
      staleTime: Infinity,
    });
    queryClient.setQueryData([CACHE_KEY], {
      success: true,
      data: { streamingState: "streaming", backgroundTasks: [], messages: [] },
    });
    const stopObserving = observer.subscribe(() => undefined);
    try {
      store.setAborting(THREAD_ID, true);
      store.setPending(THREAD_ID, true);

      // Simulate refetchOnWindowFocus starting right before WS resume-reconcile.
      const pendingFetch = observer.refetch();
      expect(queryFn).toHaveBeenCalledTimes(1);

      // Resync arrives while that fetch is still in flight: must not start a 2nd fetch.
      await resync();
      expect(queryFn).toHaveBeenCalledTimes(1);

      // When the single in-flight fetch finishes, missed side effects still replay.
      resolveInFlight?.(response);
      await pendingFetch;
      for (let i = 0; i < 10; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(store.isAborting(THREAD_ID)).toBe(false);
      expect(store.isPending(THREAD_ID)).toBe(false);
    } finally {
      stopObserving();
      await unmount();
      queryClient.removeQueries({ queryKey: [CACHE_KEY], exact: true });
    }
  });
});
