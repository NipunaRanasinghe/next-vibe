/// <reference path="../../../unified-ui/hooks/jsdom.d.ts" />

import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { isRenderableMarkdownMediaSrc } from "../lib/markdown-media";
import { Markdown } from "./markdown";

describe("Markdown media", () => {
  it("renders a video link written as an image as playable video", () => {
    const html = renderToStaticMarkup(
      <Markdown content="![Recorded clip](/api/chat/files/example/clip.mp4?download=0)" />,
    );
    expect(html).toContain("<video");
    expect(html).toContain('controls=""');
    expect(html).toContain('src="/api/chat/files/example/clip.mp4?download=0"');
    expect(html).not.toContain("<img");
  });

  it("keeps image URLs with a video extension in their query as images", () => {
    const html = renderToStaticMarkup(
      <Markdown content="![Thumbnail](/images/thumbnail.png?for=clip.mp4)" />,
    );
    expect(html).toContain("<img");
    expect(html).not.toContain("<video");
  });

  it("renders an unavailable attachment for an invalid thread identifier", () => {
    const root = "/api/en-GLOBAL/vibe/agent/chat/threads/files";
    const thread = "7d3c1e6a-1b2f-4c55-9a0e-2f4b8c1d9e70";
    const invalid = renderToStaticMarkup(
      <Markdown content={`![Attachment](${root}/${thread}00/preview.webp)`} />,
    );
    const valid = renderToStaticMarkup(
      <Markdown content={`![Attachment](${root}/${thread}/preview.webp)`} />,
    );

    expect(invalid).toContain("unavailable");
    expect(invalid).not.toContain("<img");
    expect(valid).toContain(`<img src="${root}/${thread}/preview.webp"`);
  });

  it("renders an incomplete Cortex upload as an unavailable attachment", () => {
    const invalid = renderToStaticMarkup(
      <Markdown content="![Attachment](/uploads/placeholder.png?preview=1)" />,
    );
    const valid = renderToStaticMarkup(
      <Markdown content="![Thumbnail](https://cdn.example.com/uploads/photo.png)" />,
    );

    expect(invalid).toContain("unavailable");
    expect(invalid).not.toContain("<img");
    expect(valid).toContain('<img src="https://cdn.example.com/uploads/photo.png"');
  });

  it("renders relative and ellipsis placeholder image paths as text instead of broken img requests", () => {
    expect(isRenderableMarkdownMediaSrc("BASE/abc123.webp")).toBe(false);
    expect(isRenderableMarkdownMediaSrc("url")).toBe(false);
    expect(isRenderableMarkdownMediaSrc("./local.png")).toBe(false);
    expect(isRenderableMarkdownMediaSrc("//example.com/x.png")).toBe(false);
    expect(isRenderableMarkdownMediaSrc("/uploads/...")).toBe(false);
    expect(isRenderableMarkdownMediaSrc("/uploads/.../file.png")).toBe(false);
    expect(
      isRenderableMarkdownMediaSrc("https://example.com/uploads/..."),
    ).toBe(false);
    expect(isRenderableMarkdownMediaSrc("/api/chat/files/a/b.webp")).toBe(true);
    expect(
      isRenderableMarkdownMediaSrc("/api/chat/files/a/photo...v2.png"),
    ).toBe(true);
    expect(isRenderableMarkdownMediaSrc("https://cdn.example.com/a.webp")).toBe(
      true,
    );
    expect(isRenderableMarkdownMediaSrc("data:image/png;base64,AAAA")).toBe(
      true,
    );

    const html = renderToStaticMarkup(
      <Markdown content="![Generated scene](BASE/4b17f6cf-2c87-4231-94c6-0a9fd90e1c9d.webp)" />,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("Generated scene");
  });

  it("routes thinking-block markdown images through MarkdownImage so placeholders never render raw img tags", () => {
    const html = renderToStaticMarkup(
      <Markdown
        content={
          "<think>\n![Draft](url)\n\n![Hallucinated](/uploads/...)\n</think>\nFinal answer"
        }
        messageId="msg-1"
        collapseState={{
          isCollapsed: () => false,
          toggleCollapse: () => undefined,
        }}
      />,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("Draft");
    expect(html).toContain("Hallucinated");
    expect(html).toContain("Final answer");
  });

  it("renders a dot-only image host as text without an image request", () => {
    expect(isRenderableMarkdownMediaSrc("https://.../")).toBe(false);
    expect(
      isRenderableMarkdownMediaSrc("https://%2e%2e%2e/preview.png"),
    ).toBe(false);
    expect(
      isRenderableMarkdownMediaSrc("https://cdn.example.com./preview.png"),
    ).toBe(true);

    const html = renderToStaticMarkup(
      <Markdown content="![Generated preview](https://.../)" />,
    );
    expect(html).toContain("Generated preview");
    expect(html).not.toContain("<img");
  });

  it("records a visible markdown fallback for cross-origin URLs mimicking our storage path, but not same-origin storage URLs (prod L2oIwuaIcj__qxJj)", async () => {
    const { JSDOM } = await import("jsdom");
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { hasVisibleMarkdownImageFallback } = await import(
      "../../../logger/client-context"
    );

    const dom = new JSDOM("<!doctype html><body><div id='root'></div></body>", {
      url: "https://example.org/es-ES/threads/incognito/new",
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      HTMLImageElement: dom.window.HTMLImageElement,
      HTMLSpanElement: dom.window.HTMLSpanElement,
      Node: dom.window.Node,
      Event: dom.window.Event,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const names = Object.keys(globals);
    const saved = names.map((name) =>
      Object.getOwnPropertyDescriptor(globalThis, name),
    );
    Object.assign(globalThis, globals);

    const protoRect = dom.window.HTMLElement.prototype.getClientRects;
    dom.window.HTMLElement.prototype.getClientRects = (): DOMRectList => {
      const rect: DOMRect = {
        x: 0,
        y: 0,
        width: 100,
        height: 20,
        top: 0,
        right: 100,
        bottom: 20,
        left: 0,
        toJSON: (): Record<string, number> => ({}),
      };
      return {
        length: 1,
        item: (index: number): DOMRect | null => (index === 0 ? rect : null),
        [Symbol.iterator]: function* (): ArrayIterator<DOMRect> {
          yield rect;
        },
      };
    };

    try {
      const thread = "7d3c1e6a-1b2f-4c55-9a0e-2f4b8c1d9e70";
      const filePath = `/api/en-GLOBAL/vibe/agent/chat/threads/files/${thread}/preview.png`;

      const extContainer = dom.window.document.createElement("div");
      dom.window.document.body.append(extContainer);
      const extRoot = createRoot(extContainer);
      await act(async () => {
        extRoot.render(
          <Markdown content={`![Hallucinated](https://example.com${filePath})`} />,
        );
      });
      const extImg = extContainer.querySelector("img");
      expect(extImg).not.toBeNull();
      const extErr = new dom.window.Event("error");
      await act(async () => {
        extImg?.dispatchEvent(extErr);
      });
      expect(hasVisibleMarkdownImageFallback(extErr)).toBe(true);
      await act(async () => {
        extRoot.unmount();
      });

      const localContainer = dom.window.document.createElement("div");
      dom.window.document.body.append(localContainer);
      const localRoot = createRoot(localContainer);
      await act(async () => {
        localRoot.render(<Markdown content={`![Own](${filePath})`} />);
      });
      const localImg = localContainer.querySelector("img");
      expect(localImg).not.toBeNull();
      const localErr = new dom.window.Event("error");
      await act(async () => {
        localImg?.dispatchEvent(localErr);
      });
      expect(hasVisibleMarkdownImageFallback(localErr)).toBe(false);
      await act(async () => {
        localRoot.unmount();
      });
    } finally {
      dom.window.HTMLElement.prototype.getClientRects = protoRect;
      for (const [index, name] of names.entries()) {
        const descriptor = saved[index];
        if (descriptor) {
          Object.defineProperty(globalThis, name, descriptor);
        } else {
          Reflect.deleteProperty(globalThis, name);
        }
      }
      dom.window.close();
    }
  });
});
