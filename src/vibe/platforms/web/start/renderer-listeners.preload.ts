/**
 * Preloaded into the production Next.js renderer (`bun --bun --preload <this>
 * next start`, see ./next-renderer-command.ts) before Next creates its HTTP
 * server.
 *
 * On SIGTERM the renderer stops accepting new connections while its AI runs
 * drain (src/instrumentation.ts). Node lists open servers through
 * `process._getActiveHandles()`; Bun returns an empty list there, and Bun's
 * `node:http` Server is not a `node:net` Server. Next keeps its server private,
 * so the only seam that sees it is `listen()` itself: record every HTTP server
 * that starts listening in this process (./renderer-listeners.ts closes them).
 */
import { Server } from "node:http";

import { z } from "zod";

import { recordRendererWarmupRequest } from "./renderer-listeners";

const ListenMethodSchema = z.custom<Server["listen"]>(
  (v) => typeof v === "function",
);

if (globalThis.__vibeRendererListeners === undefined) {
  const listeners = new Set<Server>();
  globalThis.__vibeRendererListeners = listeners;
  const originalListen = ListenMethodSchema.safeParse(
    Reflect.get(Server.prototype, "listen"),
  );
  if (originalListen.success) {
    const listen = originalListen.data;
    // `listen` is overloaded; forward every call shape unchanged.
    Object.defineProperty(Server.prototype, "listen", {
      configurable: true,
      writable: true,
      value: function recordListener(
        this: Server,
        ...args: Parameters<Server["listen"]>
      ): Server {
        if (!listeners.has(this)) {
          listeners.add(this);
          this.prependListener("request", recordRendererWarmupRequest);
          this.once("close", () => {
            this.removeListener("request", recordRendererWarmupRequest);
            listeners.delete(this);
          });
        }
        return Reflect.apply(listen, this, args);
      },
    });
  }
}
