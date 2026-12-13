import { expect, it, mock } from "bun:test";

import messagesDefinition from "../../agent/chat/threads/[threadId]/messages/definition";
import { DefaultFolderId } from "../../core/execution-context";
import type { JwtPayloadType } from "../../identity/auth/types";
import type { EndpointLogger } from "../../logger/types";
import { createEndpointEmitter } from "./emitter";
import { clearLocalBroadcast, registerLocalBroadcast } from "./local-broadcast";
import { clearRemoteRelay, registerRemoteRelay } from "./relay-hook";

it("reads chat event declarations once and relays each content delta after local delivery", () => {
  const { GET } = messagesDefinition;
  const declarations = GET.events;
  const originalEvents = Object.getOwnPropertyDescriptor(GET, "events");
  const readDeclarations = mock(() => declarations);
  const threadId = "11111111-1111-4111-8111-111111111111";
  const user: JwtPayloadType = {
    isPublic: false,
    id: "fixture-user",
    leadId: "fixture-lead",
    roles: [],
  };
  const logger: EndpointLogger = {
    isDebugEnabled: false,
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    vibe: () => undefined,
  };
  const order: string[] = [];
  registerLocalBroadcast({
    broadcastToAll: (_channel, _event, envelope) => {
      order.push(`local ${envelope.eventName}`);
    },
    broadcastBatch: () => undefined,
    isChannelLive: () => true,
    closeConnectorSocket: () => undefined,
  });
  registerRemoteRelay(({ envelope, syncDomain }) => {
    order.push(`remote ${syncDomain ?? "none"} ${envelope.eventName}`);
  });
  try {
    Object.defineProperty(GET, "events", {
      configurable: true,
      get: readDeclarations,
    });
    const urlPathParams = { threadId };
    const emit = createEndpointEmitter(GET, logger, user, {
      urlPathParams,
      requestData: { rootFolderId: DefaultFolderId.PRIVATE },
    });
    for (const content of ["hello", " there"]) {
      emit("content-delta", {
        urlPathParams,
        responseData: { messages: [{ id: threadId, content }] },
      });
    }
    expect(order).toEqual([
      "local content-delta",
      "remote threads content-delta",
      "local content-delta",
      "remote threads content-delta",
    ]);
    expect(readDeclarations).toHaveBeenCalledTimes(1);
  } finally {
    clearRemoteRelay();
    clearLocalBroadcast();
    if (originalEvents) {
      Object.defineProperty(GET, "events", originalEvents);
    } else {
      Reflect.deleteProperty(GET, "events");
    }
  }
});
