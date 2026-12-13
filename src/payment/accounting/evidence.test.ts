import { expect, it, mock } from "bun:test";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { PaymentProvider } from "../enum";
import { readStripeInvoiceLink } from "./stripe-links";
import {
  merchantCredentialId,
  mergeHistoricalAccountingEvidence,
  readVerifiedAccountingEvidence,
  readVerifiedWhopRefundScope,
  readVerifiedWhopSaleScope,
  type WhopMerchantEvidence,
} from "./evidence";

const date = "2026-11-25T12:00:00.000Z";
it("keeps Stripe invoice tax evidence when two deliveries describe the same refund", () => {
  const refund = {
    provider: PaymentProvider.STRIPE,
    merchantId: "live:acct_fixture",
    sourceKind: "refund",
    currency: "EUR",
    externalId: "re_fixture",
    paymentIntentId: "pi_fixture",
    grossMinor: 119,
    sourceDate: new Date(date),
  } satisfies Parameters<typeof mergeHistoricalAccountingEvidence>[0];
  const creditNote = {
    ...refund,
    invoiceReference: "in_fixture",
    taxMinor: 19,
  };
  expect(mergeHistoricalAccountingEvidence(refund, creditNote)).toEqual(
    creditNote,
  );
  expect(mergeHistoricalAccountingEvidence(creditNote, refund)).toEqual(
    creditNote,
  );
  expect(
    mergeHistoricalAccountingEvidence(creditNote, {
      ...refund,
      grossMinor: 120,
    }),
  ).toBeNull();
  expect(
    mergeHistoricalAccountingEvidence(creditNote, {
      ...creditNote,
      taxMinor: 18,
    }),
  ).toBeNull();
});

const nowPayment = {
  payment_status: "finished",
  invoice_id: "local-invoice",
  payment_id: "external-payment",
  updated_at: date,
  price_currency: "eur",
  pay_currency: "eur",
  outcome_currency: "eur",
  price_amount: "12.34",
  actually_paid: "12.34",
  outcome_amount: "12.02",
};

it("retains native NOWPayments amounts with an explicit credential identity and absent tax and fee", () => {
  const merchant = merchantCredentialId("fixture-one");
  expect(merchant).not.toEqual(merchantCredentialId("fixture-two"));
  expect(
    readVerifiedAccountingEvidence(
      JSON.stringify(nowPayment),
      PaymentProvider.NOWPAYMENTS,
      merchant,
      "offer-fixture",
    ),
  ).toMatchObject({
    provider: PaymentProvider.NOWPAYMENTS,
    merchantId: merchant,
    currency: "EUR",
    grossMinor: 1234,
    sourceKind: "sale",
    externalId: "external-payment",
    sourceDate: new Date(date),
  });
  const read = (body: typeof nowPayment) =>
    readVerifiedAccountingEvidence(
      JSON.stringify(body),
      PaymentProvider.NOWPAYMENTS,
      merchant,
      "offer-fixture",
    );
  expect(read(nowPayment)?.feeMinor).toBeUndefined();
  expect(read(nowPayment)?.taxMinor).toBeUndefined();
  expect(read({ ...nowPayment, actually_paid: "12.33" })).toBeUndefined();
  expect(read({ ...nowPayment, outcome_currency: "usdt" })).toBeUndefined();
  expect(read({ ...nowPayment, price_amount: "12.342" })).toBeUndefined();
  expect(read({ ...nowPayment, payment_status: "waiting" })).toBeUndefined();
});

const whopMoney = (
  amount: string,
  currency = "usd",
): {
  amount: string;
  currency: string;
  decimals: number;
} => ({ amount, currency, decimals: 2 });
const whopSale = {
  id: "pay_fixture",
  account_id: "biz_fixture",
  status: "paid",
  substatus: "succeeded",
  billing_reason: "one_time",
  variant_id: "plan_fixture",
  checkout_configuration_id: "ch_fixture",
  currency: "usd",
  paid_at: date,
  subtotal: whopMoney("6.00"),
  total: whopMoney("6.00"),
  tax_amount: null,
  amount_after_fees: whopMoney("6.00"),
};
const whopSaleBody = (data: z.infer<ReturnType<typeof z.json>>): string =>
  JSON.stringify({
    id: "msg_fixture",
    type: "payment.succeeded",
    account_id: "biz_fixture",
    data,
  });
