import { eq } from "drizzle-orm";
import { createE2ECreditUser } from "next-vibe/agent/ai-stream/testing/e2e-credit-user";
import { db } from "next-vibe/database";
import { useE2E } from "next-vibe/tooling/testing/e2e/harness";
import { resolveTestAdminUser } from "next-vibe/tooling/testing/testing-suite/resolve-test-user";
import { describe, expect } from "vitest";

import { API_KEYS_PAGE_PATH } from "@/api-keys/constants";
import { scopedTranslation as apiUnlockTranslation } from "@/api-keys/unlock/i18n";
import { authAtlas } from "@/chart-of-accounts/tests/atlas-workflow-fixture";
import { paymentTransactions } from "@/payment/db";
import { PaymentProvider, PaymentStatus } from "@/payment/enum";

import { paymentRiskIdCheckEvents } from "./db";
import { scopedTranslation } from "./i18n";

describe("Manual API ID check on payment oversight", () => {
  const e2e = useE2E("payment-risk/manual-id-check");
  e2e.it(
    "opens the admin action and records the reviewed reason",
    async (fixtures) => {
      const buyer = await createE2ECreditUser("review-hold-fixture", 0);
      fixtures.cleanup(buyer.remove);
      fixtures.cleanup(async () => {
        await db
          .delete(paymentRiskIdCheckEvents)
          .where(eq(paymentRiskIdCheckEvents.userId, buyer.user.id));
        await db
          .delete(paymentTransactions)
          .where(eq(paymentTransactions.userId, buyer.user.id));
      });
      await db.insert(paymentTransactions).values({
        userId: buyer.user.id,
        provider: PaymentProvider.WHOP,
        status: PaymentStatus.SUCCEEDED,
        amount: "20.00",
        currency: "USD",
        createdAt: new Date(Date.now() - 30 * 86_400_000),
      });
      const admin = await resolveTestAdminUser();
      await authAtlas(fixtures, admin);
      const { page } = fixtures;
      const { t } = scopedTranslation.scopedT("en-US");
      const requireId = page.getByRole("button", {
        name: t("title"),
        exact: true,
      });
      await fixtures.gotoReady(
        "/tools/payment-risk-oversight",
        () => requireId.waitFor(),
        "en-US",
      );
      await requireId.click();
      await page
        .getByRole("textbox", { name: t("account") })
        .fill(buyer.user.id);
      const reason = "Synthetic manual review";
      await page.getByRole("textbox", { name: t("reason") }).fill(reason);
      await page.getByRole("button", { name: t("save") }).click();
      await page.getByText(t("audit"), { exact: true }).waitFor();
      const [audit] = await db
        .select()
        .from(paymentRiskIdCheckEvents)
        .where(eq(paymentRiskIdCheckEvents.userId, buyer.user.id));
      expect(audit).toMatchObject({
        actorId: admin.id,
        required: true,
        reason,
      });

      await authAtlas(fixtures, buyer.user);
      const { t: unlockT } = apiUnlockTranslation.scopedT("en-US");
      const locked = page.getByTestId("api-unlock-locked");
      const verify = page.getByTestId("api-unlock-verify");
      const support = locked.getByRole("link", {
        name: unlockT("status.widget.paymentRiskSupport"),
      });
      await fixtures.gotoReady(
        `/${API_KEYS_PAGE_PATH}`,
        () => verify.or(support).waitFor(),
        "en-US",
      );
      expect(
        await locked
          .getByText(unlockT("status.widget.paymentRiskWhy"))
          .isVisible(),
      ).toBe(true);
      expect(await locked.getByRole("progressbar").count()).toBe(0);
      if (await verify.isVisible()) {
        await verify.click();
        await page
          .getByText(unlockT("submit.intro"), { exact: true })
          .waitFor();
      } else {
        await support.click();
        await page.waitForURL("**/en-US/user/support");
      }
    },
  );
});
