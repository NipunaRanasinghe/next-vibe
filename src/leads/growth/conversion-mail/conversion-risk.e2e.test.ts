import { render } from "@react-email/render";
import { eq, inArray } from "drizzle-orm";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { success } from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import { leads } from "next-vibe/identity/lead/db";
import { DeviceType } from "next-vibe/identity/lead/enum";
import { users } from "next-vibe/identity/user/db";
import { createEndpointLogger } from "next-vibe/logger/server";
import { useE2E } from "next-vibe/tooling/testing/e2e/harness";
import { resolveTestAdminUser } from "next-vibe/tooling/testing/testing-suite/resolve-test-user";
import {
  createTestUser,
  deleteTestUser,
} from "next-vibe/tooling/testing/testing-suite/test-users";
import { describe, expect, vi } from "vitest";

import { authAtlas } from "@/chart-of-accounts/tests/atlas-workflow-fixture";
import { creditTransactions, creditWallets } from "@/credits/db";
import { CreditTransactionType } from "@/credits/enum";
import { scopedTranslation as creditsTranslation } from "@/credits/i18n";
import { CreditRepository } from "@/credits/repository";
import { createTrackingContext } from "@/messenger/providers/email/smtp-client/components/tracking_context.email";
import { EmailSendingRepository } from "@/messenger/providers/email/smtp-client/email-sending/repository";
import { paymentTransactions, paymentWebhooks } from "@/payment/db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "@/payment/enum";
import {
  mapWhopWebhook,
  type WhopEnvelope,
} from "@/payment/providers/whop/events";
import { PaymentRepository } from "@/payment/repository";
import { paymentRiskAssessments } from "@/payment/risk/db";
import { PaymentRiskLevel } from "@/payment/risk/enum";
import { scopedTranslation as riskTranslation } from "@/payment/risk/i18n";
import { scopedTranslation as oversightTranslation } from "@/payment/risk/oversight/i18n";
import { BillingInterval, SubscriptionPlan } from "@/subscription/enum";
import { subscriptionProviderSwitches } from "@/subscription/provider-switch/db";
import { SwitchCarryOver } from "@/subscription/provider-switch/enum";
import { scopedTranslation as viewTranslation } from "@/users/view/i18n";

import { growthJourneys } from "../db";
import { loadConversionContext } from "./context";
import { ConversionAdminMail, ConversionKind } from "./conversion.email";
import { scopedTranslation } from "./i18n";

const MINUTE = 60_000;
const logger = createEndpointLogger(false, defaultLocale);

async function deliverPaidCheckout(params: {
  id: string;
  session: string;
  membership: string;
  paidAt: Date;
  amount: string;
  score: number;
  last4: string;
  cardholder: string;
  profile: string;
  metadata: Record<string, string>;
}): Promise<void> {
  const envelope: WhopEnvelope = {
    id: `msg_${params.id}`,
    type: "payment.succeeded",
    data: {
      id: params.id,
      status: "paid",
      billing_reason: "subscription_create",
      payment_method_type: "card",
      risk_score: params.score,
      three_ds_verified: false,
      billing_address: {
        name: params.cardholder,
        city: "Los Angeles",
        state: "WA",
        postal_code: "90027",
        country: "US",
      },
      payment_instrument: {
        card: {
          issuing_country: "US",
          issuer_identification_number: "424242",
          last4: params.last4,
        },
      },
      user: { id: params.profile },
      currency: "eur",
      total: {
        currency: "eur",
        amount: params.amount,
        decimals: 2,
        display_decimals: 2,
      },
      checkout_configuration_id: params.session,
      membership_id: params.membership,
      created_at: params.paidAt.toISOString(),
      paid_at: params.paidAt.toISOString(),
      metadata: params.metadata,
    },
  };
  const mapped = mapWhopWebhook(envelope, { membership: null, payment: null });
  expect(mapped.kind).toBe("event");
  if (mapped.kind !== "event") {
    return;
  }
  const result = await PaymentRepository.processVerifiedEvent(
    mapped.event,
    JSON.stringify(envelope),
    defaultLocale,
    logger,
    PaymentProvider.WHOP,
  );
  expect(result.success).toBe(true);
}

function expectAttemptCount(body: string, label: string, value: string): void {
  const row = body
    .match(/<tr[^>]*>[^]*?<\/tr>/g)
    ?.find((candidate) => candidate.includes(`>${label}</td>`));
  expect(row).toContain(`>${value}</td>`);
}

