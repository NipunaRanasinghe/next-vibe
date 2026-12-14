/* eslint-disable i18next/no-literal-string */
import "server-only";

import { coreClientEnv as envClient } from "next-vibe/core/env-client";
import { VibeMode } from "next-vibe/env/env-util";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";

import { promptToolFilter } from "../ai-stream/system-prompt/tool-availability";
import type { SystemPromptFragment } from "../ai-stream/system-prompt/types";
import { DESCRIBE_IMAGE_ALIAS } from "../describe-image/constants";
import { FETCH_URL_SHORT_ALIAS } from "../fetch-url-content/constants";
import { WEB_SEARCH_ALIAS } from "./constants";

// ─── Fragment ──────────────────────────────────────────────────────────────────

export const webFragment: SystemPromptFragment = {
  id: "web",
  placement: "leading",
  priority: 120, // After core identity (10-90), before user-specific (250+)
  build: async (params) => {
    if (params.toolsDisabled) {
      return null;
    }
    const isAdmin =
      !params.user.isPublic &&
      params.user.roles.includes(UserPermissionRole.ADMIN);
    const vibeMode = envClient.NEXT_PUBLIC_VIBE_MODE;

    let hasBrowser = false;
    if (isAdmin) {
      try {
        const { browserEnv } = await import("next-vibe/agent/browser/env");
        hasBrowser =
          vibeMode !== VibeMode.CLOUD ||
          browserEnv.CHROME_EXECUTABLE_PATH !== undefined;
      } catch {
        // Browser module not available
      }
    }

    // Name only tools this skill/favorite/folder may call: a skill without
    // describe_image followed this line and was refused (see tool-availability).
    const mayCall = await promptToolFilter(params);
    const toolLines = [
      mayCall(WEB_SEARCH_ALIAS)
        ? `- \`${WEB_SEARCH_ALIAS}\` takes \`{"query":"search terms"}\`.`
        : null,
      mayCall(FETCH_URL_SHORT_ALIAS)
        ? `- \`${FETCH_URL_SHORT_ALIAS}\` takes a public HTTP or HTTPS URL, such as \`{"url":"https://example.com/article"}\`. The optional \`query\` filters that page after fetching. On a confirmed 401, 403 or 404, use a different public link or source.`
        : null,
      `- For a chat attachment, use the attachment in the conversation.${
        mayCall(DESCRIBE_IMAGE_ALIAS)
          ? ` To inspect an attached image, pass its file reference to \`${DESCRIBE_IMAGE_ALIAS}\`.`
          : ""
      }`,
    ].filter((line): line is string => line !== null);

    const lines: string[] = [];

    lines.push(`## Web

Use these target arguments inside \`input\` when calling \`execute-tool\`:
${toolLines.join("\n")}`);

    if (hasBrowser) {
      lines.push(`

You have full browser automation. \`tool-help query=browser\` lists all tools; \`tool-help query=browser-<toolname>\` gives full schema.`);
    } else if (vibeMode === VibeMode.CLOUD) {
      lines.push(`
For JS-heavy sites or interactive pages, the local version of unbottled includes full browser automation.`);
    }

    return lines.join("");
  },
};
