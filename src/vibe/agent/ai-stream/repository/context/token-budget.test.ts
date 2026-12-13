import type { ModelMessage } from "ai";
import { describe, expect, it, spyOn } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";

import { estimateModelMessageTokens } from "../core/token-estimator";
import {
  estimateLatestUserMessageTokens,
  estimatePromptOverheadTokens,
  promptFitsContextWindow,
  RESERVED_OUTPUT_TOKENS,
  truncateToContextWindow,
} from "./token-budget";

function text(role: "user" | "assistant", chars: number): ModelMessage {
  return { role, content: "x".repeat(chars) };
}

describe("truncateToContextWindow", () => {
  it("measures the current user input separately from history for the pre-compaction gate", () => {
    const user: ModelMessage = {
      role: "user",
      content: [
        { type: "text", text: "Read this file." },
        { type: "text", text: "x".repeat(3_594_000) },
      ],
    };
    expect(estimateLatestUserMessageTokens([
      text("user", 50_000),
      user,
      { role: "system", content: "Remember the user's preference." },
    ])).toBe(898_504);
    expect(estimateLatestUserMessageTokens([text("assistant", 50_000)])).toBe(0);
  });

  it("counts a fitting truncation as an info outcome, not a warning", () => {
    const logger = createEndpointLogger(false, defaultLocale);
    const warn = spyOn(logger, "warn");
    const info = spyOn(logger, "info");
    const messages = [
      text("user", 35_000),
      text("assistant", 35_000),
      text("user", 3_500),
    ];
    const result = truncateToContextWindow(
      messages,
      12_000,
      logger,
      "",
      undefined,
      "test-model",
    );
    expect(result).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]?.[0]).toBe(
      OperationalOutcome.CONTEXT_OLDER_MESSAGES_DROPPED,
    );
    expect(info.mock.calls[0]?.[1]).toMatchObject({
      droppedCount: 2,
      stillOverLimit: false,
    });
  });

  it("names the over-budget outcome when the protected message alone is too big", () => {
    const logger = createEndpointLogger(false, defaultLocale);
    const warn = spyOn(logger, "warn");
    const userMessage: ModelMessage = {
      role: "user",
      content: [
        { type: "text", text: "Summarize this." },
        { type: "text", text: "x".repeat(350_000) },
      ],
    };
    const result = truncateToContextWindow(
      [userMessage],
      32_768,
      logger,
      "",
      undefined,
      "test-model",
    );
    expect(result).toEqual([userMessage]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe(
      "[Truncation] Protected messages still exceed the context window",
    );
    expect(warn.mock.calls[0]?.[1]).toMatchObject({
      droppedCount: 0,
      stillOverLimit: true,
      refusalDetail: {
        latestUserIsLargest: true,
        latestUserTextChars: 350_015,
        latestUserTextPartCount: 2,
      },
    });
  });
});

describe("promptFitsContextWindow", () => {
  const spanish =
    "El zorro marrón salta sobre el perro perezoso mientras el granjero mira. ¿Qué pasará mañana? ";
  const english =
    "The quick brown fox jumps over the lazy dog while the farmer watches. ";

  it("refuses the prod 12-08 UncensoredLM prompt the provider rejected by one token", () => {
    // Parasail: 61,441 prompt tokens + 4,096 requested output = 65,537 on a
    // 65,536 window (151,688 chars of Spanish, 9,466-char system message,
    // 16,393-char system prompt, one tool).
    const user = spanish
      .repeat(Math.ceil(151_688 / spanish.length))
      .slice(0, 151_688);
    const promptTokens =
      estimateModelMessageTokens([
        { role: "system", content: english.repeat(140).slice(0, 9_466) },
        { role: "user", content: [{ type: "text", text: user }] },
      ]) +
      estimatePromptOverheadTokens(
        english.repeat(240).slice(0, 16_393),
        undefined,
      );
    expect(promptTokens).toBeGreaterThanOrEqual(61_441);
    expect(promptTokens).toBeLessThan(65_536);
    expect(promptFitsContextWindow(promptTokens, 65_536)).toBe(false);
  });

  it("counts the reserved output against the window", () => {
    expect(RESERVED_OUTPUT_TOKENS).toBe(4096);
    expect(promptFitsContextWindow(65_536 - 4096, 65_536)).toBe(true);
    expect(promptFitsContextWindow(65_536 - 4095, 65_536)).toBe(false);
  });

  it("lets an English prompt well inside the window through", () => {
    const promptTokens =
      estimateModelMessageTokens([
        { role: "user", content: english.repeat(2_000) },
      ]) + estimatePromptOverheadTokens(english.repeat(200), undefined);
    expect(promptFitsContextWindow(promptTokens, 65_536)).toBe(true);
  });
});
