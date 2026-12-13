import "server-only";

import { createServer, type OutgoingHttpHeaders, request } from "node:http";
import { connect } from "node:net";

import { inspectPublicHttpUrl } from "next-vibe/core/utils/ssrf-guard";

/** Chrome sends requests and CONNECT tunnels through this local proxy. */
export async function startBrowserEgressProxy(
  signal?: AbortSignal,
): Promise<number | null> {
  const server = createServer((incoming, outgoing) => {
    void (async (): Promise<void> => {
      const target = URL.parse(incoming.url ?? "");
      if (!target || target.protocol !== "http:") {
        outgoing.writeHead(403).end();
        return;
      }
      const address = await resolveBrowserAddress(target);
      if (!address) {
        outgoing.writeHead(403).end();
        return;
      }
      if (outgoing.destroyed) {
        return;
      }
      const headers: OutgoingHttpHeaders = {
        ...incoming.headers,
        host: target.host,
      };
      delete headers["proxy-authorization"];
      delete headers["proxy-connection"];
      const upstream = request(
        {
          host: address,
          port: target.port || 80,
          method: incoming.method,
          path: target.pathname + target.search,
          headers,
          agent: false,
        },
        (response) => {
          outgoing.writeHead(response.statusCode ?? 502, response.headers);
          response.pipe(outgoing);
          response.on("error", () => outgoing.destroy());
        },
      );
      upstream.on("error", () => {
        if (outgoing.headersSent) {
          outgoing.destroy();
        } else {
          outgoing.writeHead(502).end();
        }
      });
      outgoing.on("close", () => upstream.destroy());
      incoming.pipe(upstream);
    })().catch(() => outgoing.destroy());
  });

  server.on("connect", (incoming, client, head) => {
    client.on("error", () => client.destroy());
    void (async (): Promise<void> => {
      const authority = incoming.url ?? "";
      const target = URL.parse(`https://${authority}`);
      if (!target || !/^(?:\[[a-f\d:]+\]|[\w.-]+):\d+$/i.test(authority)) {
        client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
        return;
      }
      const address = await resolveBrowserAddress(target);
      if (!address) {
        client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
        return;
      }
      if (client.destroyed) {
        return;
      }
      const upstream = connect({
        host: address,
        port: Number(target.port || 443),
      });
      upstream.on("error", () => client.destroy());
      client.on("close", () => upstream.destroy());
      upstream.on("close", () => client.destroy());
      upstream.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        upstream.write(head);
        client.pipe(upstream).pipe(client);
      });
    })().catch(() => client.destroy());
  });

  return await new Promise((resolve) => {
    server.on("error", () => resolve(null));
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.unref();
      const close = (): void => {
        server.close();
        server.closeAllConnections();
      };
      if (signal?.aborted) {
        close();
        resolve(null);
        return;
      }
      signal?.addEventListener("abort", close, { once: true });
      resolve(address && typeof address !== "string" ? address.port : null);
    });
  });
}

async function resolveBrowserAddress(target: URL): Promise<string | null> {
  const { refusal, pinnedAddress } = await inspectPublicHttpUrl(
    target.href,
    true,
  );
  return refusal
    ? null
    : (pinnedAddress ?? target.hostname.replace(/^\[|\]$/g, ""));
}
