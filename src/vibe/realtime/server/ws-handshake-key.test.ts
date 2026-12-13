import { connect } from "node:net";

import { expect, it, mock } from "bun:test";

import { LEAD_ID_COOKIE_NAME } from "@/env/constants";

import { OperationalOutcome } from "../../logger/operational-outcomes";
import { createEndpointLogger } from "../../logger/server";
import type { EndpointLogger } from "../../logger/types";
import { startWebSocketServer } from "./server";

const edgeRequestId = "28c75502-d8b5-48ed-82c7-41e02e55f6d5";
const legacyRequestId = "c1c902f7-7210-4623-b7cd-398c51297ceb";

/** First response line of a raw HTTP/1.1 upgrade request. */
function sendUpgrade(port: number, key: string): Promise<string> {
  const { promise, resolve } = Promise.withResolvers<string>();
  const socket = connect(port, "127.0.0.1", () => {
    socket.write(
      [
        "GET /ws HTTP/1.1",
        `Host: 127.0.0.1:${String(port)}`,
        `Origin: http://127.0.0.1:${String(port)}`,
        `Cookie: ${LEAD_ID_COOKIE_NAME}=6c4d6f2e-1b7a-4c1e-9a55-2d1f6f0b9a11`,
        "User-Agent: Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `X-Vibe-Edge-Request-Id: ${edgeRequestId}`,
        `X-Request-Id: ${legacyRequestId}`,
        `Sec-WebSocket-Key: ${key}`,
        "Sec-WebSocket-Version: 13",
        "",
        "",
      ].join("\r\n"),
    );
  });
  let received = "";
  socket.on("data", (chunk) => {
    received += chunk.toString();
    if (received.includes("\r\n")) {
      resolve(received.split("\r\n", 1)[0] ?? "");
      socket.destroy();
    }
  });
  socket.on("error", () => resolve(received));
  return promise;
}

it("answers a handshake with a wrong-length key before auth and counts it", async () => {
  const probe = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(null),
  });
  const port = probe.port;
  probe.stop(true);
  if (port === undefined) {
    expect(port).toBeDefined();
    return;
  }
  const base = createEndpointLogger(false, "en-US");
  const info = mock<EndpointLogger["info"]>();
  const warn = mock<EndpointLogger["warn"]>();
  const server = startWebSocketServer({
    port,
    hostname: "127.0.0.1",
    logger: { ...base, info, warn },
  });
  try {
    // Prod lP2VJzevz2LFq1KB: Bun refuses to upgrade any key that is not 24
    // characters, which used to surface as "[WS] Authenticated upgrade failed".
    expect(await sendUpgrade(port, "c2hvcnQta2V5")).toBe(
      "HTTP/1.1 400 Bad Request",
    );
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.WS_MALFORMED_HANDSHAKE_KEY,
      expect.objectContaining({
        browserHandshake: true,
        userAgentFamily: "firefox",
        ingressRequestId: edgeRequestId,
        upgradeEvidence: expect.objectContaining({ webSocketKeyLength: 12 }),
      }),
    );
    // A valid RFC 6455 key from the same client still upgrades.
    expect(await sendUpgrade(port, "dGhlIHNhbXBsZSBub25jZQ==")).toBe(
      "HTTP/1.1 101 Switching Protocols",
    );
    expect(
      warn.mock.calls.filter(
        ([message]) => message === "[WS] Authenticated upgrade failed",
      ),
    ).toEqual([]);
  } finally {
    server.stop();
  }
});

/** Full raw response head of a plain GET (no Upgrade) to /ws. */
function sendPlainGet(port: number, path: string): Promise<string> {
  const { promise, resolve } = Promise.withResolvers<string>();
  const socket = connect(port, "127.0.0.1", () => {
    socket.write(
      [
        `GET ${path} HTTP/1.1`,
        `Host: 127.0.0.1:${String(port)}`,
        `Origin: http://127.0.0.1:${String(port)}`,
        "X-Forwarded-Proto: https",
        `X-Request-Id: ${legacyRequestId}`,
        "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version: 13",
        "Connection: close",
        "",
        "",
      ].join("\r\n"),
    );
  });
  let received = "";
  socket.on("data", (chunk) => {
    received += chunk.toString();
    if (received.includes("\r\n\r\n")) {
      resolve(received.split("\r\n\r\n", 1)[0] ?? "");
      socket.destroy();
    }
  });
  socket.on("error", () => resolve(received));
  socket.on("close", () => resolve(received));
  return promise;
}

it("answers /ws without Upgrade headers with 426, counts it and names the handshake for the page", async () => {
  const probe = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(null),
  });
  const port = probe.port;
  probe.stop(true);
  if (port === undefined) {
    expect(port).toBeDefined();
    return;
  }
  const base = createEndpointLogger(false, "en-US");
  const info = mock<EndpointLogger["info"]>();
  const server = startWebSocketServer({
    port,
    hostname: "127.0.0.1",
    logger: { ...base, info },
  });
  try {
    // Prod 12-11 08:31-09:44: a proxy on the visitor's path stripped Upgrade,
    // Next answered the locale redirect 307 /en-GB/ws, the page saw 1006.
    const requestId = "48d89c3f-fca3-4f18-b7e9-0bcef660b02e";
    const head = await sendPlainGet(
      port,
      `/ws?requestId=${requestId}&rf=1&hb=1&retry=1`,
    );
    expect(head.split("\r\n", 1)[0]).toBe("HTTP/1.1 426 Upgrade Required");
    expect(head.toLowerCase()).toContain(
      `set-cookie: vibe_ws_refusal=upgrade-stripped.${requestId}; path=/; max-age=600; samesite=lax; secure`,
    );
    expect(info).toHaveBeenCalledWith(
      OperationalOutcome.WS_UPGRADE_HEADERS_STRIPPED,
      expect.objectContaining({
        requestId,
        clientRetry: true,
        browserHandshake: true,
        userAgentFamily: "chrome",
        ingressRequestId: legacyRequestId,
        upgradeEvidence: expect.objectContaining({
          upgradeHeader: null,
          connectionHasUpgrade: false,
        }),
      }),
    );
  } finally {
    server.stop();
  }
});
