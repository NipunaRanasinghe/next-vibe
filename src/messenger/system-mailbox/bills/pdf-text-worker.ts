import "server-only";

import { join } from "node:path";
import { Worker } from "node:worker_threads";

import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";
import { RunningTaskRegistry } from "next-vibe/tasks/watchdog/registry";
import { z } from "zod";

import { getSrcDir } from "@/env/paths";

const pdfTextSchema = z.object({
  text: z.string(),
  incomplete: z.boolean(),
});
const replySchema = z.object({
  result: z.union([
    pdfTextSchema.nullable(),
    z.literal("initialization-failed"),
  ]),
  diagnostics: z
    .array(
      z.object({
        phase: z.enum(["initialization", "parse"]),
        level: z.enum(["debug", "info", "warn", "error"]),
        count: z.number().int().min(1).max(1000),
      }),
    )
    .max(8),
});

type WorkerFailure =
  | "start"
  | "exit"
  | "message"
  | "initialization"
  | "invalid-reply";

interface BillPdfWorkerState {
  worker?: Worker;
  queue: Promise<void>;
}

declare global {
  var __vibeBillPdfWorker: BillPdfWorkerState | undefined;
}

const state: BillPdfWorkerState = (globalThis.__vibeBillPdfWorker ??= {
  queue: Promise.resolve(),
});

function startWorker(): Worker {
  // The production image copies src/ alongside the Next server output.
  // Start the standalone ESM file from there so PDF.js resolves its own assets.
  const worker = new Worker(
    join(getSrcDir(), "messenger/system-mailbox/bills/pdf-text.worker.mjs"),
    { env: {}, execArgv: [] },
  );
  const clear = (): void => {
    if (state.worker === worker) {
      state.worker = undefined;
    }
  };
  worker.on("error", clear);
  worker.once("exit", clear);
  return worker;
}

function workerFailure(failure: WorkerFailure): Error {
  const logger = createEndpointLogger(false, defaultLocale);
  logger.error("Bill PDF parser worker failed", { failure });
  return new Error(`Bill PDF parser worker failed (${failure})`);
}

async function parse(
  content: Buffer,
  maxTextLength: number,
): Promise<z.infer<typeof pdfTextSchema> | null> {
  let worker: Worker;
  try {
    worker = state.worker ??= startWorker();
  } catch {
    return Promise.reject(workerFailure("start"));
  }
  worker.ref();
  const endPhase = RunningTaskRegistry.beginPhase("mail-bill:pdf-worker");
  try {
    return await new Promise((resolve, reject) => {
      const detach = (): void => {
        worker.off("message", onMessage);
        worker.off("error", onError);
        worker.off("exit", onExit);
      };
      const onError = (): void => {
        detach();
        reject(workerFailure("message"));
      };
      const onExit = (): void => {
        detach();
        reject(workerFailure("exit"));
      };
      const onMessage = (reply: z.infer<typeof replySchema>): void => {
        detach();
        const parsed = replySchema.safeParse(reply);
        if (!parsed.success) {
          reject(workerFailure("invalid-reply"));
          return;
        }
        if (parsed.data.diagnostics.length) {
          const logger = createEndpointLogger(true, defaultLocale);
          for (const { phase, level, count } of parsed.data.diagnostics) {
            logger[level]("Bill PDF parser diagnostic", {
              phase,
              payload: { count },
            });
          }
        }
        if (parsed.data.result === "initialization-failed") {
          reject(workerFailure("initialization"));
        } else {
          resolve(parsed.data.result);
        }
      };
      worker.once("message", onMessage);
      worker.once("error", onError);
      worker.once("exit", onExit);
      try {
        // Keep the original Buffer available for encrypted bill evidence.
        const bytes = new Uint8Array(content);
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- This is a node:worker_threads Worker.
        worker.postMessage({ bytes, maxTextLength }, [bytes.buffer]);
      } catch {
        onError();
      }
    });
  } catch (error) {
    if (state.worker === worker) {
      state.worker = undefined;
    }
    await worker.terminate().catch(() => undefined);
    return Promise.reject(error);
  } finally {
    endPhase();
    worker.unref();
  }
}

/** Serialize manual uploads and scans on one warm parser per process. */
export function parseBillPdf(
  content: Buffer,
  maxTextLength: number,
): Promise<z.infer<typeof pdfTextSchema> | null> {
  const result = state.queue.then(() => parse(content, maxTextLength));
  state.queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
