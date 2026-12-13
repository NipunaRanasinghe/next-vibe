/* eslint-disable i18next/no-literal-string */
import "server-only";

import { coreEnv } from "next-vibe/core/env";
import { canonicalPageUrl } from "next-vibe/core/i18n/core/metadata";
import { VibeMode } from "next-vibe/env/env-util";

import type {
  SystemPromptFragment,
  SystemPromptServerParams,
} from "../ai-stream/system-prompt/types";

const SELF_HOST_PAGE_PATH = "story/self-host";

/**
 * Returns true only when web tools execute on the hosted cloud servers:
 * - instance runs in VibeMode.CLOUD (not VibeMode.AGENT self-hosted or VibeMode.DEV)
 * - tools are enabled for this turn
 * - the turn is not a model-pipe relay executing tools on the user's connected
 *   local instance (suppressSelfIdentity)
 */
export function isHostedWebToolExecution(
  params: Pick<
    SystemPromptServerParams,
    "toolsDisabled" | "suppressSelfIdentity"
  >,
  vibeMode: VibeMode = coreEnv.NEXT_PUBLIC_VIBE_MODE,
): boolean {
  if (params.toolsDisabled || params.suppressSelfIdentity) {
    return false;
  }
  return vibeMode === VibeMode.CLOUD;
}

export function buildHostedWebToolsHint(
  params: Pick<
    SystemPromptServerParams,
    "locale" | "toolsDisabled" | "suppressSelfIdentity"
  >,
  vibeMode: VibeMode = coreEnv.NEXT_PUBLIC_VIBE_MODE,
): string | null {
  if (!isHostedWebToolExecution(params, vibeMode)) {
    return null;
  }
  const selfHostUrl = canonicalPageUrl(params.locale, SELF_HOST_PAGE_PATH);
  return `Hosted web tools (fetch, scrape, browser) run from our servers. Do not use them to access, test, scan or extract data from systems the user does not own or is not authorized to test. For security testing or work against third-party systems, tell the user to use the local version of unbottled (self-hosted, runs tools from their own machine) and link ${selfHostUrl}. When a task is blocked by a logged-in site or a download hosted web tools cannot do, you may suggest the local version (it has its own browser the user can sign into) and link ${selfHostUrl}.`;
}

// ─── Fragment ──────────────────────────────────────────────────────────────────

export const hostedWebToolsFragment: SystemPromptFragment = {
  id: "hosted-web-tools",
  placement: "leading",
  priority: 125, // Immediately after web (120)
  build: async (params) => buildHostedWebToolsHint(params),
};
