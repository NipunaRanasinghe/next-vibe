/// <reference path="./jsdom.d.ts" />

import { QueryObserver } from "@tanstack/react-query";
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { JSDOM } from "jsdom";
import type { WidgetData } from "next-vibe/core/utils/json";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { ChannelResyncRequest } from "next-vibe/realtime/client/client";
import type { AnyEndpointEventEnvelope } from "next-vibe/realtime/core/structured-events";
import type { JSX } from "react";

/**
 * Prod reports 2026-12-05 to 2026-12-07 (Android Chrome tab and installed
 * PWA): back in the chat mid-run, it hung in about half the cases until a
 * reload. The catch-up read of the thread takes seconds on a cellular link
 * while events keep arriving. When the read landed, its older snapshot
 * replaced the cache and wiped them: a step created meanwhile vanished (its
 * deltas and final content had nothing to attach to) and a run that ended
 * meanwhile kept its stop state. Events applied during a read are now applied
 * again on top of its snapshot.
 */

type EventHandler = (envelope: AnyEndpointEventEnvelope) => void;
const eventHandlers: EventHandler[] = [];
const resyncHandlers: Array<(request: ChannelResyncRequest) => void> = [];

void mock.module("../../realtime/client/client", () => ({
  subscribeToChannel: (
    _channel: string,
    _event: string,
    handler: EventHandler,
  ): (() => void) => {
    eventHandlers.push(handler);
    return (): void => {
      eventHandlers.splice(eventHandlers.indexOf(handler), 1);
    };
  },
  getChannelCursor: (): number | null => null,
  onChannelResync: (
    _channel: string,
    handler: (request: ChannelResyncRequest) => void,
  ): (() => void) => {
    resyncHandlers.push(handler);
    return (): void => {
      resyncHandlers.splice(resyncHandlers.indexOf(handler), 1);
    };
  },
}));
void mock.module("../../realtime/core/channel", () => ({
  buildWsChannel: (): string => "ws-path-channel",
  buildUserWsChannel: (): string => "user/u1/ws-path-channel",
}));

const dom = new JSDOM("<!doctype html><html><body></body></html>");
const storage = new Map<string, string>();

beforeAll(() => {
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    localStorage: {
      getItem: (key: string): string | null => storage.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        storage.set(key, value);
      },
      removeItem: (key: string): void => {
        storage.delete(key);
      },
    },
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
  warn: () => undefined,
  vibe: () => undefined,
  error: () => undefined,
};
const CACHE_KEY = "messages-thread-inflight";
const THREAD_ID = "11111111-1111-4111-8111-111111111111";
const PROMPT_ID = "22222222-2222-4222-8222-222222222222";
const STEP_ONE_ID = "33333333-3333-4333-8333-333333333333";
const STEP_TWO_ID = "44444444-4444-4444-8444-444444444444";
const AT = "2026-12-07T18:00:00.000Z";

function row(
  id: string,
  role: "user" | "assistant",
  content: string,
  parentId: string | null,
): { [key: string]: WidgetData } {
  return {
    id,
    threadId: THREAD_ID,
    role,
    isAI: role === "assistant",
    content,
    parentId,
    sequenceId: role === "assistant" ? STEP_ONE_ID : null,
    model: null,
    skill: null,
    metadata: {},
    createdAt: AT,
    updatedAt: AT,
    authorId: null,
    authorName: null,
    errorType: null,
    errorCode: null,
    errorMessage: null,
    upvotes: 0,
    downvotes: 0,
  };
}

function response(
  streamingState: string,
  messages: Array<{ [key: string]: WidgetData }>,
): { success: true; data: { [key: string]: WidgetData } } {
  return {
    success: true,
    data: { streamingState, backgroundTasks: [], messages },
  };
}

