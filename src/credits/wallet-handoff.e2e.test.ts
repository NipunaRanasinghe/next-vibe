import { createE2EFreeGuest } from "next-vibe/agent/ai-stream/testing/e2e-credit-user";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import type { JWTPublicPayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { useE2E } from "next-vibe/tooling/testing/e2e/harness";
import { createTestUser, deleteTestUser } from "next-vibe/tooling/testing/testing-suite/test-users";
import { describe, expect } from "vitest";

import { LEAD_ID_COOKIE_NAME } from "@/env/constants";
import loginEndpoints from "@/user/public/login/definition";

import { scopedTranslation } from "./i18n";
import { CreditRepository } from "./repository";

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);
const overview = "/subscription/overview";

describe("wallet balances in the account overview", () => {
  const e2e = useE2E("credits/wallet-handoff");

  e2e.it("carries guest spending into the signed-in balance of 25 credits", async (fixtures) => {
    const guest = await createE2EFreeGuest("wallet-handoff");
    fixtures.cleanup(guest.remove);
    const account = await createTestUser(fixtures.uniqueEmail("handoff"));
    expect(account.success).toBe(true);
    if (!account.success) {
      return;
    }
    fixtures.cleanup(() => deleteTestUser(account.data.user.id));
    const guestUser: JWTPublicPayloadType = {
      isPublic: true,
      leadId: guest.leadId,
      roles: [UserPermissionRole.PUBLIC],
    };
    const initial = await CreditRepository.getBalance(guestUser, logger, t, defaultLocale);
    expect(initial.success && initial.data.free).toBe(20);
    const spent = await CreditRepository.deductCreditsForFeature(
      guestUser,
      15,
      "wallet-handoff-test",
      logger,
      t,
      defaultLocale,
    );
    expect(spent.success).toBe(true);
    await fixtures.context.addCookies([
      { name: LEAD_ID_COOKIE_NAME, value: guest.leadId, url: fixtures.baseUrl },
    ]);
    const form = await fixtures.open(loginEndpoints.POST, { path: "/user/login" });
    await form.fill({
      email: account.data.email,
      password: account.data.password,
      rememberMe: true,
    });
    const result = await form.submit();
    expect(result.sent && result.response.success).toBe(true);
    await fixtures.page.waitForURL((url) => !url.pathname.endsWith("/user/login"));
    await fixtures.gotoReady(overview, async () => {
      await fixtures.page
        .getByText(t("get.balance.credits", { count: "25" }), { exact: true })
        .first()
        .waitFor();
    });
  });

  e2e.it("shows 52 credits across the free balance and three paid packs", async (fixtures) => {
    const account = await createTestUser(fixtures.uniqueEmail("mixed-funding"));
    expect(account.success).toBe(true);
    if (!account.success) {
      return;
    }
    const { user } = account.data;
    fixtures.cleanup(() => deleteTestUser(user.id));
    const free = await CreditRepository.getBalance(user, logger, t, defaultLocale);
    expect(free.success && free.data.free).toBe(40);
    for (const [type, amount] of [
      ["bonus", 3],
      ["permanent", 4],
      ["subscription", 5],
    ] as const) {
      const expiresAt = type === "subscription" ? new Date(Date.now() + 7 * 86_400_000) : undefined;
      const grant = await CreditRepository.addUserCredits(
        user.id,
        amount,
        type,
        logger,
        t,
        expiresAt,
      );
      expect(grant.success).toBe(true);
    }
    await fixtures.loginAs(user);
    await fixtures.gotoReady(overview, async () => {
      await fixtures.page
        .getByText(t("get.balance.credits", { count: "52" }), { exact: true })
        .first()
        .waitFor();
    });
  });
});
