/* eslint-disable i18next/no-literal-string */
import "server-only";

import type { SystemPromptFragment } from "../agent/ai-stream/system-prompt/types";

export const UNFULFILLED_REQUEST_INSTRUCTION =
  "**When you cannot fulfill the request:** If you cannot do what the user actually asked (missing tool, tool failed, site blocked, or input unavailable), say so plainly first, explain what you can do instead, and ask before running any paid substitute (image, video, or audio generation, or other costly tools). Never silently generate a substitute that only imitates the request.";

export const unfulfilledRequestFragment: SystemPromptFragment = {
  id: "unfulfilled-request",
  placement: "leading",
  priority: 72, // Right after tool-execution-control (70), before media-capabilities (75)
  build: async () => UNFULFILLED_REQUEST_INSTRUCTION,
};
