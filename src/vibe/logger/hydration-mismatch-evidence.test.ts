/// <reference path="../unified-ui/hooks/jsdom.d.ts" />

import { describe, expect, it } from "bun:test";
import { JSDOM } from "jsdom";

import {
  compareHydratedText,
  hydrationMismatchKind,
  isHydrationTextMismatch,
  locateHydrationMismatch,
  readHydrationClientEnvironment,
  textShape,
} from "./hydration-mismatch-evidence";

function page(body: string): Document {
  return new JSDOM(`<!doctype html><body>${body}</body>`).window.document;
}

describe("compareHydratedText", () => {
  it("reports nothing for identical text", () => {
    const html = "<main><p>Hello</p><span>42</span></main>";
    expect(compareHydratedText(page(html), page(html))).toMatchObject({
      differenceCount: 0,
      differences: [],
    });
  });

  it("names the changed node by path with lengths and shapes, never the text", () => {
    const result = compareHydratedText(
      page("<main><div><span>12.5 credits</span></div><p>Same</p></main>"),
      page("<main><div><span>13 credits</span></div><p>Same</p></main>"),
    );
    expect(result.differenceCount).toBe(1);
    expect(result.differences[0]).toEqual({
      path: "main>div>span#0",
      kind: "changed",
      serverLength: 12,
      clientLength: 10,
      serverShape: "currency",
      clientShape: "currency",
    });
    expect(JSON.stringify(result)).not.toContain("credits");
  });

  it("reports nodes present on one side only and ignores scripts", () => {
    const result = compareHydratedText(
      page("<main><p>A</p><script>var x = 1</script></main>"),
      page("<main><p>A</p><p>B</p><script>var x = 2</script></main>"),
    );
    expect(result.differences.map((d) => d.kind)).toEqual(["client-only"]);
  });

  it("reports script changes in short labels without including either text", () => {
    const result = compareHydratedText(
      page("<main><a>Terms</a><a>Privacy</a><a>Back to chat</a><a>Legal</a></main>"),
      page("<main><a>条款</a><a>Privacy 条款</a><a>チャットに戻る</a><a>Условия</a></main>"),
    );
    expect(result.differences.map((difference) => difference.scriptChange)).toEqual([
      "latin-to-han",
      undefined,
      "latin-to-kana",
      "latin-to-cyrillic",
    ]);
    expect(JSON.stringify(result)).not.toContain("Terms");
    expect(JSON.stringify(result)).not.toContain("条款");
    expect(JSON.stringify(result)).not.toContain("Условия");
  });

  it("reports changed text before layout nodes the recovery render dropped", () => {
    // A phone loses the desktop sidebar once React re-renders on the client:
    // six server-only labels come first in document order, the real
    // mismatch (a date) comes last and must still be reported.
    const sidebar = ["Private", "Incognito", "Shared", "Public", "Background", "Remote"]
      .map((label) => `<button>${label}</button>`)
      .join("");
    const result = compareHydratedText(
      page(`<aside><nav>${sidebar}</nav></aside><main><span>January 7</span></main>`),
      page("<aside></aside><main><span>January 8</span></main>"),
    );
    expect(result.differenceCount).toBe(7);
    expect(result.changedCount).toBe(1);
    expect(result.differences[0]).toMatchObject({
      path: "main>span#0",
      kind: "changed",
    });
    expect(result.differences.slice(1).map((d) => d.kind)).toEqual(
      Array.from({ length: 4 }, () => "server-only"),
    );
  });
});

