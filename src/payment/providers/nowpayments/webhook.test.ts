import { createHmac } from "node:crypto";

import { expect, it, mock, spyOn } from "bun:test";
import { ErrorResponseTypes } from "next-vibe/core/route/response.schema";
import { createEndpointLogger } from "next-vibe/logger/server";

import { ProductIds } from "../../../products/repository-client";
import type { CheckoutSessionParams } from "../types";

const recordCheckout = mock();
void mock.module("../../checkout/transaction", () => ({
  ensureCheckoutTransaction: recordCheckout,
}));

const ipnSecret = "test-ipn-secret";
void mock.module("../../env", () => ({
  paymentEnv: {
    NOWPAYMENTS_API_KEY: "test-api-key",
    NOWPAYMENTS_FIAT_ENABLED: "true",
    NOWPAYMENTS_API_URL: "https://example.test",
    NOWPAYMENTS_IPN_SECRET: ipnSecret,
  },
}));
void mock.module("next-vibe/database", () => ({
  db: {
    select: mock().mockReturnValue({
      from: mock().mockReturnValue({
        where: mock().mockReturnValue({ limit: mock().mockResolvedValue([]) }),
      }),
    }),
  },
}));

const locale = "en-GLOBAL";
const logger = createEndpointLogger(false, locale);

it("creates GBP invoices for the selected plan or pack quantity", async () => {
  const { NOWPaymentsProvider } = await import("./repository");
  const fetchInvoice = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      async () =>
        Response.json({
          id: "gbp_fixture",
          invoice_url: "https://example.test/gbp",
        }),
      { preconnect: globalThis.fetch.preconnect },
    ),
  );
  const provider = new NOWPaymentsProvider();
  const common = {
    userId: "user-fixture",
    country: "GB",
    locale: "en-GB",
    successUrl: "https://example.test/success",
    cancelUrl: "https://example.test/cancel",
  } satisfies Omit<CheckoutSessionParams, "productId" | "interval" | "metadata">;
  try {
    const monthly = await provider.createCheckoutSession(
      {
        ...common,
        productId: ProductIds.SUBSCRIPTION,
        interval: "month",
        metadata: {},
      },
      common.userId,
      logger,
      "",
      common.locale,
    );
    expect(monthly.success).toBe(true);
    const packs = await provider.createCheckoutSession(
      {
        ...common,
        productId: ProductIds.CREDIT_PACK,
        interval: "one_time",
        metadata: { quantity: "3" },
      },
      common.userId,
      logger,
      "",
      common.locale,
    );
    expect(packs.success).toBe(true);
    expect(
      fetchInvoice.mock.calls.map(([url, init]) => [
        url,
        typeof init?.body === "string" ? JSON.parse(init.body) : null,
      ]),
    ).toMatchObject([
      [
        "https://example.test/invoice",
        { price_amount: 8, price_currency: "gbp" },
      ],
      [
        "https://example.test/invoice",
        {
          price_amount: 15,
          price_currency: "gbp",
          order_description: "credit_pack - 1500 credits",
        },
      ],
    ]);
    expect(recordCheckout.mock.calls).toMatchObject([
      [{ amount: "8.00", currency: "GBP" }],
      [{ amount: "15.00", currency: "GBP" }],
    ]);
  } finally {
    fetchInvoice.mockRestore();
  }
});

it("reports the rejected signature shape without recording the signature or payload", async () => {
  const { NOWPaymentsProvider } = await import("./repository");
  const error = mock(logger.error).mockImplementation(() => undefined);
  const body = '{"private":"fixture-payload"}';
  const signature = "a".repeat(128);
  const result = await new NOWPaymentsProvider().verifyWebhook(
    body,
    signature,
    { ...logger, error },
    locale,
  );
  expect(result.success).toBe(false);
  expect(error.mock.calls).toEqual([
    [
      "NOWPayments webhook signature verification failed",
      { signatureShape: "sha512-hex", verificationFailure: "signature-mismatch" },
    ],
  ]);
});

