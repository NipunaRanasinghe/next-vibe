/**
 * Payment database schema
 * Defines the database tables and schemas for payment-related data
 *
 * TAX_RECORD_RETENTION: payment transactions, refunds, disputes and invoices
 * (with their lines and receipts) are bookkeeping records (Buchungsbelege,
 * § 147 Abs. 1 Nr. 4 AO) and invoices (§ 14b Abs. 1 UStG). Both must be kept
 * for 8 years from the end of the calendar year they were created in (cut from
 * 10 years by the Viertes Buerokratieentlastungsgesetz, in force since
 * 2025-01-01; books and annual statements under § 147 Abs. 1 Nr. 1 AO stay at
 * 10 years). So deleting an account must NOT delete them: their `userId` is
 * `ON DELETE SET NULL`: deleting the account unlinks them (pseudonymised:
 * the person is no longer identifiable from these rows alone) and keeps them.
 * GDPR Art. 17(3)(b) allows keeping what the law requires. The rows hold no
 * contact data of the buyer: amounts, currency, dates, status, provider ids,
 * invoice numbers and technical checkout metadata (plan/subscription ids).
 * Invoice content is never edited after issue (GoBD: records must stay
 * unaltered); the buyer's details live at the payment provider and in the
 * issued invoice document itself, which the same retention rule covers.
 * Referral earnings and payout requests (src/referral/db.ts) follow the
 * same rule.
 */

import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Custom numeric type that returns numbers instead of strings
 * Used for monetary amounts in bill/estimate/invoice line tables
 */
const numericNumber = customType<{
  data: number;
  driverData: string;
}>({
  dataType() {
    return "numeric(12, 4)";
  },
  toDriver(value: number): string {
    return value.toString();
  },
  fromDriver(value: string): number {
    return Number(value);
  },
});
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { CurrenciesArr } from "next-vibe/core/i18n/core/config";
import { users } from "next-vibe/identity/user/db";
import type { z } from "zod";

import { companies } from "../companies/db";
import {
  BillStatus,
  BillStatusDB,
  CheckoutMode,
  CheckoutModeDB,
  DisputeStatusDB,
  EstimateStatus,
  EstimateStatusDB,
  InvoiceStatus,
  InvoiceStatusDB,
  PaymentMethodTypeDB,
  PaymentProvider,
  PaymentProviderDB,
  PaymentStatus,
  PaymentStatusDB,
  RefundStatus,
  RefundStatusDB,
} from "./enum";
import { stripeChargeIntent } from "./risk/provider-payload";

// Create currency enum from i18n config
const CurrencyDB = CurrenciesArr;

/**
 * Payment transactions table
 * Stores payment transaction records
 */
export const paymentTransactions = pgTable(
  "payment_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Null once the account is deleted: the record is kept (see TAX_RECORD_RETENTION). */
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    deletedUserRef: text("deleted_user_ref"),
    providerSessionId: text("provider_session_id"),
    providerPaymentIntentId: text("provider_payment_intent_id"),
    /**
     * Provider invoice this payment settled (Stripe `in_...`): the first
     * subscription invoice on checkout rows, the renewal invoice on renewal rows.
     * Unique: the idempotency key that lets concurrent invoice.paid /
     * invoice.payment_succeeded deliveries record a renewal exactly once.
     */
    providerInvoiceId: text("provider_invoice_id").unique(),
    amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
    currency: text("currency", { enum: CurrencyDB }).notNull(),
    status: text("status", { enum: PaymentStatusDB })
      .notNull()
      .default(PaymentStatus.PENDING),
    provider: text("provider", { enum: PaymentProviderDB })
      .notNull()
      .default(PaymentProvider.STRIPE),
    mode: text("mode", { enum: CheckoutModeDB })
      .notNull()
      .default(CheckoutMode.PAYMENT),
    metadata: jsonb("metadata"),
    /**
     * Why the latest charge attempt on this checkout failed: the provider's
     * normalized decline code (Whop `decline_code`, Stripe `decline_code` or
     * error `code`, e.g. "insufficient_funds") and its plain-words message.
     * Null while nothing failed; kept when a retry on the same checkout
     * succeeds later (declined first, then paid).
     */
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("payment_transactions_deleted_user_idx").on(table.deletedUserRef),
    index("payment_transactions_user_provider_idx").on(
      table.userId,
      table.provider,
    ),
    index("payment_transactions_provider_intent_idx").on(
      table.provider,
      table.providerPaymentIntentId,
    ),
  ],
);