const whopRefundBody = JSON.stringify({
  id: "msg_refund_fixture",
  type: "refund.updated",
  company_id: "biz_fixture",
  data: {
    id: "rf_fixture",
    status: "succeeded",
    payment_id: "pay_fixture",
    amount: whopMoney("6.00"),
    created_at: date,
  },
});

it("confirms Whop consideration from signed account proceeds and keeps buyer tax out of accounting evidence", () => {
  const read = (body: string) =>
    readVerifiedAccountingEvidence(body, PaymentProvider.WHOP, "sandbox");
  const evidence = read(whopSaleBody(whopSale));
  expect(evidence).toMatchObject({
    provider: PaymentProvider.WHOP,
    merchantId: "sandbox:biz_fixture",
    sourceKind: "sale",
    externalId: "pay_fixture",
    paymentIntentId: "pay_fixture",
    checkoutId: "ch_fixture",
    offerId: "plan_fixture",
    currency: "USD",
    grossMinor: 600,
    sourceDate: new Date(date),
  });
  expect(evidence?.taxMinor).toBeUndefined();
  expect(
    read(whopSaleBody({ ...whopSale, account_id: "biz_other" })),
  ).toBeUndefined();
  expect(
    read(whopSaleBody({ ...whopSale, tax_amount: whopMoney("1.00") })),
  ).toBeUndefined();
  expect(
    read(whopSaleBody({ ...whopSale, amount_after_fees: whopMoney("5.51") })),
  ).toBeUndefined();
  expect(
    read(whopSaleBody({ ...whopSale, subtotal: whopMoney("6.00", "eur") })),
  ).toBeUndefined();
  expect(
    read(whopSaleBody({ ...whopSale, amount_after_fees: null })),
  ).toBeUndefined();
  expect(read(whopSaleBody({ ...whopSale, status: "open" }))).toBeUndefined();
  expect(read("invalid JSON")).toBeUndefined();
});

it("requires a separate matched Whop merchant debit for each refund", () => {
  const merchant: WhopMerchantEvidence = {
    accountId: "biz_fixture",
    paymentId: "pay_fixture",
    refundId: "rf_fixture",
    currency: "USD",
    considerationMinor: 450,
    sourceDate: new Date(date),
  };
  expect(
    readVerifiedAccountingEvidence(
      whopRefundBody,
      PaymentProvider.WHOP,
      "production",
    ),
  ).toBeUndefined();
  const read = (verified: typeof merchant) =>
    readVerifiedAccountingEvidence(
      whopRefundBody,
      PaymentProvider.WHOP,
      "production",
      undefined,
      verified,
    );
  expect(read(merchant)).toMatchObject({
    merchantId: "production:biz_fixture",
    sourceKind: "refund",
    externalId: "rf_fixture",
    paymentIntentId: "pay_fixture",
    grossMinor: 450,
  });
  expect(read({ ...merchant, refundId: "rf_other" })).toBeUndefined();
  expect(read({ ...merchant, accountId: "biz_other" })).toBeUndefined();
  expect(read({ ...merchant, considerationMinor: 601 })).toBeUndefined();
  expect(read({ ...merchant, sourceDate: new Date(0) })).toBeUndefined();

  // Whop's ledger posts in whole seconds: a debit in the same second as a
  // refund requested at .157 is not earlier than the request.
  const msBody = JSON.stringify({
    ...JSON.parse(whopRefundBody),
    data: {
      ...JSON.parse(whopRefundBody).data,
      provider_created_at: "2026-11-25T12:00:00.157Z",
    },
  });
  const readMs = (sourceDate: Date) =>
    readVerifiedAccountingEvidence(
      msBody,
      PaymentProvider.WHOP,
      "production",
      undefined,
      { ...merchant, sourceDate },
    );
  expect(readMs(new Date("2026-11-25T12:00:00.000Z"))).toMatchObject({
    externalId: "rf_fixture",
  });
  expect(readMs(new Date("2026-11-25T11:59:59.000Z"))).toBeUndefined();
});

