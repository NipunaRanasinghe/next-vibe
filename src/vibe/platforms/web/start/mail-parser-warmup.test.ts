import { expect, it } from "bun:test";
import { createRequire } from "node:module";

import { warmMailParser } from "./mail-parser-warmup";

it("warms the ESM mail parser and its charset tables in profiled slices", async () => {
  const phases: string[] = [];
  await warmMailParser((phase) => {
    phases.push(phase);
    return (): void => {
      phases.push(`end:${phase}`);
    };
  });
  expect(phases).toEqual(
    [
      "encoding-japanese",
      "iconv-lite",
      "libmime",
      "@zone-eu/mailsplit",
      "mailparser-esm",
    ].flatMap((step) => [
      `mail-parser-import:${step}`,
      `end:mail-parser-import:${step}`,
    ]),
  );
  const requireApp = createRequire(import.meta.url);
  expect(requireApp.cache[requireApp.resolve("mailparser")]).toBeUndefined();
  const { simpleParser } = await import("mailparser");
  const mail = await simpleParser("Subject: Warming check\r\n\r\nMessage body");
  expect(mail.subject).toBe("Warming check");
  expect(mail.text?.trim()).toBe("Message body");
});