describe("locateHydrationMismatch", () => {
  it("uses the failure-time document when navigation beats the HTML response", async () => {
    const live = new JSDOM(
      '<!doctype html><html lang="fr"><body><main><a>Chat</a></main></body></html>',
    ).window;
    const original = {
      document: Object.getOwnPropertyDescriptor(globalThis, "document"),
      DOMParser: Object.getOwnPropertyDescriptor(globalThis, "DOMParser"),
      fetch: Object.getOwnPropertyDescriptor(globalThis, "fetch"),
    };
    const response = Promise.withResolvers<Response>();
    Object.defineProperties(globalThis, {
      document: { configurable: true, value: live.document },
      DOMParser: { configurable: true, value: live.DOMParser },
      fetch: { configurable: true, value: () => response.promise },
    });
    Object.defineProperties(live.document, {
      readyState: { configurable: true, value: "loading" },
      visibilityState: { configurable: true, value: "hidden" },
    });
    try {
      const observed: Parameters<
        Parameters<typeof locateHydrationMismatch>[1]
      >[] = [];
      const locate = locateHydrationMismatch(
        "https://example.com/en-GLOBAL/user/signup",
        (...sample) => observed.push(sample),
      );
      live.document.documentElement.lang = "de";
      live.document.body.innerHTML = "<main><h1>Another page</h1></main>";
      Object.defineProperties(live.document, {
        readyState: { configurable: true, value: "complete" },
        visibilityState: { configurable: true, value: "visible" },
      });
      const requestId = "00000000-0000-4000-8000-000000000001";
      response.resolve(
        new Response(
          '<!doctype html><html lang="en"><body><main><a>Back to chat</a></main></body></html>',
          {
            headers: {
              "server-timing":
                `vibe-edge;desc="s2", vibe-edge-request;desc="${requestId}"`,
            },
          },
        ),
      );
      await locate;
      expect(observed).toEqual([
        [
          {
            serverTextNodes: 1,
            clientTextNodes: 1,
            changedCount: 1,
            differenceCount: 1,
            differences: [
              {
                path: "main>a#0",
                kind: "changed",
                serverLength: 12,
                clientLength: 4,
                serverShape: "short-word",
                clientShape: "short-word",
              },
            ],
          },
          { server: "en", client: "fr" },
          {
            clientReadyState: "loading",
            clientVisibility: "hidden",
            comparisonEdgeNode: "s2",
            comparisonEdgeRequestId: requestId,
          },
        ],
      ]);
    } finally {
      for (const [key, descriptor] of Object.entries(original)) {
        if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor);
        } else {
          Reflect.deleteProperty(globalThis, key);
        }
      }
    }
  });
});

describe("readHydrationClientEnvironment", () => {
  it("names the language, locale and time zone that default formatting uses", () => {
    const env = readHydrationClientEnvironment();
    expect(typeof env.timeZone).toBe("string");
    expect(typeof env.intlLocale).toBe("string");
    expect(Number.isInteger(env.utcOffsetMinutes)).toBe(true);
  });
});

describe("textShape", () => {
  it("classifies without exposing content", () => {
    expect(textShape("  ")).toBe("empty");
    expect(textShape("1,204.5")).toBe("number");
    expect(textShape("5 minutes ago")).toBe("date-or-time");
    expect(textShape("Hello")).toBe("short-word");
    expect(textShape("A longer sentence about nothing")).toBe("text");
  });
});

describe("isHydrationTextMismatch", () => {
  it("matches the text-mismatch React errors only", () => {
    expect(isHydrationTextMismatch("Minified React error #418; visit")).toBe(
      true,
    );
    expect(isHydrationTextMismatch("Minified React error #419; visit")).toBe(
      false,
    );
  });

  it("extracts only React's bounded mismatch kind before error URL redaction", () => {
    expect(hydrationMismatchKind(
      "Minified React error #418; visit https://react.dev/errors/418?args[]=text&args[]=fixture",
    )).toBe("text");
    expect(hydrationMismatchKind(
      "Minified React error #418; visit https://react.dev/errors/418?args%5B%5D=HTML",
    )).toBe("html");
    expect(hydrationMismatchKind(
      "Minified React error #418; visit https://react.dev/errors/418?args[]=other",
    )).toBe("unavailable");
    expect(hydrationMismatchKind(
      "Minified React error #419; visit https://react.dev/errors/418?args[]=text",
    )).toBeUndefined();
  });
});