it("requires complete exact Whop merchant ledger activity and independently classifies processing fees", async () => {
  const motion = {
    currency: { code: "usd", precision: "100000000" },
    payment_id: "pay_fixture",
    posted_at: date,
  };
  const gross = {
    ...motion,
    id: "line_fee_sale",
    amount: "600000000",
    line_type: "payment_gross",
  };
  const fee = {
    ...motion,
    id: "line_fee",
    amount: "-49000000",
    line_type: "whop_processing_fee",
  };
  const warn = mock<EndpointLogger["warn"]>();
  const error = mock<EndpointLogger["error"]>();
  mock.module("next-vibe/logger/server", () => ({
    createEndpointLogger: () => ({ warn, error }),
  }));
  const remoteRequestId = "fixture-whop-request";
  let ledger = { data: [gross, fee], page_info: { has_next_page: false } };
  mock.module("../providers/whop/api", () => ({
    whopRequest: async ({ schema }: { schema: z.ZodType }) => {
      const parsed = schema.safeParse(ledger);
      return parsed.success
        ? { ok: true, data: parsed.data, remoteRequestId }
        : { ok: false, status: 200, remoteRequestId };
    },
  }));
  const { readWhopRefundDebit, readWhopSaleCredit } =
    await import("../providers/whop/accounting");
  const scope = readVerifiedWhopSaleScope(
    whopSaleBody({
      ...whopSale,
      amount_after_fees: whopMoney("5.51"),
    }),
  );
  expect(scope).toBeDefined();
  if (!scope) return;
  expect(await readWhopSaleCredit(scope)).toMatchObject({
    merchant: { considerationMinor: 600, currency: "USD" },
    fees: [{ id: "line_fee", minor: 49 }],
  });
  expect(warn).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  ledger = { ...ledger, data: [] };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();
  expect(warn).toHaveBeenLastCalledWith(
    "Whop sale ledger did not corroborate the verified payment",
    { reason: "grossMissing", remoteRequestId },
  );
  ledger = { ...ledger, data: [gross] };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();
  expect(warn).toHaveBeenLastCalledWith(
    "Whop sale ledger did not corroborate the verified payment",
    { reason: "feesDoNotReconcile", remoteRequestId },
  );
  ledger = { ...ledger, page_info: { has_next_page: true } };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();
  expect(error).toHaveBeenLastCalledWith("Whop sale ledger lookup failed", {
    status: 200,
    reason: "invalidLedgerResponse",
    remoteRequestId,
  });
  ledger = {
    data: [gross, { ...fee, amount: "-49000001" }],
    page_info: { has_next_page: false },
  };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();
  ledger = {
    ...ledger,
    data: [gross, { ...fee, line_type: "sales_tax_collected" }],
  };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();

  const refund = readVerifiedWhopRefundScope(whopRefundBody);
  expect(refund).toBeDefined();
  if (!refund) return;
  const debit = {
    ...motion,
    id: "line_refund",
    amount: "-600000000",
    line_type: "payment_refund",
    source: { id: "rf_fixture" },
  };
  const later = { ...debit, posted_at: "2026-11-26T12:00:00.000Z" };
  ledger = { ...ledger, data: [gross, fee, later] };
  expect(await readWhopSaleCredit(scope)).toMatchObject({
    merchant: { considerationMinor: 600 },
    fees: [{ id: "line_fee", minor: 49 }],
  });
  const dispute = {
    ...later,
    id: "line_dispute",
    line_type: "payment_dispute",
    source: { id: "dspt_fixture" },
  };
  ledger = { ...ledger, data: [gross, fee, dispute] };
  expect(await readWhopSaleCredit(scope)).toMatchObject({
    merchant: { considerationMinor: 600 },
  });
  ledger = { ...ledger, data: [gross, fee, debit] };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();
  const wrongPayment = { ...later, payment_id: "pay_other" };
  ledger = { ...ledger, data: [gross, fee, wrongPayment] };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();
  const unknownCorrection = { ...later, line_type: "payment_gross_reversal" };
  ledger = { ...ledger, data: [gross, fee, unknownCorrection] };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();
  ledger = { ...ledger, data: [debit] };
  expect(await readWhopRefundDebit(refund)).toMatchObject({
    refundId: "rf_fixture",
    considerationMinor: 600,
  });
  const unrelatedDebit = { ...debit, source: { id: "rf_other" } };
  ledger = { ...ledger, data: [unrelatedDebit] };
  expect(await readWhopRefundDebit(refund)).toBeUndefined();

  // Issuer (Ethoca) alert: Whop auto-refunds and charges an alert fee that
  // can exceed the sale. The sale still reconciles, the refund still
  // verifies, and the fee is read as its own post-sale fee.
  const { readWhopPostSaleFees } = await import("../providers/whop/accounting");
  const alertFee = {
    ...later,
    id: "line_alert",
    amount: "-2684000000",
    line_type: "dispute_alert_fee",
    source: { id: scope.paymentId },
  };
  ledger = { ...ledger, data: [gross, fee, later, alertFee] };
  expect(await readWhopSaleCredit(scope)).toMatchObject({
    merchant: { considerationMinor: 600 },
    fees: [{ id: "line_fee", minor: 49 }],
  });
  expect(await readWhopRefundDebit(refund)).toMatchObject({
    refundId: "rf_fixture",
    considerationMinor: 600,
  });
  expect(
    await readWhopPostSaleFees({
      accountId: scope.accountId,
      paymentId: scope.paymentId,
      currency: scope.currency,
    }),
  ).toEqual([
    {
      id: "line_alert",
      minor: 2684,
      sourceDate: new Date(later.posted_at),
    },
  ]);
  const alertBeforeSale = { ...alertFee, posted_at: motion.posted_at };
  ledger = { ...ledger, data: [gross, fee, alertBeforeSale] };
  expect(await readWhopSaleCredit(scope)).toBeUndefined();
});

