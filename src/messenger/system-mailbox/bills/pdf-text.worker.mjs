// @ts-check

import { parentPort } from "node:worker_threads";

const emptyCounts = () => ({ debug: 0, info: 0, warn: 0, error: 0 });
const emptyDiagnostics = () => ({
  initialization: emptyCounts(),
  parse: emptyCounts(),
});
let diagnostics = emptyDiagnostics();
/** @type {keyof ReturnType<typeof emptyDiagnostics>} */
let phase = "initialization";

/** @param {keyof ReturnType<typeof emptyCounts>} level */
function countDiagnostic(level) {
  const counts = diagnostics[phase];
  counts[level] = Math.min(counts[level] + 1, 1000);
}

// PDF.js uses console even during native dependency initialization, before
// parser verbosity applies. This dedicated thread forwards counts only.
Object.assign(globalThis.console, {
  debug: () => countDiagnostic("debug"),
  info: () => countDiagnostic("info"),
  log: () => countDiagnostic("info"),
  warn: () => countDiagnostic("warn"),
  error: () => countDiagnostic("error"),
});

/**
 * @param {{bytes: Uint8Array, maxTextLength: number}} input
 * @returns {Promise<{text: string, incomplete: boolean} | null>}
 */
async function readPdf({ bytes, maxTextLength }) {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: bytes });
  phase = "parse";
  try {
    const parsed = await parser.getText({ first: 5 });
    return {
      text: parsed.text.slice(0, maxTextLength),
      incomplete: parsed.total > 5 || parsed.text.length > maxTextLength,
    };
  } catch {
    return null;
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

/** @param {Parameters<typeof readPdf>[0]} input */
async function onMessage(input) {
  phase = "initialization";
  diagnostics = emptyDiagnostics();
  const result = await readPdf(input).catch(() => "initialization-failed");
  const counts = Object.entries(diagnostics).flatMap(
    ([diagnosticPhase, levels]) =>
      Object.entries(levels).flatMap(([level, count]) =>
        count ? [{ phase: diagnosticPhase, level, count }] : [],
      ),
  );
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- This is a node:worker_threads MessagePort.
  parentPort?.postMessage({ result, diagnostics: counts });
}

parentPort?.on("message", (input) => {
  void onMessage(input);
});
