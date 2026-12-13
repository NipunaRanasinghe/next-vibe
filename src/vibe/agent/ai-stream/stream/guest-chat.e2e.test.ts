/**
 * E2E: the money path, as a first-time guest walks it.
 * - lands on a fresh chat with the guest free allowance on screen
 * - first message runs on the default skill + its default variant, the answer
 *   streams in, and the cost comes off the free allowance (DB + sidebar)
 * - switching to the Uncensored variant from the composer's selector changes
 *   the skill variant + model the next message is sent with
 *
 * Paid: every AI call records once to
 * src/generated/ai-fixtures/http-cache/e2e-agent-guest-chat--<test>/
 * and replays on every run after.
 * Requires a server (Atlas dev by default): `vibe dev`.
 */

import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { E2E_HYDRATION_TIMEOUT_MS } from "next-vibe/tooling/testing/e2e/config";
import type { E2EFixtures } from "next-vibe/tooling/testing/e2e/harness";
import { useE2E } from "next-vibe/tooling/testing/e2e/harness";
import type { BrowserContext, Locator, Page } from "playwright";
import { describe, expect } from "vitest";

import { scopedTranslation as creditsScopedTranslation } from "@/credits/i18n";
import { CreditRepository } from "@/credits/repository";
import { LEAD_ID_COOKIE_NAME } from "@/env/constants";
import { FREE_CREDIT_ALLOWANCE } from "@/products/constants";

import { STORAGE_KEYS } from "../../chat/constants";
import { formatSkillId } from "../../chat/slugify";
import { scopedTranslation as consentScopedTranslation } from "../../models/uncensored-consent/i18n";
import { UncensoredConsentRepository } from "../../models/uncensored-consent/repository";
import { COMPANION_SKILLS, type SkillVariant } from "../../skills/config";
import { ModelSelectionType } from "../../skills/enum";
import { scopedTranslation as skillsScopedTranslation } from "../../skills/i18n";
import {
  sendThroughDevRestart,
  until,
  waitVisibleThroughDevReload,
} from "../testing/e2e-chat";
import { createE2EFreeGuest } from "../testing/e2e-credit-user";
import streamEndpoints from "./definition";
import { scopedTranslation } from "./i18n";
import { scopedTranslation as sidebarScopedTranslation } from "./widget/chat-ui/sidebar/spaces/i18n";

const endpoint = streamEndpoints.POST;
/** Where a guest lands: /threads redirects a visitor to a fresh incognito chat. */
const GUEST_CHAT_PATH = "/threads/incognito/new";
/** "pong" never appears in the question, so finding it proves the AI replied. */
const PING_PROMPT =
  "Which table-tennis word answers 'ping'? Reply with that single word only, lowercase.";
/** "blue" never appears in the question either. */
const SKY_PROMPT =
  "What colour is a clear daytime sky? Reply with that single word only, lowercase.";

/** A loaded dev server can take a while to answer the stream POST. */
const SEND_TIMEOUT_MS = 150_000;
/** Two streamed turns on a shared dev server: more than the 120s default. */
const TEST_TIMEOUT_MS = 300_000;

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);
const { t: tSkills } = skillsScopedTranslation.scopedT(defaultLocale);
const { t: tCredits } = creditsScopedTranslation.scopedT(defaultLocale);
const { t: tConsent } = consentScopedTranslation.scopedT(defaultLocale);
const { t: tSidebar } = sidebarScopedTranslation.scopedT(defaultLocale);

/** The skill a guest gets without choosing: the first companion. */
const DEFAULT_SKILL = COMPANION_SKILLS[0];

function findVariant(
  pick: (variant: SkillVariant) => boolean,
): SkillVariant | undefined {
  return DEFAULT_SKILL?.variants.find(pick);
}

const DEFAULT_VARIANT = findVariant((v) => v.isDefault === true);
const UNCENSORED_VARIANT = findVariant((v) => v.id === "uncensored");

/** The model a variant pins (every companion variant is a MANUAL pick). */
function pinnedModel(variant: SkillVariant | undefined): string | undefined {
  const selection = variant?.modelSelection;
  return selection?.selectionType === ModelSelectionType.MANUAL
    ? selection.manualModelId
    : undefined;
}

/** Composer model/character selector button. */
function selectorTrigger(page: Page): Locator {
  return page.locator('button[data-tour][aria-haspopup="dialog"]').first();
}