it.each([
  { invoiceId: 7654321, sessionId: "7654321" },
  { invoiceId: undefined, sessionId: "1234567" },
])("normalizes numeric NOWPayments session IDs ($sessionId)", async ({
  invoiceId,
  sessionId,
}) => {
  const { NOWPaymentsProvider } = await import("./repository");
  const body = JSON.stringify({
    payment_id: 1234567,
    invoice_id: invoiceId,
    payment_status: "finished",
    order_id: "fixture_order",
    price_currency: "usd",
    price_amount: 5,
    fee: { payoutFee: 0.1, depositFee: 0.2 },
  }, null, 2);
  const canonical = JSON.stringify({
    fee: { depositFee: 0.2, payoutFee: 0.1 },
    invoice_id: invoiceId,
    order_id: "fixture_order",
    payment_id: 1234567,
    payment_status: "finished",
    price_amount: 5,
    price_currency: "usd",
  });
  const signature = createHmac("sha512", ipnSecret).update(canonical).digest("hex");

  const result = await new NOWPaymentsProvider().verifyWebhook(
    body,
    signature,
    logger,
    locale,
  );

  expect(result).toMatchObject({
    success: true,
    data: {
      id: "1234567_finished",
      data: { id: sessionId, metadata: { paymentId: "1234567" } },
    },
  });

  const rawBodySignature = createHmac("sha512", ipnSecret).update(body).digest("hex");
  expect(
    (await new NOWPaymentsProvider().verifyWebhook(body, rawBodySignature, logger, locale)).success,
  ).toBe(false);
});

const signedBody = (payload: Record<string, string | number>): { body: string; signature: string } => {
  const sorted = Object.fromEntries(Object.entries(payload).toSorted(([a], [b]) => a.localeCompare(b)));
  const body = JSON.stringify(sorted);
  return { body, signature: createHmac("sha512", ipnSecret).update(body).digest("hex") };
};

it("carries invoice id, payment id, status and pay amounts of every verified status for persistence", async () => {
  const { NOWPaymentsProvider } = await import("./repository");
  for (const status of ["partially_paid", "failed", "expired"]) {
    const { body, signature } = signedBody({
      payment_id: 99,
      invoice_id: 4242,
      payment_status: status,
      order_id: "user1_order",
      price_currency: "usd",
      price_amount: 8,
      pay_currency: "btc",
      actually_paid: 0.0001,
    });
    const result = await new NOWPaymentsProvider().verifyWebhook(body, signature, logger, locale);
    expect(result).toMatchObject({
      success: true,
      data: {
        id: `99_${status}`,
        data: {
          id: "4242",
          checkoutSessionId: "4242",
          metadata: {
            invoiceId: "4242",
            paymentId: "99",
            paymentStatus: status,
            payCurrency: "btc",
            actuallyPaid: "0.0001",
          },
        },
      },
    });
  }
});

const apiPayment = {
  payment_id: 99,
  invoice_id: 4242,
  payment_status: "finished",
  order_id: "user1_order",
  price_currency: "usd",
  price_amount: 8,
  pay_currency: "btc",
  actually_paid: 0.0002,
  pay_address: "bc1fixture",
};

