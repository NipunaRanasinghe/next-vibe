/// <reference path="../unified-ui/hooks/jsdom.d.ts" />

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { JSDOM } from "jsdom";
import type { JSX } from "react";

import {
  RENDER_LOOP_MONITOR_SCRIPT,
  RENDER_LOOP_SPIKE_COMMITS,
  reactHeadRemovalMetadata,
  readRenderLoopDiagnostics,
  renderLoopMetadata,
} from "./render-loop-monitor";

const dom = new JSDOM("<!doctype html><html><body></body></html>");

function runMonitorScript(target: typeof globalThis): void {
  // The inline head script, exactly as shipped, with `window` bound.
  new Function("window", RENDER_LOOP_MONITOR_SCRIPT)(target);
}

beforeAll(() => {
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  // Installed before React DOM loads, like the inline head script.
  runMonitorScript(globalThis);
});

afterAll(() => {
  dom.window.close();
});

describe("render-loop monitor", () => {
  it("names the component that re-renders itself during a commit spike", async () => {
    const { act, useState } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { flushSync } = await import("react-dom");

    let bump: (n: number) => void = () => undefined;
    function Ticker(): JSX.Element {
      const [count, setCount] = useState(0);
      bump = setCount;
      return <span>{count}</span>;
    }
    function StaticSibling(): JSX.Element {
      return <span>static</span>;
    }
    function App(): JSX.Element {
      return (
        <div>
          <Ticker />
          <StaticSibling />
        </div>
      );
    }

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<App />);
    });

    const idle = readRenderLoopDiagnostics();
    expect(idle?.renderLoopHook).toBe("own");
    expect(idle?.renderLoopSampledCommits).toBe(0);

    await act(async () => {
      for (let i = 1; i <= RENDER_LOOP_SPIKE_COMMITS + 10; i++) {
        flushSync(() => bump(i));
      }
    });

    const spike = readRenderLoopDiagnostics();
    expect(spike?.renderLoopPeakCommitsPerSecond).toBeGreaterThanOrEqual(
      RENDER_LOOP_SPIKE_COMMITS,
    );
    expect(spike?.renderLoopSampledCommits).toBeGreaterThan(0);
    expect(spike?.renderLoopUpdaters).toContain("Ticker x");
    // Untouched siblings and the never-re-rendered parent are not blamed.
    expect(spike?.renderLoopRendered).not.toContain("StaticSibling");
    expect(spike?.renderLoopRendered).not.toContain("App");

    await act(async () => {
      root.unmount();
    });
  });

  it("attaches the reading only to update-depth errors", () => {
    expect(renderLoopMetadata("Cannot read properties of undefined")).toEqual(
      {},
    );
    const meta = renderLoopMetadata(
      "Minified React error #185; visit https://react.dev/errors/185",
    );
    expect(meta).toHaveProperty("renderLoopUpdaters");
    expect(meta).toHaveProperty("renderLoopHook", "own");
    expect(
      renderLoopMetadata("Maximum update depth exceeded. This can happen"),
    ).toHaveProperty("renderLoopCommitsLastSecond");
  });

  it("wraps an existing DevTools hook instead of replacing it", () => {
    const calls: number[] = [];
    const meta = document.createElement("meta");
    meta.setAttribute("name", "description");
    meta.setAttribute("content", "exclude contents");
    const fiber = { tag: 26, memoizedState: null, stateNode: meta };
    const existingHook = {
      onCommitFiberRoot: (id: number): void => {
        calls.push(id);
      },
      onCommitFiberUnmount: (id: number, removed: typeof fiber): void => {
        if (removed === fiber) {
          calls.push(id);
        }
      },
    };
    const target: {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: typeof existingHook;
      __vibeRenderLoop: typeof globalThis.__vibeRenderLoop;
    } = {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: existingHook,
      __vibeRenderLoop: undefined,
    };
    new Function("window", RENDER_LOOP_MONITOR_SCRIPT)(target);

    expect(target.__REACT_DEVTOOLS_GLOBAL_HOOK__).toBe(existingHook);
    existingHook.onCommitFiberRoot(7);
    expect(calls).toEqual([7]);
    expect(target.__vibeRenderLoop?.read().hook).toBe("wrapped");

    document.head.append(meta);
    existingHook.onCommitFiberUnmount(8, fiber);
    expect(target.__vibeRenderLoop?.readDetachedHead?.()).toBeNull();
    meta.remove();
    existingHook.onCommitFiberUnmount(9, fiber);
    expect(calls).toEqual([7, 8, 9]);
    expect(target.__vibeRenderLoop?.readDetachedHead?.()).toEqual({
      tag: "meta",
      metadataKey: "description",
      at: expect.any(Number),
    });

    const installedMonitor = globalThis.__vibeRenderLoop;
    globalThis.__vibeRenderLoop = target.__vibeRenderLoop;
    try {
      expect(reactHeadRemovalMetadata("unrelated error")).toEqual({});
      expect(
        reactHeadRemovalMetadata(
          "Cannot read properties of null (reading 'removeChild')",
        ),
      ).toEqual({
        reactDetachedHeadElement: {
          tag: "meta",
          metadataKey: "description",
          ageMs: expect.any(Number),
        },
      });
    } finally {
      globalThis.__vibeRenderLoop = installedMonitor;
    }
  });
});