/** Browse as a brand-new guest that owns only the guest free allowance. */
async function becomeFreeGuest(
  context: BrowserContext,
  baseUrl: string,
  cleanup: E2EFixtures["cleanup"],
  tag: string,
): Promise<string> {
  const guest = await createE2EFreeGuest(tag);
  cleanup(guest.remove);
  await context.addCookies([
    {
      name: LEAD_ID_COOKIE_NAME,
      value: guest.leadId,
      url: baseUrl,
      httpOnly: true,
    },
  ]);
  // A returning-visitor nicety only: the tour overlay would swallow clicks
  await context.addInitScript((key: string) => {
    localStorage.setItem(key, "true");
  }, STORAGE_KEYS.SELECTOR_ONBOARDING_SHOWN);
  return guest.leadId;
}

/** Open the guest chat and return the composer once it accepts input. */
async function openGuestChat(
  page: Page,
  gotoReady: E2EFixtures["gotoReady"],
): Promise<Locator> {
  const composer = page.locator('[data-hydrated] textarea[name="prompt"]');
  await gotoReady(GUEST_CHAT_PATH, async () => {
    // Character + model pair renders client-only: a reliable hydration signal
    await selectorTrigger(page)
      .locator("span.truncate + span")
      .first()
      .waitFor({ timeout: E2E_HYDRATION_TIMEOUT_MS });
    await composer.waitFor({
      state: "visible",
      timeout: E2E_HYDRATION_TIMEOUT_MS,
    });
  });
  await until("composer enabled", () => composer.isEnabled());
  return composer;
}

async function leadBalance(leadId: string): Promise<number> {
  const balance = await CreditRepository.getLeadBalance(
    leadId,
    logger,
    tCredits,
    defaultLocale,
  );
  expect(balance.success, JSON.stringify(balance)).toBe(true);
  return balance.success ? balance.data : Number.NaN;
}

/** The guest's uncensored-model consent, as the server gate reads it. */
async function leadConsented(leadId: string): Promise<boolean> {
  const status = await UncensoredConsentRepository.getStatus(
    { isPublic: true, leadId, roles: [UserPermissionRole.PUBLIC] },
    logger,
    tConsent,
  );
  return status.success && status.data.consented;
}

/** Type + send from the composer, returning the stream call it made. */
async function sendFromComposer(
  page: Page,
  composer: Locator,
  capture: E2EFixtures["capture"],
  prompt: string,
): Promise<Awaited<ReturnType<E2EFixtures["capture"]>>> {
  return capture(
    endpoint,
    async () => {
      await composer.fill(prompt);
      await page.getByTitle(t("actions.sendMessage"), { exact: true }).click();
    },
    SEND_TIMEOUT_MS,
  );
}

