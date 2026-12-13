import { createRequire } from "node:module";
import { setImmediate as yieldToEventLoop } from "node:timers/promises";

import { startStartupPhase } from "./startup-phases";

/**
 * Prime mailparser before the node serves traffic. Its cold load evaluates
 * encoding-japanese's tables and builds iconv-lite's GBK codec synchronously
 * (libmime charset.js), which stalled the first mail-bill-scan after every
 * deploy by 160-700 ms (prod [EventLoop] CusD5zUc/5UNrcYvC/GLYNoEjW).
 * Resolve each slice from the package that depends on it.
 *
 * The mailbox uses the ESM build. Warm the CommonJS charset dependencies
 * used by mailsplit, then the ESM parser. Loading the CommonJS parser as well
 * evaluates a second copy of the parser and compiles its linkifier a second time.
 */
export async function warmMailParser(
  beginPhase: (label: string) => () => void = startStartupPhase,
): Promise<void> {
  const requireApp = createRequire(import.meta.url);
  const requireParser = createRequire(requireApp.resolve("mailparser"));
  const requireMime = createRequire(requireParser.resolve("libmime"));
  for (const [step, load] of [
    ["encoding-japanese", requireMime],
    ["iconv-lite", requireMime],
    ["libmime", requireParser],
    ["@zone-eu/mailsplit", requireParser],
  ] as const) {
    const endPhase = beginPhase(`mail-parser-import:${step}`);
    try {
      load(step);
    } finally {
      endPhase();
    }
    await yieldToEventLoop();
  }
  const endEsm = beginPhase("mail-parser-import:mailparser-esm");
  try {
    await import("mailparser");
  } finally {
    endEsm();
  }
}
