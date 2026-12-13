import { expect, it, spyOn } from "bun:test";
import { JSDOM } from "jsdom";

import { VIBE_FRAME_MOUNT_API_PATH } from "./mount/constants";

it("keeps the browser's Indian English locale in the mount API URL", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  Object.defineProperty(dom.window.navigator, "language", { value: "en-IN" });
  const browser = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    requestIdleCallback: (): number => 0,
  };
  const originalDescriptors = Object.fromEntries(
    [...Object.keys(browser), "VibeFrame"].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  const request = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ data: { widgets: [] } }),
  );
  try {
    for (const [key, value] of Object.entries(browser)) {
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }
    const { VibeFrame } = await import("./embed");
    VibeFrame.mount({
      serverUrl: "https://example.com",
      endpoint: "contact_POST",
      target: dom.window.document.body,
    });
    try {
      expect(request.mock.calls[0]?.[0]).toBe(
        `https://example.com/api/en-IN${VIBE_FRAME_MOUNT_API_PATH}`,
      );
    } finally {
      VibeFrame.destroyAll();
    }
  } finally {
    request.mockRestore();
    dom.window.close();
    for (const [key, descriptor] of Object.entries(originalDescriptors)) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  }
});