describe("E2E: guest chat money path", () => {
  const e2e = useE2E("agent/guest-chat", { fixtures: true });

  e2e.it(
    "default variant: free allowance shown, answer streams, cost deducted",
    async ({ page, context, baseUrl, gotoReady, capture, cleanup }) => {
      expect(DEFAULT_SKILL, "no companion skill").toBeDefined();
      expect(pinnedModel(DEFAULT_VARIANT), "no default variant").toBeDefined();
      const leadId = await becomeFreeGuest(
        context,
        baseUrl,
        cleanup,
        "default",
      );

      // A first-time guest starts on the full guest allowance — and sees it
      const startBalance = await leadBalance(leadId);
      expect(startBalance).toBe(FREE_CREDIT_ALLOWANCE.guest);
      const creditsBar = page.getByRole("progressbar", {
        name: tSidebar("credits"),
      });

      const { composer, call } = await sendThroughDevRestart(
        baseUrl,
        async () => {
          const input = await openGuestChat(page, gotoReady);
          await creditsBar.waitFor({ state: "visible" });
          await until(
            "sidebar shows the full allowance",
            async () => (await creditsBar.getAttribute("aria-valuenow")) === "100",
          );
          const sent = await sendFromComposer(
            page,
            input,
            capture,
            PING_PROMPT,
          );
          return { composer: input, call: sent };
        },
      );
      expect(call.response.success, JSON.stringify(call.response)).toBe(true);
      // Nothing picked: the companion itself on its default variant's model
      expect(call.requestBody).toMatchObject({
        operation: "send",
        rootFolderId: "incognito",
        content: PING_PROMPT,
        skill: DEFAULT_SKILL?.id,
        model: pinnedModel(DEFAULT_VARIANT),
      });

      await until(
        "composer cleared",
        async () => (await composer.inputValue()) === "",
      );
      await waitVisibleThroughDevReload(
        page,
        page.getByText(/\bpong\b/i).first(),
      );

      // Billed from the free allowance: the balance drops, and the sidebar follows
      let endBalance = startBalance;
      await until("message billed", async () => {
        endBalance = await leadBalance(leadId);
        return endBalance < startBalance;
      });
      expect(endBalance).toBeGreaterThan(0);
      const remainingPercent = Math.min(endBalance / startBalance, 1) * 100;
      await until(
        "sidebar shows the remaining allowance",
        async () =>
          Number(await creditsBar.getAttribute("aria-valuenow")) ===
          remainingPercent,
      );
    },
    TEST_TIMEOUT_MS,
  );

  e2e.it(
    "uncensored variant picked in the composer selector is sent",
    async ({ page, context, baseUrl, gotoReady, capture, cleanup }) => {
      const uncensoredModel = pinnedModel(UNCENSORED_VARIANT);
      expect(uncensoredModel, "no uncensored variant").toBeDefined();
      expect(uncensoredModel).not.toBe(pinnedModel(DEFAULT_VARIANT));
      const guestLeadId = await becomeFreeGuest(
        context,
        baseUrl,
        cleanup,
        "uncensored",
      );

      // First message on the default, like every guest
      const { composer, call: first } = await sendThroughDevRestart(
        baseUrl,
        async () => {
          const input = await openGuestChat(page, gotoReady);
          const sent = await sendFromComposer(
            page,
            input,
            capture,
            PING_PROMPT,
          );
          return { composer: input, call: sent };
        },
      );
      expect(first.response.success, JSON.stringify(first.response)).toBe(
        true,
      );
      expect(first.requestBody).toMatchObject({
        skill: DEFAULT_SKILL?.id,
        model: pinnedModel(DEFAULT_VARIANT),
      });
      await waitVisibleThroughDevReload(
        page,
        page.getByText(/\bpong\b/i).first(),
      );

      // Switch in the composer: selector → first-run setup → Uncensored
      await selectorTrigger(page).click();
      // Guests pass the sign-in step first, then start with the defaults
      await page.getByTestId("selector-signin-continue").click();
      await page
        .getByTestId("selector-setup")
        .getByTestId("selector-setup-start")
        .click();
      const uncensoredLabel = UNCENSORED_VARIANT
        ? tSkills(UNCENSORED_VARIANT.variantName)
        : "";
      const uncensoredRow = page.locator("[data-favorite-row]").filter({
        has: page.getByText(uncensoredLabel, { exact: true }),
      });
      await uncensoredRow.first().waitFor();
      expect(await uncensoredRow.count()).toBe(1);
      // The row's select button (its drag handle is a role=button too)
      await uncensoredRow
        .getByRole("button")
        .filter({ has: page.getByText(uncensoredLabel, { exact: true }) })
        .click();
      // First uncensored pick: the one-time 18+ consent dialog. It opens as
      // soon as the selection lands and closes the selector popover, so the
      // dialog (not the row's active state, which unmounts with the popover)
      // is the signal; the request body below proves which model is used.
      // Agreeing stores consent on the guest's lead; the server refuses the
      // model without it.
      const consentDialog = page.getByTestId("uncensored-consent-dialog");
      await consentDialog.waitFor();
      await page.getByTestId("uncensored-consent-agree").click();
      await consentDialog.waitFor({ state: "detached" });
      expect(await leadConsented(guestLeadId)).toBe(true);
      await page.keyboard.press("Escape");

      const second = await sendFromComposer(
        page,
        composer,
        capture,
        SKY_PROMPT,
      );
      expect(second.response.success, JSON.stringify(second.response)).toBe(
        true,
      );
      expect(second.requestBody).toMatchObject({
        operation: "send",
        rootFolderId: "incognito",
        content: SKY_PROMPT,
        skill: formatSkillId(DEFAULT_SKILL?.id ?? "", UNCENSORED_VARIANT?.id),
        model: uncensoredModel,
      });
      await waitVisibleThroughDevReload(
        page,
        page.getByText(/\bblue\b/i).first(),
      );
    },
    TEST_TIMEOUT_MS,
  );
});
