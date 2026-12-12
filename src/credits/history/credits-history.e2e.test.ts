/**
 * E2E: credit history tab (/subscription/history) for a signed-in customer.
 * Requires a server (Atlas dev by default): `vibe dev`.
 */

import { defaultLocale } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import { createEndpointLogger } from "next-vibe/logger/server";
import {
  E2E_HYDRATION_TIMEOUT_MS,
  E2E_LOCALE,
} from "next-vibe/tooling/testing/e2e/config";
import { recordPage } from "next-vibe/tooling/testing/e2e/coverage";
import type { E2ESubmitSent } from "next-vibe/tooling/testing/e2e/endpoint-form";
import {
  e2eEndpointId,
  EndpointForm,
} from "next-vibe/tooling/testing/e2e/endpoint-form";
import { useE2E } from "next-vibe/tooling/testing/e2e/harness";
import {
  createTestUser,
  deleteTestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";
import type { Page } from "playwright";
import { eq } from "drizzle-orm";
import { ChatModelId } from "next-vibe/agent/ai-stream/models";
import { IMAGE_GEN_ALIAS } from "next-vibe/agent/image-generation/constants";
import { ImageGenModelId } from "next-vibe/agent/image-generation/models";
import { db } from "next-vibe/database";
import { describe, expect } from "vitest";

import { creditTransactions, creditWallets } from "../db";
import {
  CreditHistoryDirection,
  CreditHistoryUsageKind,
  CreditTransactionType,
} from "../enum";
import { scopedTranslation } from "../i18n";
import { CreditRepository } from "../repository";
import creditsHistoryEndpoints from "./definition";

const endpoint = creditsHistoryEndpoints.GET;
const HISTORY_PAGE = "/subscription/history";
const GRANT = 37;
const FILTER_DAY = "2025-11-18";
const { t } = scopedTranslation.scopedT(defaultLocale);

/**
 * Every request field is hidden (admin overrides), so the harness has no
 * visible field to anchor `open()` on. Record the endpoint, load the page, wait
 * for React to own it, then take the call it fires on mount.
 */
async function loadCall(
  page: Page,
  goto: (path: string) => Promise<void>,
  path: string,
): Promise<E2ESubmitSent<typeof endpoint>> {
  const form = new EndpointForm(page, endpoint);
  await form.attach();
  // Retried: a dev-server reload mid-navigation leaves the page unhydrated
  // (the harness only retries this inside open()).
  for (let attempt = 1; ; attempt++) {
    await goto(path);
    const hydrated = await page
      .locator("[data-hydrated]")
      .first()
      .waitFor({ timeout: E2E_HYDRATION_TIMEOUT_MS / 2 })
      .then(() => true)
      .catch(() => false);
    if (hydrated) {
      break;
    }
    expect(attempt, `${path} never hydrated`).toBeLessThan(3);
  }
  recordPage(e2eEndpointId(endpoint), path.split("?")[0] ?? path);
  return await form.firstCall();
}

describe("E2E: credit history", () => {
  const e2e = useE2E("credits/history");

  e2e.it(
    "lists the customer's own transactions",
    async ({ goto, page, loginAs, uniqueEmail, cleanup }) => {
      const created = await createTestUser(uniqueEmail("credits-history"));
      expect(created.success, JSON.stringify(created)).toBe(true);
      if (!created.success) {return;}
      const { user } = created.data;
      cleanup(() => deleteTestUser(user.id));
      const granted = await CreditRepository.addUserCredits(
        user.id,
        GRANT,
        "permanent",
        createEndpointLogger(false, defaultLocale),
        t,
      );
      expect(granted.success, JSON.stringify(granted)).toBe(true);
      await loginAs(user);

      const call = await loadCall(page, goto, HISTORY_PAGE);
      expect(call.response.success, JSON.stringify(call.response)).toBe(true);
      if (!call.response.success) {return;}
      const { transactions } = call.response.data;
      expect(transactions.some((tx) => tx.amount === GRANT)).toBe(true);
      // Never someone else's history: no admin override travels from this page
      expect(call.requestBody).not.toHaveProperty("targetUserId");

      await page
        .getByText(`+${String(GRANT)}`)
        .first()
        .waitFor();
    },
  );

  e2e.it(
    "ignores a forged admin override from a customer",
    async ({ page, goto, loginAs, uniqueEmail, cleanup }) => {
      const created = await createTestUser(uniqueEmail("credits-snoop"));
      expect(created.success, JSON.stringify(created)).toBe(true);
      if (!created.success) {return;}
      const { user } = created.data;
      cleanup(() => deleteTestUser(user.id));
      await loginAs(user);

      const victim = await createTestUser(uniqueEmail("credits-victim"));
      expect(victim.success).toBe(true);
      if (!victim.success) {return;}
      cleanup(() => deleteTestUser(victim.data.user.id));
      await CreditRepository.addUserCredits(
        victim.data.user.id,
        GRANT,
        "permanent",
        createEndpointLogger(false, defaultLocale),
        t,
      );

      // No UI sends the admin override — forge it with the customer's own
      // browser session, straight at the API.
      await goto(HISTORY_PAGE); // a real visit: session + lead cookies in place
      const query = new URLSearchParams({
        targetUserId: victim.data.user.id,
        "paginationInfo.page": "1",
        "paginationInfo.limit": "20",
      });
      // Through the browser itself: Playwright's Node request client crashes
      // under Bun on any Set-Cookie response (relative IncomingMessage.url).
      const res = await page.goto(
        `/api/${E2E_LOCALE}/${endpoint.path.join("/")}?${query.toString()}`,
      );
      expect(res, "API call produced no response").not.toBeNull();
      if (!res) {return;}
      const body = (await res.json()) as ResponseType<
        typeof endpoint.types.ResponseOutput
      >;
      expect(body.success, JSON.stringify(body)).toBe(true);
      if (!body.success) {return;}
      expect(body.data.transactions.some((tx) => tx.amount === GRANT)).toBe(
        false,
      );
    },
  );

  e2e.it(
    "filters the customer's own history by direction and usage kind",
    async ({ goto, page, loginAs, uniqueEmail, cleanup, capture }) => {
      const created = await createTestUser(uniqueEmail("credits-filters"));
      expect(created.success, JSON.stringify(created)).toBe(true);
      if (!created.success) {return;}
      const { user } = created.data;
      cleanup(() => deleteTestUser(user.id));
      const granted = await CreditRepository.addUserCredits(
        user.id,
        GRANT,
        "permanent",
        createEndpointLogger(false, defaultLocale),
        t,
      );
      expect(granted.success, JSON.stringify(granted)).toBe(true);
      const [wallet] = await db
        .select({ id: creditWallets.id })
        .from(creditWallets)
        .where(eq(creditWallets.userId, user.id))
        .limit(1);
      expect(wallet).toBeDefined();
      if (!wallet) {return;}
      await db.insert(creditTransactions).values([
        {
          walletId: wallet.id,
          amount: -1.5,
          balanceAfter: GRANT - 1.5,
          type: CreditTransactionType.USAGE,
          modelId: ChatModelId.GPT_5_MINI,
          metadata: {},
        },
        {
          walletId: wallet.id,
          amount: -6,
          balanceAfter: GRANT - 7.5,
          type: CreditTransactionType.USAGE,
          modelId: ImageGenModelId.FLUX_PRO,
          feature: IMAGE_GEN_ALIAS,
          metadata: {},
          createdAt: new Date(`${FILTER_DAY}T23:59:59.999Z`),
        },
      ]);
      await loginAs(user);
      await loadCall(page, goto, HISTORY_PAGE);

      const usage = await capture(endpoint, () =>
        page
          .getByRole("button", { name: t(CreditHistoryDirection.OUT), exact: true })
          .click(),
      );
      expect(usage.requestBody).toMatchObject({
        direction: CreditHistoryDirection.OUT,
      });
      expect(usage.response.success).toBe(true);
      if (!usage.response.success) {return;}
      expect(
        usage.response.data.transactions.map((tx) => tx.amount).toSorted(),
      ).toEqual([-1.5, -6].toSorted());
      expect(usage.response.data.totals).toEqual({ spent: 7.5, granted: 0 });

      const images = await capture(endpoint, () =>
        page
          .getByRole("button", {
            name: t(CreditHistoryUsageKind.IMAGE),
            exact: true,
          })
          .click(),
      );
      expect(images.requestBody).toMatchObject({
        direction: CreditHistoryDirection.OUT,
        usageKind: CreditHistoryUsageKind.IMAGE,
      });
      expect(images.response.success).toBe(true);
      if (!images.response.success) {return;}
      expect(images.response.data.transactions.map((tx) => tx.amount)).toEqual(
        [-6],
      );
      await page.getByText(t("history.get.filteredBy")).first().waitFor();

      const { response: beginning } = await capture(endpoint, () =>
        page.getByLabel(t("history.get.from"), { exact: true }).fill(FILTER_DAY),
      );
      expect(beginning.success).toBe(true);
      const ranged = await capture(endpoint, () =>
        page.getByLabel(t("history.get.to"), { exact: true }).fill(FILTER_DAY),
      );
      expect(ranged.requestBody).toMatchObject({
        from: FILTER_DAY,
        to: FILTER_DAY,
      });
      expect(ranged.response.success).toBe(true);
      if (!ranged.response.success) {return;}
      expect(ranged.response.data.transactions.map((tx) => tx.amount)).toEqual([-6]);
      expect(ranged.response.data.totals).toEqual({ spent: 6, granted: 0 });
      await page.getByText(`${t("history.get.spent")} 6`, { exact: false }).waitFor();

      await capture(endpoint, () =>
        page.getByRole("button", { name: t("history.get.clearFilters") }).click(),
      );

      // Credits in: the grant, never the usage rows
      const credited = await capture(endpoint, () =>
        page
          .getByRole("button", { name: t(CreditHistoryDirection.IN), exact: true })
          .click(),
      );
      expect(credited.requestBody).not.toHaveProperty("usageKind");
      expect(credited.response.success).toBe(true);
      if (!credited.response.success) {return;}
      expect(
        credited.response.data.transactions.every((tx) => tx.amount > 0),
      ).toBe(true);

      const query = new URLSearchParams({
        from: FILTER_DAY,
        to: FILTER_DAY,
        direction: "out",
        usageKind: "image",
        "paginationInfo.page": "1",
        "paginationInfo.limit": "1",
      });
      const http = await page.goto(
        `/api/${E2E_LOCALE}/${endpoint.path.join("/")}?${query.toString()}`,
      );
      expect(http?.ok()).toBe(true);
      expect(await http?.json()).toMatchObject({
        success: true,
        data: {
          transactions: [{ amount: -6 }],
          paginationInfo: { totalCount: 1, pageCount: 1 },
          totals: { spent: 6, granted: 0 },
        },
      });
    },
  );
});