it("maps a payment fetched from the API to the same event as the IPN", async () => {
  const { NOWPaymentsProvider } = await import("./repository");
  const realFetch = globalThis.fetch;
  globalThis.fetch = mock(async () => Response.json(apiPayment)) as unknown as typeof fetch;
  try {
    const provider = new NOWPaymentsProvider();
    const fetched = await provider.fetchPaymentEvent("99", "4242", logger, locale);
    const { body, signature } = signedBody({
      payment_id: 99,
      invoice_id: 4242,
      payment_status: "finished",
      order_id: "user1_order",
      price_currency: "usd",
      price_amount: 8,
      pay_currency: "btc",
      actually_paid: 0.0002,
    });
    const ipn = await provider.verifyWebhook(body, signature, logger, locale);
    expect(fetched.success && ipn.success).toBe(true);
    if (fetched.success && ipn.success) {
      expect(fetched.data.event).toEqual(ipn.data);
      expect(fetched.data.event.type).toBe("checkout.session.completed");
    }

    // an API payment without invoice id falls back to the checkout's invoice
    globalThis.fetch = mock(async () =>
      Response.json({ ...apiPayment, invoice_id: undefined }),
    ) as unknown as typeof fetch;
    const noInvoice = await provider.fetchPaymentEvent("99", "4242", logger, locale);
    expect(noInvoice.success && noInvoice.data.event.data.metadata?.invoiceId).toBe("4242");

    // a payment of another invoice or id is refused
    globalThis.fetch = mock(async () =>
      Response.json({ ...apiPayment, invoice_id: 1 }),
    ) as unknown as typeof fetch;
    expect((await provider.fetchPaymentEvent("99", "4242", logger, locale)).success).toBe(false);
    expect((await provider.fetchPaymentEvent("98", "4242", logger, locale)).success).toBe(false);

    // API errors surface as failures
    globalThis.fetch = mock(async () => new Response("nope", { status: 404 })) as unknown as typeof fetch;
    expect((await provider.fetchPaymentEvent("99", "4242", logger, locale)).success).toBe(false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

it("keeps a missing payment at error level with payment and invoice context", async () => {
  const { NOWPaymentsProvider } = await import("./repository");
  const error = mock(logger.error).mockImplementation(() => undefined);
  const body = JSON.stringify({
    status: false,
    statusCode: 404,
    code: "NOT_FOUND",
    message: "Payment not found",
  });
  const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(body, { status: 404 }),
  );
  try {
    const result = await new NOWPaymentsProvider().fetchPaymentEvent(
      "99",
      "4242",
      { ...logger, error },
      locale,
    );
    expect(result).toMatchObject({
      success: false,
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
    expect(error.mock.calls).toEqual([
      [
        "NOWPayments payment status request failed",
        {
          paymentId: "99",
          expectedInvoiceId: "4242",
          apiUrl: "https://example.test",
          status: 404,
          error: body,
        },
      ],
    ]);
  } finally {
    fetchMock.mockRestore();
  }
});

it("records a checkout when NOWPayments omits optional invoice details", async () => {
  const { NOWPaymentsProvider } = await import("./repository");
  const fetchInvoice = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({
      id: "invoice-fixture",
      invoice_url: "https://example.test/checkout",
      price_amount: 5,
      token_id: null,
      pay_currency: null,
      partially_paid_url: null,
    }),
  );
  try {
    const result = await new NOWPaymentsProvider().createCheckoutSession(
      {
        userId: "user-fixture",
        productId: ProductIds.CREDIT_PACK,
        interval: "one_time",
        metadata: {},
        country: "GB",
        locale: "en-GB",
        successUrl: "https://example.test/success",
        cancelUrl: "https://example.test/cancel",
      },
      "user-fixture",
      logger,
      "",
      "en-GB",
    );
    expect(result).toMatchObject({
      success: true,
      data: { providerPriceId: "5" },
    });
    expect(recordCheckout).toHaveBeenLastCalledWith(
      expect.objectContaining({ providerSessionId: "invoice-fixture" }),
    );
  } finally {
    fetchInvoice.mockRestore();
  }
});

it("reconciles payments with string amounts and preserves the raw accounting fields", async () => {
  const { NOWPaymentsProvider } = await import("./repository");
  const paid = {
    ...apiPayment,
    pay_amount: "0.0002",
    outcome_amount: "8.00",
    outcome_currency: "usd",
  };
  const fetchPayment = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json(paid),
  );
  try {
    const result = await new NOWPaymentsProvider().fetchPaymentEvent(
      "99",
      "4242",
      logger,
      locale,
    );
    expect(result).toMatchObject({
      success: true,
      data: { event: { type: "checkout.session.completed" } },
    });
    if (result.success) {
      expect(result.data.body).toContain('"pay_amount":"0.0002"');
      expect(result.data.body).toContain('"outcome_amount":"8.00"');
    }
  } finally {
    fetchPayment.mockRestore();
  }
});

it("uses the provider plan interval when its unrelated fields are absent", async () => {
  const { NOWPaymentsProvider } = await import("./repository");
  const createdAt = "2026-01-01T00:00:00.000Z";
  const fetchSubscription = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      Response.json({
        id: 21,
        subscription_plan_id: 7,
        email: "customer@example.test",
        status: "ACTIVE",
        is_active: true,
        created_at: createdAt,
        updated_at: createdAt,
      }),
    )
    .mockResolvedValueOnce(Response.json({ interval_day: 7 }));
  try {
    expect(
      await new NOWPaymentsProvider().retrieveSubscription("21", logger, locale),
    ).toMatchObject({
      success: true,
      data: { currentPeriodEnd: Date.parse("2026-01-08T00:00:00.000Z") },
    });
  } finally {
    fetchSubscription.mockRestore();
  }
});
