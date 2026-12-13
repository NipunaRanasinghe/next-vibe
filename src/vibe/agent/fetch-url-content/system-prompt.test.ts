import { afterEach, describe, expect, it, mock } from "bun:test";
import { coreEnv } from "next-vibe/core/env";
import {
  DefaultFolderId,
  rootlessToolExecutionContext,
} from "next-vibe/core/execution-context";
import {
  type CountryLanguage,
  defaultLocale,
} from "next-vibe/core/i18n/core/config";
import { canonicalPageUrl } from "next-vibe/core/i18n/core/metadata";
import { VibeMode } from "next-vibe/env/env-util";
import { createEndpointLogger } from "next-vibe/logger/server";

import {
  buildSystemPrompt,
  type SystemPromptParams,
} from "../ai-stream/system-prompt/builder";
import {
  buildHostedWebToolsHint,
  hostedWebToolsFragment,
  isHostedWebToolExecution,
} from "./system-prompt";

// Prompt rendering uses the model catalog without any remote inference connections.
mock.module("next-vibe/remote-connection/inference-state", () => ({
  getInstanceInferenceState: async (): Promise<{
    hasSystem: boolean;
    forceSystem: boolean;
  }> => ({ hasSystem: false, forceSystem: false }),
  invalidateInstanceInferenceState: (): void => undefined,
}));

const initialVibeMode = coreEnv.NEXT_PUBLIC_VIBE_MODE;

afterEach(() => {
  coreEnv.NEXT_PUBLIC_VIBE_MODE = initialVibeMode;
});

function makeSystemPromptParams(
  overrides: Partial<SystemPromptParams> = {},
): SystemPromptParams {
  const locale = overrides.locale ?? defaultLocale;
  return {
    toolExecutionContext: rootlessToolExecutionContext(),
    skillId: null,
    user: { isPublic: true, leadId: crypto.randomUUID(), roles: [] },
    logger: createEndpointLogger(false, locale),
    locale,
    rootFolderId: DefaultFolderId.INCOGNITO,
    subFolderId: null,
    callMode: false,
    subAgentDepth: 0,
    threadId: crypto.randomUUID(),
    incognitoThreadTitle: "New Chat",
    ...overrides,
  };
}

describe("hosted web tools system prompt hint", () => {
  it("matches the exact hosted prompt text and links the canonical self-host page", () => {
    const expectedUrl = canonicalPageUrl("en-US", "story/self-host");
    expect(expectedUrl).toMatch(/\/en-GLOBAL\/story\/self-host$/);
    expect(expectedUrl).not.toContain("/tools");

    const rendered = buildHostedWebToolsHint(
      { locale: "en-US", toolsDisabled: false, suppressSelfIdentity: false },
      VibeMode.CLOUD,
    );

    expect(rendered).toBe(
      `Hosted web tools (fetch, scrape, browser) run from our servers. Do not use them to access, test, scan or extract data from systems the user does not own or is not authorized to test. For security testing or work against third-party systems, tell the user to use the local version of unbottled (self-hosted, runs tools from their own machine) and link ${expectedUrl}. When a task is blocked by a logged-in site or a download hosted web tools cannot do, you may suggest the local version (it has its own browser the user can sign into) and link ${expectedUrl}.`,
    );
  });

  it("applies only on hosted runs and omits self-hosted, dev, tool-disabled, and local-relay runs", () => {
    expect(
      isHostedWebToolExecution(
        { toolsDisabled: false, suppressSelfIdentity: false },
        VibeMode.CLOUD,
      ),
    ).toBe(true);

    expect(
      buildHostedWebToolsHint(
        { locale: "en-US", toolsDisabled: false, suppressSelfIdentity: false },
        VibeMode.AGENT,
      ),
    ).toBeNull();

    expect(
      buildHostedWebToolsHint(
        { locale: "en-US", toolsDisabled: false, suppressSelfIdentity: false },
        VibeMode.DEV,
      ),
    ).toBeNull();

    expect(
      buildHostedWebToolsHint(
        { locale: "en-US", toolsDisabled: false, suppressSelfIdentity: true },
        VibeMode.CLOUD,
      ),
    ).toBeNull();

    expect(
      buildHostedWebToolsHint(
        { locale: "en-US", toolsDisabled: true, suppressSelfIdentity: false },
        VibeMode.CLOUD,
      ),
    ).toBeNull();
  });

  it("builds locale-aware self-host links across locales without /tools paths", () => {
    const cases: Array<{ locale: CountryLanguage; expectedSuffix: string }> = [
      { locale: "en-US", expectedSuffix: "/en-GLOBAL/story/self-host" },
      { locale: "en-GB", expectedSuffix: "/en-GB/story/self-host" },
      { locale: "de-DE", expectedSuffix: "/de-DE/story/self-host" },
      { locale: "pl-PL", expectedSuffix: "/pl-PL/story/self-host" },
      { locale: "fr-FR", expectedSuffix: "/fr-FR/story/self-host" },
    ];

    for (const { locale, expectedSuffix } of cases) {
      const rendered = buildHostedWebToolsHint(
        { locale, toolsDisabled: false, suppressSelfIdentity: false },
        VibeMode.CLOUD,
      );
      expect(rendered).not.toBeNull();
      expect(rendered).toContain(expectedSuffix);
      expect(rendered).not.toContain("/tools");
    }
  });

  it("includes the hint in buildSystemPrompt on hosted cloud and places it after ## Web", async () => {
    coreEnv.NEXT_PUBLIC_VIBE_MODE = VibeMode.CLOUD;

    const { systemPrompt } = await buildSystemPrompt(
      makeSystemPromptParams({ locale: "de-DE" }),
    );

    const expectedUrl = canonicalPageUrl("de-DE", "story/self-host");
    expect(systemPrompt).toContain(
      "Hosted web tools (fetch, scrape, browser) run from our servers.",
    );
    expect(systemPrompt).toContain(expectedUrl);
    expect(systemPrompt.indexOf("## Web")).toBeGreaterThan(-1);
    expect(
      systemPrompt.indexOf(
        "Hosted web tools (fetch, scrape, browser) run from our servers.",
      ),
    ).toBeGreaterThan(systemPrompt.indexOf("## Web"));
  });

  it("omits the hint in buildSystemPrompt on self-hosted (agent) and local dev modes", async () => {
    for (const mode of [VibeMode.AGENT, VibeMode.DEV]) {
      coreEnv.NEXT_PUBLIC_VIBE_MODE = mode;

      const { systemPrompt } = await buildSystemPrompt(
        makeSystemPromptParams(),
      );

      expect(systemPrompt).not.toContain(
        "Hosted web tools (fetch, scrape, browser) run from our servers.",
      );
      expect(systemPrompt).not.toContain("/story/self-host");
    }
  });

  it("omits the hint in buildSystemPrompt when tools run on the user's connected local instance", async () => {
    coreEnv.NEXT_PUBLIC_VIBE_MODE = VibeMode.CLOUD;

    const { systemPrompt } = await buildSystemPrompt(
      makeSystemPromptParams({ suppressSelfIdentity: true }),
    );

    expect(systemPrompt).not.toContain(
      "Hosted web tools (fetch, scrape, browser) run from our servers.",
    );
  });

  it("registers hostedWebToolsFragment as a leading fragment after web (priority 120)", () => {
    expect(hostedWebToolsFragment.id).toBe("hosted-web-tools");
    expect(hostedWebToolsFragment.placement).toBe("leading");
    expect(hostedWebToolsFragment.priority).toBe(125);
  });
});
