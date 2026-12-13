import { expect, spyOn, test } from "bun:test";
import Stripe from "stripe";

import { CheckoutMode, PaymentProvider } from "../../enum";
import { StripeProvider } from "../../providers/stripe/repository";
import * as whopConfig from "../../providers/whop/config";
import { protectiveRefundProvider } from "./providers";

const date = "2026-12-10T10:20:00.000Z";

test("Stripe refunds the remaining captured charge with the stable request key and reads GBP on the charge ledger", async () => {
  const requests: {
    method: string;
    path: string;
    key?: string | number | string[];
    body: URLSearchParams;
  }[] = [];
  let settled = false;
  const stripe = new Stripe("sk_test_protective_refund_fixture", {
    httpClient: {
      getClientName: (): string => "protective-refund-fixture",
      async makeRequest(
        ...[, , path, method, headers, body]
      ): Promise<Stripe.HttpClientResponse> {
        requests.push({
          method,
          path,
          key: headers["Idempotency-Key"],
          body: new URLSearchParams(body),
        });
        if (method === "POST") {
          settled = true;
        }
        const response = path.startsWith("/v1/payment_intents/")
          ? { id: "pi_fixture", latest_charge: "ch_fixture" }
          : path.startsWith("/v1/charges/")
            ? {
                id: "ch_fixture",
                paid: true,
                captured: true,
                amount: 2000,
                amount_captured: 1020,
                amount_refunded: settled ? 1020 : 0,
                currency: "gbp",
              }
            : method === "POST"
              ? { id: "re_fixture", status: "succeeded" }
              : {
                  object: "list",
                  data: settled
                    ? [
                        {
                          id: "re_fixture",
                          status: "succeeded",
                          currency: "gbp",
                          amount: 1020,
                          created: Date.parse(date) / 1000,
                        },
                      ]
                    : [],
                  has_more: false,
                  url: "/v1/refunds",
                };
        return {
          getStatusCode: (): number => 200,
          getHeaders: (): Record<string, string> => ({}),
          getRawResponse: (): typeof response => response,
          toJSON: async (): Promise<typeof response> => response,
          toStream: (): null => null,
        };
      },
    },
  });
  const spy = spyOn(StripeProvider, "getStripe").mockReturnValue(stripe);
  try {
    const payment = {
      id: "fixture",
      provider: PaymentProvider.STRIPE,
      providerPaymentIntentId: "pi_fixture",
      providerSessionId: null,
      providerInvoiceId: null,
      mode: CheckoutMode.PAYMENT,
    };
    const before = await protectiveRefundProvider.inspectPayment(payment);
    expect(before).toMatchObject({
      state: "ready",
      payment: { providerPaymentId: "ch_fixture" },
    });
    if (before.state !== "ready") {
      return;
    }
    expect(
      await protectiveRefundProvider.refund(
        before.payment,
        "protective-fixture",
      ),
    ).toBe("submitted");
    const request = requests.find(({ method }) => method === "POST");
    expect(request).toMatchObject({
      path: "/v1/refunds",
      key: "protective-fixture",
    });
    expect(request?.body.get("charge")).toBe("ch_fixture");
    expect(request?.body.has("amount")).toBe(false);
    expect(
      await protectiveRefundProvider.inspectPayment(payment),
    ).toMatchObject({
      state: "confirmed",
      refund: {
        amountMinor: 1020,
        currency: "GBP",
        receipts: [{ refundId: "ch_fixture", refundedAt: date }],
      },
    });
  } finally {
    spy.mockRestore();
  }
});

test("Whop issues a full refund by payment ID and reconciles the actual refund ID and presentment", async () => {
  let refunded = false;
  const credentials = spyOn(whopConfig, "getWhopCredentials").mockReturnValue({
    environment: "sandbox",
    baseUrl: "https://whop.example.test/api/v1",
    accountId: "biz_fixture",
    apiKey: "fixture",
    webhookSecret: undefined,
  });
  const paymentResult = {
    id: "pay_fixture",
    account_id: "biz_fixture",
    status: "paid",
    total: { amount: "12.30", currency: "USD" },
    presentment_total: { amount: "10.20", currency: "GBP" },
  };
  const mockFetch: typeof fetch = Object.assign(
    async (
      input: string | Request | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (
        url.pathname === "/api/v1/payments/pay_fixture/refund" &&
        init?.method === "POST"
      ) {
        expect(new Headers(init.headers).get("Idempotency-Key")).toBe(
          "protective-whop-fixture",
        );
        expect(init.body).toBe(
          JSON.stringify({
            metadata: { protective_refund_id: "protective-whop-fixture" },
          }),
        );
        refunded = true;
        return Response.json(paymentResult);
      }
      if (url.pathname === "/api/v1/refunds") {
        expect(url.searchParams.get("payment_id")).toBe("pay_fixture");
        return Response.json({
          data: refunded
            ? [
                {
                  id: "rf_fixture",
                  payment_id: "pay_fixture",
                  status: "succeeded",
                  amount: { amount: "12.15", currency: "USD" },
                  original_amount: { amount: "10.20", currency: "GBP" },
                  provider_created_at: date,
                },
              ]
            : [],
        });
      }
      if (url.pathname === "/api/v1/payments/pay_fixture") {
        return Response.json(paymentResult);
      }
      return new Response(null, { status: 404 });
    },
    { preconnect: fetch.preconnect },
  );
  const request = spyOn(globalThis, "fetch").mockImplementation(mockFetch);
  try {
    const payment = {
      id: "fixture",
      provider: PaymentProvider.WHOP,
      providerPaymentIntentId: "pay_fixture",
      providerSessionId: null,
      providerInvoiceId: null,
      mode: CheckoutMode.PAYMENT,
    };
    const before = await protectiveRefundProvider.inspectPayment(payment);
    expect(before).toMatchObject({ state: "ready" });
    if (before.state !== "ready") {
      return;
    }
    expect(
      await protectiveRefundProvider.refund(
        before.payment,
        "protective-whop-fixture",
      ),
    ).toBe("submitted");
    expect(
      await protectiveRefundProvider.inspectPayment(payment),
    ).toMatchObject({
      state: "confirmed",
      refund: {
        amountMinor: 1020,
        currency: "GBP",
        receipts: [
          {
            refundId: "rf_fixture",
            amountMinor: 1215,
            currency: "USD",
            refundedAt: date,
          },
        ],
      },
    });
  } finally {
    request.mockRestore();
    credentials.mockRestore();
  }
});
