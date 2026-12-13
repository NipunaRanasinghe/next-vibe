import { z } from "zod";

import { productionCdpRequestPatterns } from "./production-guard.mjs";

const acknowledgement = z.object({
  id: z.number().optional(),
  error: z.json().optional(),
});
const pausedRequest = z.object({
  method: z.literal("Fetch.requestPaused"),
  params: z.object({ requestId: z.string() }),
});

/** Keep the socket open until the test tab closes. */
export function protectTestCdpPage(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  const patterns = productionCdpRequestPatterns();
  const commands = [
    {
      id: 1,
      method: "Network.setBypassServiceWorker",
      params: { bypass: true },
    },
    ...(patterns.length > 0
      ? [
          {
            id: 2,
            method: "Fetch.enable",
            params: { patterns },
          },
        ]
      : []),
  ];
  let commandIndex = 0;
  let nextRequestId = commands.length + 1;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 3000);

    function cleanUp(): void {
      clearTimeout(timer);
      socket.removeEventListener("open", send);
      socket.removeEventListener("message", receive);
      socket.removeEventListener("close", fail);
      socket.removeEventListener("error", fail);
    }

    function fail(): void {
      cleanUp();
      socket.close();
      reject(
        new Error(
          "[test production guard] Chromium did not confirm the network block.",
        ),
      );
    }

    function send(): void {
      socket.send(JSON.stringify(commands[commandIndex]));
    }

    function receive(event: MessageEvent): void {
      try {
        const frameSchema = z.union([
          pausedRequest.transform((data) => ({
            kind: "paused" as const,
            data,
          })),
          acknowledgement.transform((data) => ({ kind: "ack" as const, data })),
        ]);
        const parsed = frameSchema.safeParse(JSON.parse(String(event.data)));
        if (!parsed.success) {
          return;
        }
        if (parsed.data.kind === "paused") {
          socket.send(
            JSON.stringify({
              id: nextRequestId++,
              method: "Fetch.failRequest",
              params: {
                requestId: parsed.data.data.params.requestId,
                errorReason: "BlockedByClient",
              },
            }),
          );
          return;
        }
        const reply = parsed.data.data;
        if (reply.id === undefined || reply.id !== commands[commandIndex]?.id) {
          return;
        }
        if (reply.error) {
          fail();
          return;
        }
        commandIndex++;
        if (commandIndex < commands.length) {
          send();
          return;
        }
        clearTimeout(timer);
        resolve(socket);
      } catch {
        fail();
      }
    }

    socket.addEventListener("open", send);
    socket.addEventListener("message", receive);
    socket.addEventListener("close", fail);
    socket.addEventListener("error", fail);
  });
}
