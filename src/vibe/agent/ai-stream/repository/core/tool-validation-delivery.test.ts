import { expect, it } from "bun:test";
import {
  ErrorResponseTypes,
  fail,
} from "next-vibe/core/route/response.schema";

import { TOOL_FORMAT_REMINDER } from "../../providers/shared/tool-calling-prompt-engineering";
import { scopedTranslation } from "../../stream/i18n";
import {
  toolValidationReceipt,
  wireToolValidationReceipts,
} from "./tool-validation-delivery";

const { t } = scopedTranslation.scopedT("en-US");
const refusal = fail({
  message: t("errors.toolExecutionErrorDetail", {
    error: "The model chroma does not accept reference images.",
  }),
  errorType: ErrorResponseTypes.BAD_REQUEST,
});
const sdkError =
  "Invalid input for tool generate_image: JSON parsing failed: Text: {\"prompt\": \"A lighthouse.\nError message: Unterminated string";

it("reads native tool results and the user text of prompt-engineered tools", () => {
  expect(
    wireToolValidationReceipts({
      model: "uncensored-lm",
      messages: [
        { role: "user", content: "Draw a lighthouse from my photo." },
        { role: "tool", tool_call_id: "call-native", content: JSON.stringify(refusal) },
        // tool-calling-prompt-engineering.ts sends results as user text.
        {
          role: "user",
          content: `[Tool Result for call-markup]\n${JSON.stringify(refusal)}`,
        },
        {
          role: "user",
          content: [
            { type: "text", text: "[Tool Result for call-unfinished]\n" },
            { type: "text", text: sdkError },
          ],
        },
      ],
    }),
  ).toEqual([
    toolValidationReceipt("call-native", "result", refusal.message),
    toolValidationReceipt("call-markup", "result", refusal.message),
    toolValidationReceipt("call-unfinished", "sdk", sdkError),
  ]);
});

it("reads a prompt-engineered result that carries the trailing format reminder", () => {
  // appendToolFormatReminder adds the reminder to the request's last message,
  // which is the tool result on the step right after a tool call.
  expect(
    wireToolValidationReceipts({
      model: "uncensored-lm",
      messages: [
        { role: "user", content: "Draw a lighthouse." },
        {
          role: "user",
          content: `[Tool Result for call-string]\n${JSON.stringify(refusal)}\n\n${TOOL_FORMAT_REMINDER}`,
        },
        {
          role: "user",
          content: [
            { type: "text", text: "[Tool Result for call-parts]\n" },
            { type: "text", text: sdkError },
            { type: "text", text: `\n\n${TOOL_FORMAT_REMINDER}` },
          ],
        },
      ],
    }),
  ).toEqual([
    toolValidationReceipt("call-string", "result", refusal.message),
    toolValidationReceipt("call-parts", "sdk", sdkError),
  ]);
});

it("records a paid tool call's credit refusal", () => {
  // Prod NfGuLa (2026-12-08): the turn's image call was refused for credits.
  const message = t("errors.toolExecutionError");
  expect(
    wireToolValidationReceipts({
      model: "glm-5.3-uncensored",
      messages: [
        {
          role: "tool",
          tool_call_id: "call-paid",
          content: JSON.stringify(
            fail({ message, errorType: ErrorResponseTypes.PAYMENT_REQUIRED }),
          ),
        },
      ],
    }),
  ).toEqual([toolValidationReceipt("call-paid", "result", message)]);
});

it("reads OpenAI-wrapped error-text validation receipts on native and prompt-engineered routes", () => {
  // @ai-sdk/openai serializes error-text tool outputs as {"error": "..."}.
  const wrapped = JSON.stringify({ error: sdkError });
  expect(
    wireToolValidationReceipts({
      model: "venice-uncensored-1-2",
      messages: [
        { role: "tool", tool_call_id: "call-openai", content: wrapped },
        {
          role: "user",
          content: `[Tool Result for call-venice]\n${wrapped}\n\n${TOOL_FORMAT_REMINDER}`,
        },
      ],
    }),
  ).toEqual([
    toolValidationReceipt("call-openai", "sdk", sdkError),
    toolValidationReceipt("call-venice", "sdk", sdkError),
  ]);
});

it("ignores results that are not argument or credit refusals", () => {
  expect(
    wireToolValidationReceipts({
      model: "glm-5.3-uncensored",
      messages: [
        {
          role: "tool",
          tool_call_id: "call-failed",
          content: JSON.stringify(
            fail({
              message: t("errors.toolExecutionError"),
              errorType: ErrorResponseTypes.INTERNAL_ERROR,
            }),
          ),
        },
        { role: "user", content: "[Tool Result for call-text]\nDone." },
        { role: "assistant", content: `[Tool Result for call-echo]\n${sdkError}` },
      ],
    }),
  ).toEqual([]);
});