it("retains Stripe's verified settlement amounts across presentment currencies", async () => {
  const charge = {
    id: "ch_fixture",
    paid: true,
    captured: true,
    amount_captured: 1234,
    currency: "usd",
    payment_intent: "pi_fixture",
  };
  const balance = {
    id: "txn_fixture",
    source: "ch_fixture",
    reporting_category: "charge",
    currency: "eur",
    amount: 1144,
    fee: 52,
    net: 1092,
    created: 1795608000,
  };
  const body = (entry: typeof balance | string): string =>
    JSON.stringify({
      livemode: true,
      account: "acct_fixture",
      type: "charge.updated",
      created: 1795608000,
      data: { object: { ...charge, balance_transaction: entry } },
    });
  const read = (entry: typeof balance) =>
    readVerifiedAccountingEvidence(
      body(entry),
      PaymentProvider.STRIPE,
      "fixture",
    );
  expect(read(balance)).toMatchObject({
    merchantId: "live:acct_fixture",
    sourceKind: "fee",
    externalId: "txn_fixture",
    paymentIntentId: "pi_fixture",
    currency: "EUR",
    grossMinor: 1144,
    feeMinor: 52,
  });
  expect(read({ ...balance, source: "ch_other" })).toBeUndefined();
  expect(read({ ...balance, reporting_category: "refund" })).toBeUndefined();
  expect(read({ ...balance, net: 1093 })).toBeUndefined();

  const retrieve = mock(async (): Promise<typeof balance> => balance);
  mock.module("../providers/stripe/repository", () => ({
    StripeProvider: {
      getStripe: () => ({ balanceTransactions: { retrieve } }),
    },
  }));
  const { readStripeProcessorFeeEvidence } = await import("./stripe-fee");
  expect(
    await readStripeProcessorFeeEvidence(body("txn_fixture"), "fixture"),
  ).toEqual(read(balance));
  expect(retrieve).toHaveBeenCalledWith(
    "txn_fixture",
    {},
    { stripeAccount: "acct_fixture" },
  );
});

