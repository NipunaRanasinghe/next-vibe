import { describe, expect, test } from "bun:test";
import {
  chatModelDefinitions,
  ChatModelId,
} from "next-vibe/agent/ai-stream/models";

import { formatContextWindow } from "./context-window";

describe("formatContextWindow", () => {
  test("formats power-of-two context windows using binary K/M conventions", () => {
    expect(formatContextWindow(8192, "en-US")).toBe("8K");
    expect(formatContextWindow(32768, "en-US")).toBe("32K");
    expect(formatContextWindow(65536, "en-US")).toBe("64K");
    expect(formatContextWindow(131072, "en-US")).toBe("128K");
    expect(formatContextWindow(262144, "en-US")).toBe("256K");
    expect(formatContextWindow(524288, "en-US")).toBe("512K");
    expect(formatContextWindow(1048576, "en-US")).toBe("1M");
    expect(formatContextWindow(2097152, "en-US")).toBe("2M");
  });

  test("formats non-power-of-two binary multiples from the model catalog", () => {
    expect(formatContextWindow(163840, "en-US")).toBe("160K");
    expect(formatContextWindow(196608, "en-US")).toBe("192K");
    expect(formatContextWindow(202752, "en-US")).toBe("198K");
    expect(formatContextWindow(204800, "en-US")).toBe("200K");
    expect(formatContextWindow(1572864, "en-US")).toBe("1.5M");
  });

  test("preserves decimal context windows, including multiples of both 1000 and 1024", () => {
    expect(formatContextWindow(128000, "en-US")).toBe("128K");
    expect(formatContextWindow(200000, "en-US")).toBe("200K");
    expect(formatContextWindow(256000, "en-US")).toBe("256K");
    expect(formatContextWindow(400000, "en-US")).toBe("400K");
    expect(formatContextWindow(500000, "en-US")).toBe("500K");
    expect(formatContextWindow(512000, "en-US")).toBe("512K");
    expect(formatContextWindow(922000, "en-US")).toBe("922K");
    expect(formatContextWindow(1000000, "en-US")).toBe("1M");
    expect(formatContextWindow(1050000, "en-US")).toBe("1.05M");
    expect(formatContextWindow(2000000, "en-US")).toBe("2M");
  });

  test("formats locale-aware decimal separators while keeping K/M units", () => {
    expect(formatContextWindow(1050000, "en-US")).toBe("1.05M");
    expect(formatContextWindow(1050000, "en-GLOBAL")).toBe("1.05M");
    expect(formatContextWindow(1050000, "de-DE")).toBe("1,05M");
    expect(formatContextWindow(1050000, "de-GLOBAL")).toBe("1,05M");
    expect(formatContextWindow(1050000, "fr-FR")).toBe("1,05M");
    expect(formatContextWindow(1050000, "pl-PL")).toBe("1,05M");
    expect(formatContextWindow(1050000, "sk-SK")).toBe("1,05M");
    expect(formatContextWindow(1050000, "hi-IN")).toBe("1.05M");
    expect(formatContextWindow(1500, "en-US")).toBe("1.5K");
    expect(formatContextWindow(1500, "de-DE")).toBe("1,5K");
  });

  test("handles small, irregular, and boundary token counts", () => {
    expect(formatContextWindow(0, "en-US")).toBe("0");
    expect(formatContextWindow(512, "en-US")).toBe("512");
    expect(formatContextWindow(5000, "en-US")).toBe("5K");
    expect(formatContextWindow(32000, "en-US")).toBe("32K");
    expect(formatContextWindow(45875, "en-US")).toBe("46K");
    expect(formatContextWindow(734003, "en-US")).toBe("734K");
    expect(formatContextWindow(995904, "en-US")).toBe("996K");
    expect(formatContextWindow(999600, "en-US")).toBe("1M");
    expect(formatContextWindow(1400000, "en-US")).toBe("1.4M");
    expect(formatContextWindow(1400000, "de-DE")).toBe("1,4M");
  });

  test("formats UncensoredLM v1.2 (65,536 tokens) as 64K, never 66K", () => {
    const contextWindow =
      chatModelDefinitions[ChatModelId.UNCENSORED_LM_V1_2].contextWindow;
    expect(contextWindow).toBe(65536);
    expect(formatContextWindow(contextWindow, "en-US")).toBe("64K");
    expect(formatContextWindow(contextWindow, "de-DE")).toBe("64K");
  });
});
