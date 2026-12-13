import { connect } from "node:net";

import { expect, it } from "bun:test";

import { startBrowserEgressProxy } from "./egress-proxy";

async function exchange(port: number, message: string): Promise<string> {
  return await new Promise((resolve, reject) => {
    const client = connect({ host: "127.0.0.1", port }, () =>
      client.write(message),
    );
    client.setTimeout(2_000, () =>
      client.destroy(new Error("Proxy did not respond")),
    );
    client.setEncoding("utf8");
    let response = "";
    client.on("data", (chunk: string) => {
      response += chunk;
    });
    client.on("end", () => resolve(response));
    client.on("error", reject);
  });
}

it("refuses private HTTP and CONNECT destinations at the browser proxy", async () => {
  const controller = new AbortController();
  try {
    const port = await startBrowserEgressProxy(controller.signal);
    expect(port).not.toBeNull();
    if (port === null) {
      return;
    }
    for (const [method, target] of [
      ["GET", "http://device.internal/status"],
      ["GET", "http://127.0.0.1:8080/status"],
      ["CONNECT", "[::1]:443"],
      ["CONNECT", "169.254.169.254:443"],
    ]) {
      expect(
        await exchange(
          port,
          `${method} ${target} HTTP/1.1\r\nHost: local\r\nConnection: close\r\n\r\n`,
        ),
      ).toStartWith("HTTP/1.1 403");
    }
  } finally {
    controller.abort();
  }
});