it("uses a signed Stripe account and keeps paid, refund and fee identities separate", () => {
  const read = (
    type: string,
    object: Record<
      string,
      string | number | boolean | { [key: string]: string | number }
    >,
  ) =>
    readVerifiedAccountingEvidence(
      JSON.stringify({
        livemode: false,
        account: "acct_fixture",
        type,
        created: 1795608000,
        data: { object },
      }),
      PaymentProvider.STRIPE,
      "different-platform",
    );
  expect(
    read("checkout.session.completed", {
      id: "cs_test_fixture",
      mode: "payment",
      payment_status: "paid",
      currency: "eur",
      payment_intent: "pi_fixture",
      amount_total: 1234,
      total_details: { amount_tax: 234 },
      metadata: { providerPriceId: "price_fixture" },
    }),
  ).toMatchObject({
    merchantId: "test:acct_fixture",
    sourceKind: "sale",
    externalId: "pi_fixture",
    taxMinor: 234,
  });
  expect(
    read("refund.updated", {
      id: "re_fixture",
      status: "succeeded",
      amount: 1234,
      currency: "eur",
      payment_intent: "pi_fixture",
      created: 1795608000,
    }),
  ).toMatchObject({
    sourceKind: "refund",
    externalId: "re_fixture",
    paymentIntentId: "pi_fixture",
  });
  expect(
    read("charge.succeeded", {
      paid: true,
      captured: true,
      amount_captured: 1234,
      currency: "eur",
      payment_intent: "pi_fixture",
      balance_transaction: {
        id: "txn_fixture",
        fee: 52,
        net: 1182,
        amount: 1234,
        currency: "eur",
        created: 1795608000,
      },
    }),
  ).toMatchObject({
    sourceKind: "fee",
    externalId: "txn_fixture",
    feeMinor: 52,
  });
  expect(
    read("charge.succeeded", {
      paid: true,
      captured: true,
      amount_captured: 1234,
      currency: "eur",
      payment_intent: "pi_fixture",
      balance_transaction: {
        id: "txn_bad",
        fee: 52,
        net: 1182,
        amount: 1234,
        currency: "usd",
        created: 1795608000,
      },
    }),
  ).toBeUndefined();
});

it("accepts explicit native tax only for a fully allocated signed credit note", () => {
  const note = {
    status: "issued",
    invoice: "in_fixture",
    currency: "eur",
    amount: 600,
    total: 600,
    pre_payment_amount: 0,
    post_payment_amount: 600,
    out_of_band_amount: null,
    customer_balance_transaction: null,
    total_taxes: [{ amount: 100 }],
    refunds: [
      {
        type: "refund",
        amount_refunded: 600,
        refund: {
          id: "re_fixture",
          currency: "eur",
          status: "succeeded",
          amount: 600,
          created: 1795608000,
          payment_intent: "pi_fixture",
        },
      },
    ],
  };
  const read = (object: typeof note) =>
    readVerifiedAccountingEvidence(
      JSON.stringify({
        livemode: false,
        account: "acct_fixture",
        type: "credit_note.created",
        created: 1795608000,
        data: { object },
      }),
      PaymentProvider.STRIPE,
      "different-platform",
    );
  expect(read(note)).toMatchObject({
    sourceKind: "refund",
    externalId: "re_fixture",
    invoiceReference: "in_fixture",
    grossMinor: 600,
    taxMinor: 100,
  });
  expect(
    read({ ...note, out_of_band_amount: null, post_payment_amount: 700 }),
  ).toBeUndefined();
  expect(read({ ...note, total_taxes: [{ amount: 601 }] })).toBeUndefined();
});

