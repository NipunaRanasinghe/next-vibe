/// <reference path="../../../../unified-ui/hooks/jsdom.d.ts" />

import { describe, expect, it } from "bun:test";
import { JSDOM } from "jsdom";
import { LoggerContext } from "next-vibe/logger/context";
import { createEndpointLogger } from "next-vibe/logger/server";
import React, { Suspense, act, type JSX } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

import { Icon } from "./icon-component";

const logger = createEndpointLogger(false, "en-GLOBAL");

function BoundaryPrimary(): JSX.Element {
  return (
    <div id="boundary-primary">
      <Icon icon="lock" className="size-4" />
    </div>
  );
}

function BoundaryDeferred(): JSX.Element {
  return (
    <div id="boundary-deferred">
      <Icon icon="lock" className="size-4" />
    </div>
  );
}

function installDomGlobals(dom: JSDOM): () => void {
  const globals = ["document", "window", "IS_REACT_ACT_ENVIRONMENT"] as const;
  const previous = globals.map((key) =>
    Object.getOwnPropertyDescriptor(globalThis, key),
  );
  Object.assign(globalThis, {
    document: dom.window.document,
    window: dom.window,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return () => {
    globals.forEach((key, index) => {
      const descriptor = previous[index];
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    });
    dom.window.close();
  };
}

describe("Icon deferred Suspense hydration", () => {
  it("hydrates a deferred Suspense boundary without #418 after an earlier boundary warms the icon cache", async () => {
    const serverTree = (
      <LoggerContext.Provider value={logger}>
        <BoundaryPrimary />
        <Suspense fallback={null}>
          <BoundaryDeferred />
        </Suspense>
      </LoggerContext.Provider>
    );
    const html = renderToString(serverTree);
    expect(html).toContain('id="boundary-primary"><span');
    expect(html).toContain('id="boundary-deferred"><span');

    const dom = new JSDOM("<!doctype html><body></body>");
    const container = dom.window.document.body;
    container.innerHTML = html;
    const serverDeferredDiv = container.querySelector("#boundary-deferred");
    const restoreGlobals = installDomGlobals(dom);

    let resolveChunk:
      | ((mod: { default: typeof BoundaryDeferred }) => void)
      | undefined;
    const LazyDeferred = React.lazy(
      () =>
        new Promise<{ default: typeof BoundaryDeferred }>((resolve) => {
          resolveChunk = resolve;
        }),
    );

    const clientTree = (
      <LoggerContext.Provider value={logger}>
        <BoundaryPrimary />
        <Suspense fallback={null}>
          <LazyDeferred />
        </Suspense>
      </LoggerContext.Provider>
    );

    const errors: string[] = [];
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(container, clientTree, {
          onRecoverableError: (error) => errors.push(String(error)),
        });
      });

      // Let the primary boundary's lazy icon load populate loadedIconCache.
      for (let attempt = 0; attempt < 20; attempt += 1) {
        if (container.querySelector("#boundary-primary svg")) {
          break;
        }
        await act(async () => {
          await new Promise((resolve) => {
            setTimeout(resolve, 25);
          });
        });
      }
      expect(container.querySelector("#boundary-primary svg")).not.toBeNull();
      expect(errors).toEqual([]);

      // Now the deferred sibling/nested chunk arrives and hydrates.
      await act(async () => {
        resolveChunk?.({ default: BoundaryDeferred });
        await new Promise((resolve) => {
          setTimeout(resolve, 25);
        });
      });

      expect(errors).toEqual([]);
      expect(container.querySelector("#boundary-deferred")).toBe(
        serverDeferredDiv,
      );
      expect(container.querySelector("#boundary-deferred svg")).not.toBeNull();
    } finally {
      await act(async () => {
        root?.unmount();
      });
      restoreGlobals();
    }
  });

  it("renders a cached icon immediately on client-only remounts without flashing the placeholder", async () => {
    const dom = new JSDOM("<!doctype html><body><div id='root'></div></body>");
    const container = dom.window.document.querySelector("#root");
    expect(container).not.toBeNull();
    const restoreGlobals = installDomGlobals(dom);

    let root: ReturnType<typeof createRoot> | undefined;
    try {
      await act(async () => {
        if (!container) {
          return;
        }
        root = createRoot(container);
        root.render(
          <LoggerContext.Provider value={logger}>
            <Icon icon="lock" className="size-4" />
          </LoggerContext.Provider>,
        );
      });
      // Because the previous test warmed "lock" in loadedIconCache, a fresh
      // client mount renders the SVG right away with no placeholder span.
      expect(container?.querySelector("svg")).not.toBeNull();
      expect(container?.querySelector("span")).toBeNull();
    } finally {
      await act(async () => {
        root?.unmount();
      });
      restoreGlobals();
    }
  });
});