/**
 * Payment methods table
 * Stores user payment methods
 */
export const paymentMethods = pgTable("payment_methods", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  providerPaymentMethodId: text("provider_payment_method_id").notNull(),
  type: text("type", { enum: PaymentMethodTypeDB }).notNull(),
  isDefault: boolean("is_default").notNull().default(false),
  last4: text("last4"),
  brand: text("brand"),
  expiryMonth: integer("expiry_month"),
  expiryYear: integer("expiry_year"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Payment webhooks table
 * Stores webhook events for audit and debugging
 */
export const paymentWebhooks = pgTable(
  "payment_webhooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerEventId: text("provider_event_id").notNull().unique(),
    eventType: text("event_type").notNull(),
    processed: boolean("processed").notNull().default(false),
    data: jsonb("data").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    processedAt: timestamp("processed_at"),
  },
  (table) => [
    index("payment_webhooks_stripe_charge_intent_idx")
      .on(stripeChargeIntent(table.data))
      .where(sql`${table.eventType} in ('charge.succeeded', 'charge.updated')`),
  ],
);

/**
 * Refund status enum
 */

/**
 * Invoice status enum
 */

/**
 * Dispute status enum
 */

/**
 * Payment refunds table
 * Stores refund records
 */
export const paymentRefunds = pgTable("payment_refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Null once the account is deleted: the record is kept (see TAX_RECORD_RETENTION). */
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  deletedUserRef: text("deleted_user_ref"),
  transactionId: uuid("transaction_id")
    .notNull()
    .references(() => paymentTransactions.id, { onDelete: "cascade" }),
  providerRefundId: text("provider_refund_id").notNull(),
  amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
  currency: text("currency", { enum: CurrencyDB }).notNull(),
  status: text("status", { enum: RefundStatusDB })
    .notNull()
    .default(RefundStatus.PENDING),
  reason: text("reason"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Payment invoices table
 * Stores invoice records
 */
export const paymentInvoices = pgTable("payment_invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Null once the account is deleted: the record is kept (see TAX_RECORD_RETENTION). */
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  deletedUserRef: text("deleted_user_ref"),
  companyId: uuid("company_id").references(() => companies.id, {
    onDelete: "set null",
  }),
  providerInvoiceId: text("provider_invoice_id").notNull(),
  invoiceNumber: text("invoice_number"),
  invoiceSequenceNumber: integer("invoice_sequence_number"),
  amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
  currency: text("currency", { enum: CurrencyDB }).notNull(),
  status: text("status", { enum: InvoiceStatusDB })
    .notNull()
    .default(InvoiceStatus.DRAFT),
  invoiceUrl: text("invoice_url"),
  invoicePdf: text("invoice_pdf"),
  /**
   * Invoice date (Rechnungsdatum) shown on the document, in lists and on the
   * e-invoice. A sale recorded from a provider payment is dated on the
   * payment day (company time zone); a manual invoice on the day it is issued.
   */
  invoiceDate: date("invoice_date", { mode: "string" })
    .notNull()
    .default(sql`CURRENT_DATE`),
  dueDate: timestamp("due_date"),
  paidAt: timestamp("paid_at"),
  callbackToken: text("callback_token").unique(),
  notes: text("notes"),
  journalEntryId: uuid("journal_entry_id"),
  /** Soft ref to contact_partners (the customer master). */
  partnerId: uuid("partner_id"),
  /** Soft ref to payment_terms: instalments and early-payment discount. */
  paymentTermsId: uuid("payment_terms_id"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Stores accepted manual receipt requests and their original responses.
 * Company invoices share a company scope. Legacy invoices use their own ID.
 */
export const paymentInvoiceReceipts = pgTable(
  "payment_invoice_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => paymentInvoices.id, { onDelete: "cascade" }),
    scopeId: uuid("scope_id").notNull(),
    isCompanyScope: boolean("is_company_scope").notNull(),
    receiptKey: text("receipt_key").notNull(),
    requestDigest: text("request_digest").notNull(),
    journalEntryId: uuid("journal_entry_id"),
    response: jsonb("response")
      .$type<{ success: true; message: null }>()
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    unique("uq_payment_invoice_receipt_scope_key").on(
      table.scopeId,
      table.isCompanyScope,
      table.receiptKey,
    ),
  ],
);

/** JSON value as stored in a jsonb column. */
type StoredJson = z.infer<ReturnType<typeof z.json>>;

/**
 * Idempotency keys of settlement requests that are not invoice receipts:
 * bill payments and advance applications (customer and supplier). A retry
 * with the same key and the same request returns the stored response
 * instead of booking again; the same key with another request is refused.
 * The digest covers the operation, the document and every amount field.
 */
export const paymentSettlementRequests = pgTable(
  "payment_settlement_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** Invoice or bill the request settled (soft reference). */
    documentId: uuid("document_id").notNull(),
    requestKey: text("request_key").notNull(),
    requestDigest: text("request_digest").notNull(),
    journalEntryId: uuid("journal_entry_id"),
    /** Response data of the first run, replayed on a retry. */
    response: jsonb("response").$type<StoredJson>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    unique("uq_payment_settlement_request_key").on(
      table.companyId,
      table.requestKey,
    ),
  ],
);

/**
 * Payment disputes table
 * Stores dispute/chargeback records
 */
export const paymentDisputes = pgTable("payment_disputes", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Null once the account is deleted: the record is kept (see TAX_RECORD_RETENTION). */
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  deletedUserRef: text("deleted_user_ref"),
  transactionId: uuid("transaction_id")
    .notNull()
    .references(() => paymentTransactions.id, { onDelete: "cascade" }),
  providerDisputeId: text("provider_dispute_id").notNull(),
  amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
  currency: text("currency", { enum: CurrencyDB }).notNull(),
  status: text("status", { enum: DisputeStatusDB }).notNull(),
  reason: text("reason"),
  evidenceDueBy: timestamp("evidence_due_by"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Create Zod schemas for validation
export const insertPaymentTransactionSchema =
  createInsertSchema(paymentTransactions);
export const selectPaymentTransactionSchema =
  createSelectSchema(paymentTransactions);

export const insertPaymentMethodSchema = createInsertSchema(paymentMethods);
export const selectPaymentMethodSchema = createSelectSchema(paymentMethods);

export const insertPaymentWebhookSchema = createInsertSchema(paymentWebhooks);
export const selectPaymentWebhookSchema = createSelectSchema(paymentWebhooks);

export const insertPaymentRefundSchema = createInsertSchema(paymentRefunds);
export const selectPaymentRefundSchema = createSelectSchema(paymentRefunds);

export const insertPaymentInvoiceSchema = createInsertSchema(paymentInvoices);
export const selectPaymentInvoiceSchema = createSelectSchema(paymentInvoices);

export const insertPaymentDisputeSchema = createInsertSchema(paymentDisputes);
export const selectPaymentDisputeSchema = createSelectSchema(paymentDisputes);

// Export types
export type PaymentTransaction = z.infer<typeof selectPaymentTransactionSchema>;
export type NewPaymentTransaction = z.infer<
  typeof insertPaymentTransactionSchema
>;

export type PaymentMethod = z.infer<typeof selectPaymentMethodSchema>;
export type NewPaymentMethod = z.infer<typeof insertPaymentMethodSchema>;

export type PaymentWebhook = z.infer<typeof selectPaymentWebhookSchema>;
export type NewPaymentWebhook = z.infer<typeof insertPaymentWebhookSchema>;

export type PaymentRefund = z.infer<typeof selectPaymentRefundSchema>;
export type NewPaymentRefund = z.infer<typeof insertPaymentRefundSchema>;

export type PaymentInvoice = z.infer<typeof selectPaymentInvoiceSchema>;
export type NewPaymentInvoice = z.infer<typeof insertPaymentInvoiceSchema>;

export type PaymentDispute = z.infer<typeof selectPaymentDisputeSchema>;
export type NewPaymentDispute = z.infer<typeof insertPaymentDisputeSchema>;

/**
 * Payment invoice lines table
 * Individual line items on an invoice
 */
export const paymentInvoiceLines = pgTable("payment_invoice_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => paymentInvoices.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  productId: uuid("product_id"),
  /** Revenue account credited for this line; null = the company default. Soft ref to account_nodes. */
  revenueAccountId: uuid("revenue_account_id"),
  /** Analytic dimension (project, department, cost centre) copied to the posted line. */
  dimensionId: uuid("dimension_id"),
  quantity: numericNumber("quantity").notNull().default(1),
  unitPrice: numericNumber("unit_price").notNull().default(0),
  taxRate: numericNumber("tax_rate").notNull().default(0),
  taxAmount: numericNumber("tax_amount").notNull().default(0),
  lineTotal: numericNumber("line_total").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * AP Bills table
 * Accounts Payable bills received from suppliers
 */
export const paymentBills = pgTable("payment_bills", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  supplierName: text("supplier_name").notNull(),
  supplierVatNumber: text("supplier_vat_number"),
  /** Soft ref to contact_partners (the supplier, isVendor). */
  vendorId: uuid("vendor_id"),
  /** Soft ref to purchase_orders when the bill matches a PO. */
  purchaseOrderId: uuid("purchase_order_id"),
  billNumber: text("bill_number"),
  billDate: timestamp("bill_date").notNull(),
  dueDate: timestamp("due_date"),
  currency: text("currency", { enum: CurrencyDB }).notNull().default("EUR"),
  status: text("status", { enum: BillStatusDB })
    .notNull()
    .default(BillStatus.DRAFT),
  subtotal: numericNumber("subtotal").notNull().default(0),
  taxAmount: numericNumber("tax_amount").notNull().default(0),
  total: numericNumber("total").notNull().default(0),
  notes: text("notes"),
  journalEntryId: uuid("journal_entry_id"),
  paidAt: timestamp("paid_at"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * AP Bill lines table
 * Individual line items on a bill
 */
export const paymentBillLines = pgTable("payment_bill_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  billId: uuid("bill_id")
    .notNull()
    .references(() => paymentBills.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  productId: uuid("product_id"),
  /** Soft ref to purchase_order_lines for 3-way matching. */
  purchaseOrderLineId: uuid("purchase_order_line_id"),
  expenseAccountId: uuid("expense_account_id"),
  /** Analytic dimension (project, department, cost centre) copied to the posted line. */
  dimensionId: uuid("dimension_id"),
  quantity: numericNumber("quantity").notNull().default(1),
  unitPrice: numericNumber("unit_price").notNull().default(0),
  taxRate: numericNumber("tax_rate").notNull().default(0),
  taxAmount: numericNumber("tax_amount").notNull().default(0),
  lineTotal: numericNumber("line_total").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Estimates table
 * Sales estimates / quotes sent to customers
 */
export const paymentEstimates = pgTable("payment_estimates", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id")
    .notNull()
    .references(() => companies.id, { onDelete: "cascade" }),
  estimateNumber: text("estimate_number").notNull(),
  status: text("status", { enum: EstimateStatusDB })
    .notNull()
    .default(EstimateStatus.DRAFT),
  customerId: uuid("customer_id"),
  /** Soft ref to contact_partners (the customer master). */
  partnerId: uuid("partner_id"),
  /** Soft ref to sales_pricelists used for this quote's lines. */
  pricelistId: uuid("pricelist_id"),
  customerEmail: text("customer_email"),
  customerName: text("customer_name"),
  currency: text("currency", { enum: CurrencyDB }).notNull().default("EUR"),
  validUntil: timestamp("valid_until"),
  title: text("title"),
  notes: text("notes"),
  terms: text("terms"),
  subtotal: numericNumber("subtotal").notNull().default(0),
  taxAmount: numericNumber("tax_amount").notNull().default(0),
  total: numericNumber("total").notNull().default(0),
  sentAt: timestamp("sent_at"),
  acceptedAt: timestamp("accepted_at"),
  declinedAt: timestamp("declined_at"),
  invoiceId: uuid("invoice_id"),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Estimate lines table
 * Individual line items on an estimate
 */
export const paymentEstimateLines = pgTable("payment_estimate_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  estimateId: uuid("estimate_id")
    .notNull()
    .references(() => paymentEstimates.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  productId: uuid("product_id"),
  quantity: numericNumber("quantity").notNull().default(1),
  unitPrice: numericNumber("unit_price").notNull().default(0),
  taxRate: numericNumber("tax_rate").notNull().default(0),
  taxAmount: numericNumber("tax_amount").notNull().default(0),
  lineTotal: numericNumber("line_total").notNull().default(0),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Per-company payment & billing settings:
 * Bank IBAN/BIC for PDF/QR/e-invoices, Stripe checkout binding, and recurring invoicing opt-in.
 */
export const companyPaymentSettings = pgTable("company_payment_settings", {
  companyId: uuid("company_id")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  bankAccountHolder: text("bank_account_holder"),
  bankIban: text("bank_iban"),
  bankBic: text("bank_bic"),
  stripeEnabled: boolean("stripe_enabled").notNull().default(false),
  stripeAccountLabel: text("stripe_account_label"),
  stripeClearingAccountId: uuid("stripe_clearing_account_id"),
  autoBookStripePayments: boolean("auto_book_stripe_payments")
    .notNull()
    .default(true),
  recurringInvoicesEnabled: boolean("recurring_invoices_enabled")
    .notNull()
    .default(false),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
    onDelete: "set null",
  }),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * Document email delivery audit log (invoices, credit notes, estimates).
 * Every send and resend through the platform mailer (hi@) is recorded here.
 */
export const documentEmailDeliveries = pgTable(
  "document_email_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").references(() => companies.id, {
      onDelete: "cascade",
    }),
    documentType: text("document_type", {
      enum: ["invoice", "credit_note", "estimate"],
    }).notNull(),
    documentId: uuid("document_id").notNull(),
    documentNumber: text("document_number").notNull(),
    recipientEmail: text("recipient_email").notNull(),
    senderEmail: text("sender_email").notNull(),
    subject: text("subject").notNull(),
    attachmentFilename: text("attachment_filename"),
    status: text("status", { enum: ["sent", "failed"] }).notNull(),
    messageId: text("message_id"),
    errorMessage: text("error_message"),
    isResend: boolean("is_resend").notNull().default(false),
    sentByUserId: uuid("sent_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_doc_email_deliveries_doc").on(
      table.documentType,
      table.documentId,
      table.sentAt,
    ),
    index("idx_doc_email_deliveries_company").on(table.companyId, table.sentAt),
  ],
);

/**
 * Recurring invoice schedules per company.
 * Disabled by default until enabled both at company and schedule level.
 */
export const recurringInvoiceSchedules = pgTable(
  "recurring_invoice_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    customerId: uuid("customer_id"),
    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email"),
    frequency: text("frequency", {
      enum: ["MONTHLY", "QUARTERLY", "YEARLY"],
    }).notNull(),
    nextRunDate: date("next_run_date").notNull(),
    endDate: date("end_date"),
    dueDays: integer("due_days").notNull().default(14),
    currency: text("currency", { enum: CurrencyDB }).notNull().default("EUR"),
    notes: text("notes"),
    lineTemplates: jsonb("line_templates")
      .$type<
        Array<{
          description: string;
          quantity: number;
          unitPrice: number;
          taxRate: number;
          productId?: string | null;
        }>
      >()
      .notNull(),
    isEnabled: boolean("is_enabled").notNull().default(false),
    autoIssue: boolean("auto_issue").notNull().default(true),
    autoSendEmail: boolean("auto_send_email").notNull().default(false),
    lastRunAt: timestamp("last_run_at"),
    lastInvoiceId: uuid("last_invoice_id"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("idx_recurring_schedules_company").on(table.companyId),
    index("idx_recurring_schedules_due").on(table.isEnabled, table.nextRunDate),
  ],
);

// Zod schemas for new tables
export const insertPaymentInvoiceLineSchema =
  createInsertSchema(paymentInvoiceLines);
export const selectPaymentInvoiceLineSchema =
  createSelectSchema(paymentInvoiceLines);

export const insertPaymentBillSchema = createInsertSchema(paymentBills);
export const selectPaymentBillSchema = createSelectSchema(paymentBills);

export const insertPaymentBillLineSchema = createInsertSchema(paymentBillLines);
export const selectPaymentBillLineSchema = createSelectSchema(paymentBillLines);

export const insertPaymentEstimateSchema = createInsertSchema(paymentEstimates);
export const selectPaymentEstimateSchema = createSelectSchema(paymentEstimates);

export const insertPaymentEstimateLineSchema =
  createInsertSchema(paymentEstimateLines);
export const selectPaymentEstimateLineSchema =
  createSelectSchema(paymentEstimateLines);

// Types for new tables
export type PaymentInvoiceLine = z.infer<typeof selectPaymentInvoiceLineSchema>;
export type NewPaymentInvoiceLine = z.infer<
  typeof insertPaymentInvoiceLineSchema
>;

export type PaymentBill = z.infer<typeof selectPaymentBillSchema>;
export type NewPaymentBill = z.infer<typeof insertPaymentBillSchema>;

export type PaymentBillLine = z.infer<typeof selectPaymentBillLineSchema>;
export type NewPaymentBillLine = z.infer<typeof insertPaymentBillLineSchema>;

export type PaymentEstimate = z.infer<typeof selectPaymentEstimateSchema>;
export type NewPaymentEstimate = z.infer<typeof insertPaymentEstimateSchema>;

export type PaymentEstimateLine = z.infer<
  typeof selectPaymentEstimateLineSchema
>;
export type NewPaymentEstimateLine = z.infer<
  typeof insertPaymentEstimateLineSchema
>;