function deliver(eventName: string, responseData: WidgetData): void {
  for (const handler of [...eventHandlers]) {
    handler({
      endpointPath: ["vibe", "agent", "chat", "threads", "[threadId]", "messages"],
      endpointMethod: "GET",
      eventName,
      responseData,
      requestData: { rootFolderId: "private" },
      urlPathParams: { threadId: THREAD_ID },
      payload: undefined,
    });
  }
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function mountSubscription(): Promise<() => Promise<void>> {
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { useEndpointSubscription } = await import(
    "./use-endpoint-subscription"
  );
  const { default: messagesDefinition } = await import(
    "../../agent/chat/threads/[threadId]/messages/definition"
  );
  function Subscriber(): JSX.Element | null {
    useEndpointSubscription(
      messagesDefinition.GET,
      true,
      { threadId: THREAD_ID },
      { rootFolderId: "private" },
      logger,
      CACHE_KEY,
      user,
      "en-US",
      true,
    );
    return null;
  }
  const root = createRoot(dom.window.document.createElement("div"));
  await act(async () => {
    root.render(<Subscriber />);
  });
  return async (): Promise<void> => {
    await act(async () => {
      root.unmount();
    });
  };
}

function cachedMessages(
  data: { success: boolean; data?: { [key: string]: WidgetData } } | undefined,
): Array<{ id: WidgetData; content: WidgetData }> {
  const messages = data?.data?.["messages"];
  if (!Array.isArray(messages)) {
    return [];
  }
  return messages.flatMap((message) =>
    message && typeof message === "object" && !Array.isArray(message) && !(message instanceof Date)
      ? [{ id: message["id"], content: message["content"] }]
      : [],
  );
}

describe("useEndpointSubscription keeps events that arrive during a read", () => {
  it("applies whole response fields from chat audio and stream-finished events", async () => {
    const { queryClient } = await import("./store");
    const unmount = await mountSubscription();
    const audio = {
      // The final marker carries the same fields as a playable chunk.
      audioData: "",
      chunkIndex: 1,
      audioMessageId: STEP_ONE_ID,
      audioIsFinal: true,
      audioText: "",
    };
    queryClient.setQueryData([CACHE_KEY], response("streaming", []));
    try {
      deliver("audio-chunk", audio);
      deliver("stream-finished", { streamingState: "idle" });
      expect(queryClient.getQueryData([CACHE_KEY])).toEqual({
        success: true,
        data: { ...response("idle", []).data, ...audio },
      });
      await settle();
    } finally {
      await unmount();
      queryClient.removeQueries({ queryKey: [CACHE_KEY], exact: true });
    }
  });

  it("applies a step created and a run ended mid-read on top of the read's snapshot", async () => {
    const { queryClient } = await import("./store");
    const unmount = await mountSubscription();
    // The snapshot the server took when the read started: step one half
    // written, run still streaming.
    const snapshot = response("streaming", [
      row(PROMPT_ID, "user", "plan it", null),
      row(STEP_ONE_ID, "assistant", "stepone alpha", PROMPT_ID),
    ]);
    let land: ((value: typeof snapshot) => void) | undefined;
    const queryFn = mock(
      () =>
        new Promise<typeof snapshot>((resolve) => {
          land = resolve;
        }),
    );
    const observer = new QueryObserver(queryClient, {
      queryKey: [CACHE_KEY],
      queryFn,
      retry: false,
      staleTime: Infinity,
    });
    queryClient.setQueryData(
      [CACHE_KEY],
      response("streaming", [row(PROMPT_ID, "user", "plan it", null)]),
    );
    const stopObserving = observer.subscribe(() => undefined);
    try {
      const read = observer.refetch();
      expect(queryFn).toHaveBeenCalledTimes(1);

      // While the read downloads: step one gets its last delta and final
      // content, step two starts, streams and ends, the run finishes.
      deliver("content-delta", {
        messages: [{ id: STEP_ONE_ID, content: " beta" }],
      });
      deliver("content-done", {
        messages: [
          { id: STEP_ONE_ID, content: "stepone alpha beta", metadata: {} },
        ],
      });
      deliver("message-created", {
        streamingState: "streaming",
        messages: [row(STEP_TWO_ID, "assistant", "", STEP_ONE_ID)],
      });
      deliver("content-delta", {
        messages: [{ id: STEP_TWO_ID, content: "final answer" }],
      });
      deliver("content-done", {
        messages: [{ id: STEP_TWO_ID, content: "final answer", metadata: {} }],
      });
      deliver("streaming-state-changed", { streamingState: "idle" });
      deliver("stream-finished", { streamingState: "idle" });
      await settle();

      land?.(snapshot);
      await read;
      await settle();

      const cached = queryClient.getQueryData<{
        success: boolean;
        data?: { [key: string]: WidgetData };
      }>([CACHE_KEY]);
      expect(cached?.data?.["streamingState"]).toBe("idle");
      expect(cachedMessages(cached)).toEqual([
        { id: PROMPT_ID, content: "plan it" },
        { id: STEP_ONE_ID, content: "stepone alpha beta" },
        { id: STEP_TWO_ID, content: "final answer" },
      ]);
    } finally {
      stopObserving();
      await unmount();
      queryClient.removeQueries({ queryKey: [CACHE_KEY], exact: true });
    }
  });

  it("reads again after an in-flight read when the gap ended after it started", async () => {
    const { queryClient } = await import("./store");
    const unmount = await mountSubscription();
    const resolvers: Array<(value: ReturnType<typeof response>) => void> = [];
    const queryFn = mock(
      () =>
        new Promise<ReturnType<typeof response>>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const observer = new QueryObserver(queryClient, {
      queryKey: [CACHE_KEY],
      queryFn,
      retry: false,
      staleTime: Infinity,
    });
    queryClient.setQueryData([CACHE_KEY], response("streaming", []));
    const stopObserving = observer.subscribe(() => undefined);
    try {
      // A resume read is under way; a resume resync reuses it.
      void observer.refetch();
      for (const handler of resyncHandlers) {
        handler({ freshReadRequired: false });
      }
      await settle();
      expect(queryFn).toHaveBeenCalledTimes(1);

      // Then a replacement socket acks: what went to the dead socket after
      // that read started is in no snapshot yet. Still one read at a time.
      for (const handler of resyncHandlers) {
        handler({ freshReadRequired: true });
      }
      await settle();
      expect(queryFn).toHaveBeenCalledTimes(1);

      // Once it lands, exactly one more read follows.
      resolvers[0]?.(response("streaming", []));
      await settle();
      expect(queryFn).toHaveBeenCalledTimes(2);
      resolvers[1]?.(response("idle", []));
      await settle();
      expect(queryFn).toHaveBeenCalledTimes(2);
      const cached = queryClient.getQueryData<{
        data?: { [key: string]: WidgetData };
      }>([CACHE_KEY]);
      expect(cached?.data?.["streamingState"]).toBe("idle");
    } finally {
      stopObserving();
      await unmount();
      queryClient.removeQueries({ queryKey: [CACHE_KEY], exact: true });
    }
  });
});