it("links a paid Stripe subscription invoice only through its verified live delivery", () => {
  const event = {
    id: "evt_Checkout1",
    account: "acct_Account1",
    livemode: true,
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_live_Checkout1",
        invoice: "in_Invoice1",
        mode: "subscription",
        payment_status: "paid",
        amount_total: 800,
        currency: "usd",
      },
    },
  };
  expect(readStripeInvoiceLink(event, event.id, "fixture")).toEqual({
    merchantId: "live:acct_Account1",
    invoiceId: "in_Invoice1",
    currency: "USD",
    grossMinor: 800,
    checkoutId: "cs_live_Checkout1",
  });
  expect(readStripeInvoiceLink(event, "evt_Wrong", "fixture")).toBeUndefined();
  expect(
    readStripeInvoiceLink({ ...event, livemode: false }, event.id, "fixture"),
  ).toBeUndefined();
});

it("values a completed crypto payment in its invoiced fiat without treating crypto as fees", () => {
  const receive = (payload: Record<string, string | number>) =>
    readVerifiedAccountingEvidence(
      JSON.stringify({
        payment_id: 12345,
        invoice_id: 97865,
        payment_status: "finished",
        price_currency: "usd",
        price_amount: "8.00",
        pay_currency: "xmr",
        pay_amount: 0.00047333,
        actually_paid: 0.00047333,
        outcome_currency: "usdttrc20",
        outcome_amount: 7.012345,
        ...payload,
      }),
      PaymentProvider.NOWPAYMENTS,
      "merchant",
      "subscription",
      undefined,
      new Date(date),
    );
  expect(receive({})).toMatchObject({
    sourceKind: "sale",
    externalId: "12345",
    checkoutId: "97865",
    currency: "USD",
    grossMinor: 800,
    sourceDate: new Date(date),
  });
  expect(receive({})?.feeMinor).toBeUndefined();
  expect(receive({ actually_paid: 0.0004 })).toBeUndefined();
  expect(receive({ outcome_amount: 0 })).toBeUndefined();
  expect(receive({ price_amount: "8.001" })).toBeUndefined();
});

it("uses the provider's legacy Whop refund amount and initiation timestamp", () => {
  const body = JSON.stringify({
    id: "msg_legacy",
    type: "refund.updated",
    account_id: "biz_fixture",
    data: {
      id: "rf_fixture",
      status: "succeeded",
      payment: { id: "pay_fixture" },
      amount: 8,
      currency: "usd",
      created_at: "2026-11-26T12:00:00.000Z",
      provider_created_at: date,
    },
  });
  expect(readVerifiedWhopRefundScope(body)).toMatchObject({
    currency: "USD",
    refundedMinor: 800,
    requestedAt: new Date(date),
  });
});

it("accepts a final Stripe chargeback only with a matching withdrawn balance", () => {
  const read = (status: string, balanceAmount: number) =>
    readVerifiedAccountingEvidence(
      JSON.stringify({
        livemode: true,
        type: "charge.dispute.closed",
        created: 1795608000,
        data: {
          object: {
            id: "dp_Fixture",
            status,
            payment_intent: "pi_Fixture",
            amount: 800,
            currency: "usd",
            balance_transactions: [{ amount: balanceAmount, currency: "usd" }],
          },
        },
      }),
      PaymentProvider.STRIPE,
      "fixture",
    );
  expect(read("lost", -800)).toMatchObject({
    sourceKind: "chargeback",
    grossMinor: 800,
    externalId: "dp_Fixture",
  });
  expect(read("won", -800)).toBeUndefined();
  expect(read("lost", -790)).toBeUndefined();
});