describe("Conversion and billing risk", () => {
  const e2e = useE2E("conversion-billing-risk");

  e2e.it(
    "shows the risk signals and the settled balance after a fast upgrade",
    async (fixtures) => {
      const mail = vi
        .spyOn(EmailSendingRepository, "sendEmail")
        .mockImplementation(async () =>
          success({
            result: {
              messageId: "fixture",
              accountId: "fixture",
              accountName: "fixture",
              accepted: [],
              rejected: [],
              response: "",
            },
          }),
        );
      const originalFetch = globalThis.fetch;
      vi.spyOn(globalThis, "fetch").mockImplementation(
        async (request, init) => {
          const url = new URL(
            request instanceof Request ? request.url : request,
          );
          if (!url.hostname.endsWith(".whop.com")) {
            return originalFetch(request, init);
          }
          if (init?.method === "DELETE") {
            return Response.json({
              id: url.pathname.split("/").at(-1),
              deleted: true,
            });
          }
          return Response.json({
            id: url.pathname.split("/").at(-1),
            status: "active",
            cancel_at_period_end: true,
          });
        },
      );
      fixtures.cleanup(async () => {
        vi.restoreAllMocks();
      });

      const name = "Billing Risk Fixture";
      const created = await createTestUser(
        fixtures.uniqueEmail("card-risk"),
        name,
      );
      expect(created.success).toBe(true);
      if (!created.success) {
        return;
      }
      const user = created.data.user;
      const token = crypto.randomUUID().replaceAll("-", "");
      const starterId = `pay_fixture_starter_${token}`;
      const plusId = `pay_fixture_plus_${token}`;
      const declineCodes = [
        "bank_declined",
        "suspected_fraud",
        "high_risk",
        "insufficient_funds",
        "uncategorized_fixture",
      ];
      const declineIds = declineCodes.map(
        (code) => `pay_fixture_${code}_${token}`,
      );
      fixtures.cleanup(async () => {
        await db
          .delete(paymentWebhooks)
          .where(
            inArray(paymentWebhooks.providerEventId, [
              `whop_payment_${starterId}`,
              `whop_payment_${plusId}`,
            ]),
          );
        await db
          .delete(paymentTransactions)
          .where(
            inArray(paymentTransactions.providerPaymentIntentId, declineIds),
          );
        await deleteTestUser(user.id);
      });

      const now = new Date();
      const signup = new Date(now.getTime() - 20 * MINUTE);
      const afterSignup = (minutes: number): Date =>
        new Date(signup.getTime() + minutes * MINUTE);
      await db.insert(paymentTransactions).values(
        declineCodes.map<typeof paymentTransactions.$inferInsert>(
          (failureCode, index) => {
            const attemptedAt = afterSignup(index === 0 ? 4 : 9 + index * 0.5);
            return {
              userId: user.id,
              provider: PaymentProvider.WHOP,
              providerPaymentIntentId: declineIds[index],
              status: PaymentStatus.FAILED,
              failureCode,
              amount: "0.00",
              currency: "EUR",
              createdAt: attemptedAt,
              updatedAt: attemptedAt,
              metadata: {
                whopAttempt: { attemptedAt: attemptedAt.toISOString() },
              },
            };
          },
        ),
      );
      await db
        .update(users)
        .set({ createdAt: signup })
        .where(eq(users.id, user.id));
      await db
        .update(growthJourneys)
        .set({ signedUpAt: signup, firstGeoCountry: "CL" })
        .where(eq(growthJourneys.userId, user.id));
      await db
        .update(leads)
        .set({
          geoCountry: "CL",
          deviceType: DeviceType.MOBILE,
          browser: "Safari",
        })
        .where(eq(leads.id, user.leadId));

      const starter = {
        id: starterId,
        session: `ch_fixture_starter_${token}`,
        membership: `mem_fixture_starter_${token}`,
        paidAt: afterSignup(6),
        amount: "7.60",
        score: 13,
        last4: "4242",
        cardholder: "Fixture Cardholder Alice",
        profile: `user_fixture_a_${token}`,
        metadata: {
          userId: user.id,
          type: "subscription",
          provider: PaymentProvider.WHOP,
          planId: SubscriptionPlan.SUBSCRIPTION,
          billingInterval: BillingInterval.MONTHLY,
          productId: "subscription",
        },
      };
      await db.insert(paymentTransactions).values({
        userId: user.id,
        createdAt: afterSignup(5.5),
        provider: PaymentProvider.WHOP,
        mode: CheckoutMode.SUBSCRIPTION,
        providerSessionId: starter.session,
        amount: starter.amount,
        currency: "EUR",
        metadata: starter.metadata,
      });
      await deliverPaidCheckout(starter);
      const { t } = riskTranslation.scopedT(defaultLocale);
      const starterMail = mail.mock.calls
        .map(([params]) => params)
        .find((params) => /^(?:\[risk\] )?New sub:/u.test(params.subject));
      expect(starterMail?.jsx).toBeDefined();
      expect(starterMail?.subject).not.toContain("[risk]");
      if (starterMail?.jsx) {
        expectAttemptCount(
          await render(starterMail.jsx),
          t("attemptActivity.softDeclines"),
          "1",
        );
      }

      const [guestWallet] = await db
        .select({ id: creditWallets.id })
        .from(creditWallets)
        .where(eq(creditWallets.leadId, user.leadId));
      expect(guestWallet).toBeDefined();
      if (!guestWallet) {
        return;
      }
      await db.insert(creditTransactions).values({
        walletId: guestWallet.id,
        amount: -10,
        balanceAfter: 0,
        type: CreditTransactionType.USAGE,
        createdAt: afterSignup(8),
      });
      const [planSwitch] = await db
        .insert(subscriptionProviderSwitches)
        .values({
          userId: user.id,
          fromProvider: PaymentProvider.WHOP,
          fromSubscriptionId: starter.membership,
          toProvider: PaymentProvider.WHOP,
          carryOver: SwitchCarryOver.EXTEND_FIRST_PERIOD,
          billingStartAt: afterSignup(12),
        })
        .returning({ id: subscriptionProviderSwitches.id });
      const plus = {
        ...starter,
        id: plusId,
        paidAt: afterSignup(13),
        session: `ch_fixture_plus_${token}`,
        membership: `mem_fixture_plus_${token}`,
        amount: "19.20",
        score: 71,
        last4: "5556",
        cardholder: "Fixture Cardholder Bob",
        profile: `user_fixture_b_${token}`,
        metadata: {
          ...starter.metadata,
          planId: SubscriptionPlan.PLUS,
          productId: "subscription_plus",
          switchId: planSwitch.id,
        },
      };
      await db.insert(paymentTransactions).values({
        userId: user.id,
        createdAt: afterSignup(12.5),
        provider: PaymentProvider.WHOP,
        mode: CheckoutMode.SUBSCRIPTION,
        providerSessionId: plus.session,
        amount: plus.amount,
        currency: "EUR",
        metadata: plus.metadata,
      });
      await deliverPaidCheckout(plus);

      const message = mail.mock.calls
        .map(([params]) => params)
        .find((params) => params.subject.startsWith("[risk] Plan change:"));
      expect(message?.jsx).toBeDefined();
      if (!message?.jsx) {
        return;
      }
      const body = await render(message.jsx);
      const { t: tMail } = scopedTranslation.scopedT(defaultLocale);
      const signalLabels = [
        t("whopScore", { score: 71 }),
        t("threeDsUnverified"),
        t("countryMismatch"),
        t("addressMismatch"),
        t("rapidLadder"),
        t("lowUsage", { credits: "10" }),
      ];
      for (const label of signalLabels) {
        expect(body).toContain(label);
      }
      const de = "de-DE";
      const { t: tRiskDe } = riskTranslation.scopedT(de);
      const { t: tMailDe } = scopedTranslation.scopedT(de);
      const input = {
        kind: ConversionKind.SUBSCRIPTION_CHANGE,
        userId: user.id,
        providerSessionId: plus.session,
      };
      const localized = await loadConversionContext(
        { ...input, whopPaymentId: plus.id },
        logger,
        de,
      );
      expect(localized?.attemptActivity).toMatchObject({
        processorBlockedAttempts: 2,
        hardFraudDeclines: 2,
        softDeclines: 1,
        cardProblemDeclines: 1,
        otherDeclines: 1,
        recentCardCount: 2,
        recentWhopAccountCount: 2,
        differentCardholderNames: true,
      });
      if (localized) {
        const localizedBody = await render(
          ConversionAdminMail({
            props: localized,
            t: tMailDe,
            locale: de,
            recipientEmail: fixtures.uniqueEmail("ops"),
            tracking: createTrackingContext(de),
          }),
        );
        const fields = [
          ["processorBlockedAttempts", "2"],
          ["hardFraudDeclines", "2"],
          ["softDeclines", "1"],
          ["cardProblemDeclines", "1"],
          ["otherDeclines", "1"],
          ["recentCardCount", "2"],
          ["recentWhopAccountCount", "2"],
          ["differentCardholderNames", tRiskDe("attemptActivity.yes")],
        ] as const;
        for (const [key, value] of fields) {
          expectAttemptCount(
            localizedBody,
            tRiskDe(`attemptActivity.${key}`),
            value,
          );
        }
        expect(localizedBody).not.toContain(starter.cardholder);
        expect(localizedBody).not.toContain(plus.profile);
      }
      const noWhopEvidence = await loadConversionContext(
        { ...input, providerSessionId: "unrelated_checkout_fixture" },
        logger,
      );
      expect(noWhopEvidence).not.toBeNull();
      expect(noWhopEvidence?.attemptActivity).toBeUndefined();
      const balance = await CreditRepository.getBalance(
        user,
        logger,
        creditsTranslation.scopedT(defaultLocale).t,
        defaultLocale,
      );
      expect(balance.success).toBe(true);
      if (!balance.success) {
        return;
      }
      const [paidWallet] = await db
        .select({ balance: creditWallets.balance })
        .from(creditWallets)
        .where(eq(creditWallets.userId, user.id));
      expect(paidWallet?.balance).toBe(2850);
      const balanceRow = body
        .match(/<tr[^>]*>[^]*?<\/tr>/g)
        ?.find((row) => row.includes(tMail("row.balanceAfterPurchase")));
      expect(balanceRow).toContain(
        Math.round(balance.data.total).toLocaleString("en"),
      );

      const [assessment] = await db
        .select({ level: paymentRiskAssessments.level })
        .from(paymentRiskAssessments)
        .innerJoin(
          paymentTransactions,
          eq(
            paymentTransactions.id,
            paymentRiskAssessments.paymentTransactionId,
          ),
        )
        .where(eq(paymentTransactions.providerPaymentIntentId, plusId));
      expect(assessment?.level).toBe(PaymentRiskLevel.CLEAR);

      await db.insert(paymentTransactions).values([
        {
          userId: user.id,
          createdAt: afterSignup(13.5),
          provider: PaymentProvider.WHOP,
          mode: CheckoutMode.SUBSCRIPTION,
          providerSessionId: `ch_fixture_pro_${token}`,
          amount: "95.00",
          currency: "USD",
        },
        {
          userId: user.id,
          createdAt: afterSignup(14),
          provider: PaymentProvider.WHOP,
          mode: CheckoutMode.PAYMENT,
          providerSessionId: `ch_fixture_pack_${token}`,
          amount: "4.00",
          currency: "USD",
        },
      ]);
      const open = await db
        .select({ status: paymentTransactions.status })
        .from(paymentTransactions)
        .where(
          inArray(paymentTransactions.providerSessionId, [
            `ch_fixture_pro_${token}`,
            `ch_fixture_pack_${token}`,
          ]),
        );
      expect(open.map((row) => row.status)).toEqual([
        PaymentStatus.PENDING,
        PaymentStatus.PENDING,
      ]);

      await authAtlas(fixtures, await resolveTestAdminUser());
      const { page } = fixtures;
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(
        new URL(
          `/en-US/tools/users-view?userId=${user.id}`,
          fixtures.baseUrl,
        ).toString(),
        { waitUntil: "domcontentloaded" },
      );
      await page.getByRole("heading", { name, exact: true }).last().waitFor();
      const { t: tView } = viewTranslation.scopedT(defaultLocale);
      await page.getByRole("combobox", { name: tView("tabs.section") }).click();
      await page
        .getByRole("option", { name: new RegExp(`^${tView("tabs.billing")}`) })
        .click();
      for (const label of [
        ...signalLabels,
        t("whopScore", { score: starter.score }),
      ]) {
        await page.getByText(label, { exact: true }).first().waitFor();
      }

      const { t: tOversight } = oversightTranslation.scopedT(defaultLocale);
      await page.goto(
        new URL(
          "/en-US/tools/payment-risk-oversight",
          fixtures.baseUrl,
        ).toString(),
        {
          waitUntil: "domcontentloaded",
        },
      );
      await page.getByText(t("level.clear"), { exact: true }).first().waitFor();
      const disputes = page.getByRole("button", {
        name: tOversight("view.disputes"),
      });
      await disputes.click();
      await page.getByText(tOversight("empty"), { exact: true }).waitFor();
    },
  );
});
