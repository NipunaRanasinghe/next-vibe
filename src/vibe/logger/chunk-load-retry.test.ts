import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import {
  type ChunkRetryEnvironment,
  chunkAttemptEvidence,
  chunkRetryFor,
  installChunkLoadRetry,
  resetChunkLoadRetryForTests,
  retryableChunkPath,
  type WebpackChunkRuntime,
  withChunkLoadRetry,
} from "./chunk-load-retry";

const CHUNK_URL =
  "https://unbottled.ai/_next/static/chunks/111787.29ce893a04249802.js";
const CHUNK_PATH = "/_next/static/chunks/111787.29ce893a04249802.js";

function chunkError(kind: string, url = CHUNK_URL): Error {
  const error = new Error(`Loading chunk 111787 failed.\n(${kind}: ${url})`);
  error.name = "ChunkLoadError";
  return error;
}

function readyEnvironment(): ChunkRetryEnvironment {
  return { isReady: () => true, watchReadiness: () => () => undefined };
}

/** A tab that starts hidden; `show()` fires the readiness change. */
function hiddenEnvironment(): ChunkRetryEnvironment & { show: () => void } {
  let ready = false;
  const listeners = new Set<() => void>();
  return {
    isReady: () => ready,
    watchReadiness: (onChange) => {
      listeners.add(onChange);
      return (): void => {
        listeners.delete(onChange);
      };
    },
    show: (): void => {
      ready = true;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

/** ensureChunk that fails with the given errors in order, then loads. */
function flakyEnsureChunk(failures: Error[]): {
  ensureChunk: (chunkId: string | number) => Promise<void>;
  calls: () => number;
} {
  let calls = 0;
  return {
    ensureChunk: async (): Promise<void> => {
      const failure = failures[calls];
      calls += 1;
      if (failure) {
        throw failure;
      }
    },
    calls: () => calls,
  };
}

describe("chunk load retry", () => {
  beforeEach(() => {
    resetChunkLoadRetryForTests();
    // describeUrl names same-origin bundle chunks by path.
    Object.defineProperty(globalThis, "window", {
      value: {
        location: {
          href: "https://unbottled.ai/en-GLOBAL/threads/incognito/new",
          origin: "https://unbottled.ai",
        },
      },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });

  it("downloads a chunk lost without an HTTP answer once more and resolves the importer", async () => {
    const flaky = flakyEnsureChunk([chunkError("error")]);
    const ensure = withChunkLoadRetry(flaky.ensureChunk, readyEnvironment());

    await expect(ensure(111787)).resolves.toBeUndefined();
    expect(flaky.calls()).toBe(2);
    const record = chunkRetryFor(CHUNK_PATH);
    expect(record?.retryStartedAt).not.toBeNull();
    expect(await record?.settlement).toBe(true);
  });

  it("rejects with the second failure and records it when the retry also fails", async () => {
    const second = chunkError("error");
    const flaky = flakyEnsureChunk([chunkError("error"), second]);
    const ensure = withChunkLoadRetry(flaky.ensureChunk, readyEnvironment());

    await expect(ensure(111787)).rejects.toBe(second);
    expect(flaky.calls()).toBe(2);
    expect(await chunkRetryFor(CHUNK_PATH)?.settlement).toBe(false);
  });

  it("waits for a visible, online tab before the second download", async () => {
    const environment = hiddenEnvironment();
    const flaky = flakyEnsureChunk([chunkError("error")]);
    const ensure = withChunkLoadRetry(flaky.ensureChunk, environment);

    const pending = ensure(111787);
    await Promise.resolve();
    await Promise.resolve();
    expect(flaky.calls()).toBe(1);
    expect(chunkRetryFor(CHUNK_PATH)?.retryStartedAt).toBeNull();

    environment.show();
    await expect(pending).resolves.toBeUndefined();
    expect(flaky.calls()).toBe(2);
  });

  it("shares the pending retry and terminal receipt with concurrent importers", async () => {
    const environment = hiddenEnvironment();
    const first = chunkError("error");
    const second = chunkError("error");
    const flaky = flakyEnsureChunk([first, second]);
    const ensure = withChunkLoadRetry(flaky.ensureChunk, environment);

    const pending = ensure(111787);
    await Promise.resolve();
    expect(ensure("111787")).toBe(pending);
    expect(flaky.calls()).toBe(1);
    const receipt = chunkRetryFor(CHUNK_PATH);

    environment.show();
    await expect(pending).rejects.toBe(second);
    expect(flaky.calls()).toBe(2);
    expect(chunkRetryFor(CHUNK_PATH)).toBe(receipt);
    expect(await receipt?.settlement).toBe(false);
    expect(chunkAttemptEvidence(second)).toEqual({
      webpackFirstLoadStartedAtMs: expect.any(Number),
      webpackFirstLoadFailedAtMs: expect.any(Number),
      webpackRetryStartedAtMs: expect.any(Number),
    });
    expect(chunkAttemptEvidence(second)?.webpackRetryStartedAtMs).toBe(
      receipt?.retryStartedAt,
    );

    await expect(ensure(111787)).resolves.toBeUndefined();
    await expect(ensure(111787)).resolves.toBeUndefined();
    expect(flaky.calls()).toBe(4);
  });

  it("leaves loader timeouts, missing chunks and other errors to chunk reload", async () => {
    for (const failure of [
      chunkError("timeout"),
      chunkError("missing"),
      new TypeError("Cannot read properties of undefined"),
    ]) {
      const flaky = flakyEnsureChunk([failure]);
      const ensure = withChunkLoadRetry(flaky.ensureChunk, readyEnvironment());
      await expect(ensure(111787)).rejects.toBe(failure);
      expect(flaky.calls()).toBe(1);
    }
    expect(chunkRetryFor(CHUNK_PATH)).toBeNull();
  });

  it("preserves the rejected timeout's original loader interval without a resource entry", async () => {
    const timeout = chunkError("timeout");
    const flaky = flakyEnsureChunk([timeout]);
    const ensure = withChunkLoadRetry(flaky.ensureChunk, readyEnvironment());

    await expect(ensure(111787)).rejects.toBe(timeout);
    expect(chunkAttemptEvidence(timeout)).toEqual({
      webpackFirstLoadStartedAtMs: expect.any(Number),
      webpackFirstLoadFailedAtMs: expect.any(Number),
      webpackRetryStartedAtMs: null,
    });
    expect(chunkAttemptEvidence(chunkError("timeout"))).toBeUndefined();
  });

  it("names the chunk path only for a no-response ChunkLoadError", () => {
    expect(retryableChunkPath(chunkError("error"))).toBe(CHUNK_PATH);
    expect(retryableChunkPath(chunkError("timeout"))).toBeNull();
    const plain = new Error("Loading chunk 111787 failed.");
    expect(retryableChunkPath(plain)).toBeNull();
  });

  it("wraps a webpack runtime once even if instrumentation runs again", async () => {
    const flaky = flakyEnsureChunk([chunkError("error"), chunkError("error")]);
    const runtime: WebpackChunkRuntime = { e: flaky.ensureChunk };
    installChunkLoadRetry(runtime, readyEnvironment());
    installChunkLoadRetry(runtime, readyEnvironment());

    // Double wrapping would retry the retry (3 calls); one wrapper makes 2.
    await expect(runtime.e(111787)).rejects.toThrow("Loading chunk 111787");
    expect(flaky.calls()).toBe(2);
  });
});
