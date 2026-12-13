/**
 * Automated Invoice Dunning / Payment Reminders Engine
 *
 * Pure policy evaluation & date-stage selection plus transactional,
 * idempotent runner using `lockLedgerCompany` and unique `delivery_key`
 * (`${companyId}:${invoiceId}:${stage}`).
 *
 * Safe opt-in: strictly skips any company whose company default policy
 * (`customer_email IS NULL`) does not exist or has `enabled = false`.
 */

import "server-only";

import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { coreEnv } from "next-vibe/core/env";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { ReactElement } from "react";
import { z } from "zod";

import { lockLedgerCompany } from "@/chart-of-accounts/shared/ledger-write";
import { companies } from "@/companies/db";
import { getInvoiceOpenBalanceParts } from "@/finance/document-balance";
import { CampaignType } from "@/messenger/accounts/enum";
import { EmailSendingRepository } from "@/messenger/providers/email/smtp-client/email-sending/repository";
import { systemMailboxEnv } from "@/messenger/system-mailbox/env";
import { companyPaymentSettings, paymentInvoices } from "@/payment/db";
import { InvoiceStatus } from "@/payment/enum";
import { buildInvoiceViewUrl } from "@/payment/invoice/token";
import {
  openInstalments,
  readStoredSchedule,
} from "@/payment/payment-terms/schedule";
import {
  type DocumentMetadata,
  readLegalSnapshot,
} from "@/tax/compliance/legal-snapshot";

import {
  paymentInvoiceReminderDeliveries,
  type PaymentInvoiceReminderHold,
  paymentInvoiceReminderHolds,
  paymentInvoiceReminderPolicies,
  type PaymentInvoiceReminderPolicy,
  REMINDER_STAGES,
  type ReminderDeliveryStatus,
  type ReminderStage,
  type ReminderStopReason,
} from "./db";
import { buildInvoiceReminderEmail } from "./email";
import { scopedTranslation } from "./i18n";

const invoiceMetaSchema = z
  .object({
    customerId: z.uuid().optional(),
    customerName: z.string().optional(),
    customerEmail: z.string().optional(),
    publicToken: z.string().optional(),
  })
  .loose();

const emailValidator = z.email();

export interface EffectiveReminderPolicy {
  enabled: boolean;
  excluded: boolean;
  preDueDays: number | null;
  stage1Days: number;
  stage2Days: number;
  stage3Days: number;
  customStage1Text: string | null;
  customStage2Text: string | null;
  customStage3Text: string | null;
}

export interface ReminderEmailTransportParams {
  toEmail: string;
  toName: string;
  subject: string;
  text: string;
  jsx: ReactElement;
  senderName: string;
  locale: CountryLanguage;
}

export type ReminderEmailTransport = (
  params: ReminderEmailTransportParams,
  logger: EndpointLogger,
) => Promise<ResponseType<{ messageId: string | null }>>;

export interface ReminderRunItem {
  companyId: string;
  invoiceId: string;
  invoiceNumber: string;
  recipientEmail: string | null;
  dueDate: string;
  daysOverdue: number;
  openAmount: string;
  currency: string;
  stage: ReminderStage;
  status: ReminderDeliveryStatus | "preview" | "skipped";
  stopReason: ReminderStopReason | null;
  attemptCount: number;
  paymentReference: string | null;
  paymentUrl: string | null;
  error: string | null;
}

export interface ReminderRunSummary {
  asOfDate: string;
  preview: boolean;
  processedCount: number;
  sentCount: number;
  previewCount: number;
  stoppedCount: number;
  failedCount: number;
  skippedCount: number;
  items: ReminderRunItem[];
}

export function normalizeCustomerEmail(
  email: string | null | undefined,
): string | null {
  const trimmed = email?.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }
  return emailValidator.safeParse(trimmed).success ? trimmed : null;
}

export function diffDaysUtc(asOfDateIso: string, dueDateIso: string): number {
  const [ay, am, ad] = asOfDateIso.split("-").map(Number);
  const [dy, dm, dd] = dueDateIso.split("-").map(Number);
  const asOfMs = Date.UTC(ay ?? 1970, (am ?? 1) - 1, ad ?? 1);
  const dueMs = Date.UTC(dy ?? 1970, (dm ?? 1) - 1, dd ?? 1);
  return Math.round((asOfMs - dueMs) / 86_400_000);
}

export function buildDeliveryKey(
  companyId: string,
  invoiceId: string,
  stage: ReminderStage,
): string {
  return `${companyId}:${invoiceId}:${stage}`;
}

const STAGE_RANKS: Record<ReminderStage, number> = {
  pre_due: 0,
  stage_1: 1,
  stage_2: 2,
  stage_3: 3,
};

export function stageRank(stage: ReminderStage): number {
  return STAGE_RANKS[stage];
}

export function nextStageAfter(stage: ReminderStage): ReminderStage | null {
  const idx = stageRank(stage);
  return REMINDER_STAGES[idx + 1] ?? null;
}

export function resolveEffectivePolicy(
  companyPolicy: Pick<
    PaymentInvoiceReminderPolicy,
    | "enabled"
    | "excluded"
    | "preDueDays"
    | "stage1Days"
    | "stage2Days"
    | "stage3Days"
    | "customStage1Text"
    | "customStage2Text"
    | "customStage3Text"
  >,
  customerOverride?: Pick<
    PaymentInvoiceReminderPolicy,
    | "enabled"
    | "excluded"
    | "preDueDays"
    | "stage1Days"
    | "stage2Days"
    | "stage3Days"
    | "customStage1Text"
    | "customStage2Text"
    | "customStage3Text"
  >,
): EffectiveReminderPolicy {
  if (!customerOverride) {
    return {
      enabled: companyPolicy.enabled,
      excluded: companyPolicy.excluded,
      preDueDays: companyPolicy.preDueDays,
      stage1Days: companyPolicy.stage1Days,
      stage2Days: companyPolicy.stage2Days,
      stage3Days: companyPolicy.stage3Days,
      customStage1Text: companyPolicy.customStage1Text,
      customStage2Text: companyPolicy.customStage2Text,
      customStage3Text: companyPolicy.customStage3Text,
    };
  }
  return {
    enabled: companyPolicy.enabled && customerOverride.enabled,
    excluded: companyPolicy.excluded || customerOverride.excluded,
    preDueDays: customerOverride.preDueDays ?? companyPolicy.preDueDays,
    stage1Days: customerOverride.stage1Days,
    stage2Days: customerOverride.stage2Days,
    stage3Days: customerOverride.stage3Days,
    customStage1Text:
      customerOverride.customStage1Text ?? companyPolicy.customStage1Text,
    customStage2Text:
      customerOverride.customStage2Text ?? companyPolicy.customStage2Text,
    customStage3Text:
      customerOverride.customStage3Text ?? companyPolicy.customStage3Text,
  };
}

/**
 * Selects the highest reminder stage eligible for `daysOverdue`.
 * Returns `null` when the invoice is not yet eligible for any stage.
 */
export function selectEligibleStage(
  daysOverdue: number,
  policy: Pick<
    EffectiveReminderPolicy,
    "preDueDays" | "stage1Days" | "stage2Days" | "stage3Days"
  >,
): ReminderStage | null {
  if (daysOverdue >= policy.stage3Days) {
    return "stage_3";
  }
  if (daysOverdue >= policy.stage2Days) {
    return "stage_2";
  }
  if (daysOverdue >= policy.stage1Days) {
    return "stage_1";
  }
  if (
    policy.preDueDays !== null &&
    policy.preDueDays > 0 &&
    daysOverdue >= -policy.preDueDays &&
    daysOverdue < 0
  ) {
    return "pre_due";
  }
  return null;
}

function customTextForStage(
  stage: ReminderStage,
  policy: EffectiveReminderPolicy,
): string {
  const customTexts: Record<ReminderStage, string | null | undefined> = {
    pre_due: null,
    stage_1: policy.customStage1Text,
    stage_2: policy.customStage2Text,
    stage_3: policy.customStage3Text,
  };
  return customTexts[stage]?.trim() ?? "";
}

export function extractInvoiceNumber(invoice: {
  invoiceNumber: string | null;
  invoiceSequenceNumber: number | null;
  providerInvoiceId: string;
}): string {
  const explicit = invoice.invoiceNumber?.trim();
  if (explicit) {
    return explicit;
  }
  if (invoice.invoiceSequenceNumber !== null) {
    return `INV-${invoice.invoiceSequenceNumber}`;
  }
  return invoice.providerInvoiceId;
}

export function buildVariableSymbol(invoiceNumber: string): string {
  return invoiceNumber.replaceAll(/\D+/gu, "").slice(0, 10);
}

export function resolveInvoicePaymentUrl(invoice: {
  id: string;
  invoiceUrl: string | null;
  status: string;
  metadata: DocumentMetadata;
}): string | null {
  const explicit = invoice.invoiceUrl?.trim();
  if (explicit) {
    return explicit;
  }
  const parsed = invoiceMetaSchema.safeParse(invoice.metadata ?? {});
  const publicToken = parsed.success
    ? parsed.data.publicToken?.trim()
    : undefined;
  if (publicToken) {
    const base = coreEnv.NEXT_PUBLIC_APP_URL.replace(/\/+$/u, "");
    return `${base}/invoice/${invoice.id}?token=${publicToken}`;
  }
  if (
    invoice.status === InvoiceStatus.OPEN ||
    invoice.status === InvoiceStatus.PAID
  ) {
    return buildInvoiceViewUrl(invoice.id);
  }
  return null;
}

export const defaultReminderEmailTransport: ReminderEmailTransport = async (
  params,
  logger,
) => {
  const res = await EmailSendingRepository.sendEmail(
    {
      jsx: params.jsx,
      text: params.text,
      subject: params.subject,
      toEmail: params.toEmail,
      toName: params.toName,
      locale: params.locale,
      senderName: params.senderName,
      campaignType: CampaignType.SYSTEM,
    },
    logger,
    params.locale,
  );
  if (!res.success) {
    return fail({
      message: res.message,
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }
  const theaAddress = systemMailboxEnv.THEA_MAIL_ADDRESS?.trim().toLowerCase();
  const senderAccountName = res.data.result.accountName;
  if (theaAddress && senderAccountName.toLowerCase().includes(theaAddress)) {
    return fail({
      message: scopedTranslation
        .scopedT(params.locale)
        .t("errors.forbidden.title"),
      errorType: ErrorResponseTypes.FORBIDDEN,
    });
  }
  return success({ messageId: res.data.result.messageId ?? null });
};

function holdReasonToStopReason(
  reason: PaymentInvoiceReminderHold["reason"],
): ReminderStopReason {
  if (reason === "disputed") {
    return "disputed";
  }
  return "excluded";
}

interface ExistingDeliveryLite {
  id: string;
  invoiceId: string;
  stage: ReminderStage;
  deliveryKey: string;
  status: ReminderDeliveryStatus;
  stopReason: ReminderStopReason | null;
  attemptCount: number;
}

async function recordStoppedDelivery(params: {
  companyId: string;
  invoiceId: string;
  stage: ReminderStage;
  stopReason: ReminderStopReason;
  recipientEmail: string | null;
  openAmount: string;
  currency: string;
  paymentReference: string | null;
  paymentUrl: string | null;
  asOfDate: string;
}): Promise<number> {
  const deliveryKey = buildDeliveryKey(
    params.companyId,
    params.invoiceId,
    params.stage,
  );
  return await db.transaction(async (tx) => {
    await lockLedgerCompany(tx, params.companyId);

    // Stop any pending/failed deliveries for this invoice so they are not retried.
    await tx
      .update(paymentInvoiceReminderDeliveries)
      .set({
        status: "stopped",
        stopReason: params.stopReason,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(paymentInvoiceReminderDeliveries.companyId, params.companyId),
          eq(paymentInvoiceReminderDeliveries.invoiceId, params.invoiceId),
          inArray(paymentInvoiceReminderDeliveries.status, [
            "pending",
            "failed",
          ]),
        ),
      );

    const [existing] = await tx
      .select()
      .from(paymentInvoiceReminderDeliveries)
      .where(eq(paymentInvoiceReminderDeliveries.deliveryKey, deliveryKey))
      .limit(1);

    if (existing) {
      if (existing.status === "sent") {
        return existing.attemptCount;
      }
      if (
        existing.status !== "stopped" ||
        existing.stopReason !== params.stopReason
      ) {
        await tx
          .update(paymentInvoiceReminderDeliveries)
          .set({
            status: "stopped",
            stopReason: params.stopReason,
            openAmount: params.openAmount,
            updatedAt: new Date(),
          })
          .where(eq(paymentInvoiceReminderDeliveries.id, existing.id));
      }
      return existing.attemptCount;
    }

    await tx
      .insert(paymentInvoiceReminderDeliveries)
      .values({
        companyId: params.companyId,
        invoiceId: params.invoiceId,
        stage: params.stage,
        deliveryKey,
        status: "stopped",
        stopReason: params.stopReason,
        recipientEmail: params.recipientEmail,
        openAmount: params.openAmount,
        currency: params.currency,
        paymentReference: params.paymentReference,
        paymentUrl: params.paymentUrl,
        attemptCount: 0,
        lastError: null,
        scheduledForDate: params.asOfDate,
        sentAt: null,
      })
      .onConflictDoNothing({
        target: paymentInvoiceReminderDeliveries.deliveryKey,
      });
    return 0;
  });
}

type ClaimOutcome =
  | {
      kind: "claimed";
      deliveryId: string;
      attemptCount: number;
      openAmount: string;
    }
  | { kind: "already_handled"; attemptCount: number }
  | { kind: "stopped"; stopReason: ReminderStopReason; attemptCount: number };

async function claimDeliveryUnderLock(params: {
  companyId: string;
  invoiceId: string;
  stage: ReminderStage;
  recipientEmail: string;
  currency: string;
  paymentReference: string;
  paymentUrl: string | null;
  asOfDate: string;
}): Promise<ClaimOutcome> {
  const deliveryKey = buildDeliveryKey(
    params.companyId,
    params.invoiceId,
    params.stage,
  );
  const targetRank = stageRank(params.stage);

  return await db.transaction(async (tx) => {
    await lockLedgerCompany(tx, params.companyId);

    const [invoice] = await tx
      .select({
        id: paymentInvoices.id,
        status: paymentInvoices.status,
        amount: paymentInvoices.amount,
        currency: paymentInvoices.currency,
      })
      .from(paymentInvoices)
      .where(
        and(
          eq(paymentInvoices.id, params.invoiceId),
          eq(paymentInvoices.companyId, params.companyId),
        ),
      )
      .limit(1);

    if (!invoice) {
      return { kind: "already_handled", attemptCount: 0 };
    }

    if (
      invoice.status === InvoiceStatus.VOID ||
      invoice.status === InvoiceStatus.UNCOLLECTIBLE
    ) {
      return { kind: "stopped", stopReason: "cancelled", attemptCount: 0 };
    }
    if (invoice.status === InvoiceStatus.PAID) {
      return { kind: "stopped", stopReason: "paid", attemptCount: 0 };
    }
    if (invoice.status !== InvoiceStatus.OPEN) {
      return { kind: "already_handled", attemptCount: 0 };
    }

    const parts = getInvoiceOpenBalanceParts(
      tx,
      params.companyId,
      invoice.currency,
    );
    const [bal] = await tx
      .select({ openAmount: parts.openAmount })
      .from(paymentInvoices)
      .leftJoin(parts.payments, parts.paymentJoin)
      .leftJoin(parts.credits, parts.creditJoin)
      .where(eq(paymentInvoices.id, invoice.id))
      .limit(1);

    const openNum = Number(bal?.openAmount ?? 0);
    if (!Number.isFinite(openNum) || openNum <= 0) {
      return { kind: "stopped", stopReason: "paid", attemptCount: 0 };
    }
    const openAmount = openNum.toFixed(2);

    const [activeHold] = await tx
      .select({ reason: paymentInvoiceReminderHolds.reason })
      .from(paymentInvoiceReminderHolds)
      .where(
        and(
          eq(paymentInvoiceReminderHolds.companyId, params.companyId),
          eq(paymentInvoiceReminderHolds.invoiceId, params.invoiceId),
          isNull(paymentInvoiceReminderHolds.releasedAt),
        ),
      )
      .limit(1);

    if (activeHold) {
      return {
        kind: "stopped",
        stopReason: holdReasonToStopReason(activeHold.reason),
        attemptCount: 0,
      };
    }

    const existingRows = await tx
      .select({
        id: paymentInvoiceReminderDeliveries.id,
        stage: paymentInvoiceReminderDeliveries.stage,
        deliveryKey: paymentInvoiceReminderDeliveries.deliveryKey,
        status: paymentInvoiceReminderDeliveries.status,
        attemptCount: paymentInvoiceReminderDeliveries.attemptCount,
      })
      .from(paymentInvoiceReminderDeliveries)
      .where(
        and(
          eq(paymentInvoiceReminderDeliveries.companyId, params.companyId),
          eq(paymentInvoiceReminderDeliveries.invoiceId, params.invoiceId),
        ),
      );

    for (const row of existingRows) {
      if (row.status === "sent" && stageRank(row.stage) >= targetRank) {
        return { kind: "already_handled", attemptCount: row.attemptCount };
      }
    }

    const existingForStage = existingRows.find(
      (r) => r.deliveryKey === deliveryKey,
    );

    if (existingForStage) {
      if (
        existingForStage.status === "sent" ||
        existingForStage.status === "pending"
      ) {
        return {
          kind: "already_handled",
          attemptCount: existingForStage.attemptCount,
        };
      }
      const nextAttempt = existingForStage.attemptCount + 1;
      const [updated] = await tx
        .update(paymentInvoiceReminderDeliveries)
        .set({
          status: "pending",
          stopReason: null,
          recipientEmail: params.recipientEmail,
          openAmount,
          currency: params.currency,
          paymentReference: params.paymentReference,
          paymentUrl: params.paymentUrl,
          attemptCount: nextAttempt,
          scheduledForDate: params.asOfDate,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(paymentInvoiceReminderDeliveries.id, existingForStage.id),
            inArray(paymentInvoiceReminderDeliveries.status, [
              "failed",
              "stopped",
            ]),
          ),
        )
        .returning({
          id: paymentInvoiceReminderDeliveries.id,
          attemptCount: paymentInvoiceReminderDeliveries.attemptCount,
        });

      if (!updated) {
        return {
          kind: "already_handled",
          attemptCount: existingForStage.attemptCount,
        };
      }
      return {
        kind: "claimed",
        deliveryId: updated.id,
        attemptCount: updated.attemptCount,
        openAmount,
      };
    }

    const [inserted] = await tx
      .insert(paymentInvoiceReminderDeliveries)
      .values({
        companyId: params.companyId,
        invoiceId: params.invoiceId,
        stage: params.stage,
        deliveryKey,
        status: "pending",
        stopReason: null,
        recipientEmail: params.recipientEmail,
        openAmount,
        currency: params.currency,
        paymentReference: params.paymentReference,
        paymentUrl: params.paymentUrl,
        attemptCount: 1,
        lastError: null,
        scheduledForDate: params.asOfDate,
        sentAt: null,
      })
      .onConflictDoNothing({
        target: paymentInvoiceReminderDeliveries.deliveryKey,
      })
      .returning({
        id: paymentInvoiceReminderDeliveries.id,
        attemptCount: paymentInvoiceReminderDeliveries.attemptCount,
      });

    if (!inserted) {
      return { kind: "already_handled", attemptCount: 1 };
    }
    return {
      kind: "claimed",
      deliveryId: inserted.id,
      attemptCount: inserted.attemptCount,
      openAmount,
    };
  });
}

export async function runDueInvoiceReminders(params: {
  companyId?: string;
  asOfDate?: string;
  dryRun: boolean;
  logger: EndpointLogger;
  locale?: CountryLanguage;
  sendEmail?: ReminderEmailTransport;
}): Promise<ReminderRunSummary> {
  const locale = params.locale ?? defaultLocale;
  const asOfDate = params.asOfDate ?? new Date().toISOString().slice(0, 10);
  const transport = params.sendEmail ?? defaultReminderEmailTransport;

  // Strictly opt-in: only active companies with company default policy enabled = true
  const enabledCompanies = await db
    .select({
      policy: paymentInvoiceReminderPolicies,
      companyName: companies.name,
    })
    .from(paymentInvoiceReminderPolicies)
    .innerJoin(
      companies,
      and(
        eq(companies.id, paymentInvoiceReminderPolicies.companyId),
        eq(companies.isActive, true),
      ),
    )
    .where(
      and(
        isNull(paymentInvoiceReminderPolicies.customerEmail),
        eq(paymentInvoiceReminderPolicies.enabled, true),
        params.companyId
          ? eq(paymentInvoiceReminderPolicies.companyId, params.companyId)
          : undefined,
      ),
    )
    .orderBy(asc(paymentInvoiceReminderPolicies.companyId));

  const items: ReminderRunItem[] = [];
  let sentCount = 0;
  let previewCount = 0;
  let stoppedCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  for (const { policy: companyPolicy, companyName } of enabledCompanies) {
    const companyId = companyPolicy.companyId;

    const [overrides, [paySettings], activeHolds, existingDeliveries] =
      await Promise.all([
        db
          .select()
          .from(paymentInvoiceReminderPolicies)
          .where(
            and(
              eq(paymentInvoiceReminderPolicies.companyId, companyId),
              sql`${paymentInvoiceReminderPolicies.customerEmail} IS NOT NULL`,
            ),
          ),
        db
          .select({
            bankAccountHolder: companyPaymentSettings.bankAccountHolder,
            bankIban: companyPaymentSettings.bankIban,
            bankBic: companyPaymentSettings.bankBic,
          })
          .from(companyPaymentSettings)
          .where(eq(companyPaymentSettings.companyId, companyId))
          .limit(1),
        db
          .select()
          .from(paymentInvoiceReminderHolds)
          .where(
            and(
              eq(paymentInvoiceReminderHolds.companyId, companyId),
              isNull(paymentInvoiceReminderHolds.releasedAt),
            ),
          ),
        db
          .select({
            id: paymentInvoiceReminderDeliveries.id,
            invoiceId: paymentInvoiceReminderDeliveries.invoiceId,
            stage: paymentInvoiceReminderDeliveries.stage,
            deliveryKey: paymentInvoiceReminderDeliveries.deliveryKey,
            status: paymentInvoiceReminderDeliveries.status,
            stopReason: paymentInvoiceReminderDeliveries.stopReason,
            attemptCount: paymentInvoiceReminderDeliveries.attemptCount,
          })
          .from(paymentInvoiceReminderDeliveries)
          .where(eq(paymentInvoiceReminderDeliveries.companyId, companyId)),
      ]);

    const overrideByEmail = new Map<string, PaymentInvoiceReminderPolicy>();
    for (const override of overrides) {
      const normalized = normalizeCustomerEmail(override.customerEmail);
      if (normalized) {
        overrideByEmail.set(normalized, override);
      }
    }

    const holdByInvoice = new Map<string, PaymentInvoiceReminderHold>();
    for (const hold of activeHolds) {
      holdByInvoice.set(hold.invoiceId, hold);
    }

    const deliveriesByInvoice = new Map<string, ExistingDeliveryLite[]>();
    for (const d of existingDeliveries) {
      const list = deliveriesByInvoice.get(d.invoiceId) ?? [];
      list.push(d);
      deliveriesByInvoice.set(d.invoiceId, list);
    }

    const trackedInvoiceIds = [...deliveriesByInvoice.keys()];
    const balanceParts = getInvoiceOpenBalanceParts(db, companyId);

    const candidateRows = await db
      .select({
        id: paymentInvoices.id,
        companyId: paymentInvoices.companyId,
        providerInvoiceId: paymentInvoices.providerInvoiceId,
        invoiceNumber: paymentInvoices.invoiceNumber,
        invoiceSequenceNumber: paymentInvoices.invoiceSequenceNumber,
        amount: paymentInvoices.amount,
        currency: paymentInvoices.currency,
        status: paymentInvoices.status,
        invoiceUrl: paymentInvoices.invoiceUrl,
        dueDate: paymentInvoices.dueDate,
        metadata: paymentInvoices.metadata,
        openAmount: balanceParts.openAmount,
      })
      .from(paymentInvoices)
      .leftJoin(balanceParts.payments, balanceParts.paymentJoin)
      .leftJoin(balanceParts.credits, balanceParts.creditJoin)
      .where(
        and(
          eq(paymentInvoices.companyId, companyId),
          sql`${paymentInvoices.amount} > 0`,
          trackedInvoiceIds.length > 0
            ? sql`(${paymentInvoices.status} = ${InvoiceStatus.OPEN} OR ${inArray(paymentInvoices.id, trackedInvoiceIds)})`
            : eq(paymentInvoices.status, InvoiceStatus.OPEN),
        ),
      )
      .orderBy(asc(paymentInvoices.dueDate), asc(paymentInvoices.id));

    // Resolve customer emails from `users` for any invoice that references `customerId` without inline email
    const customerIdsToLookup = new Set<string>();
    for (const inv of candidateRows) {
      const metaParsed = invoiceMetaSchema.safeParse(inv.metadata ?? {});
      const legal = readLegalSnapshot(inv.metadata);
      const inlineEmail =
        normalizeCustomerEmail(
          metaParsed.success ? metaParsed.data.customerEmail : undefined,
        ) ?? normalizeCustomerEmail(legal?.customer?.email);
      if (!inlineEmail && metaParsed.success && metaParsed.data.customerId) {
        customerIdsToLookup.add(metaParsed.data.customerId);
      }
    }

    const userMap = new Map<
      string,
      { email: string; publicName: string | null }
    >();
    if (customerIdsToLookup.size > 0) {
      const foundUsers = await db
        .select({
          id: users.id,
          email: users.email,
          publicName: users.publicName,
        })
        .from(users)
        .where(inArray(users.id, [...customerIdsToLookup]));
      for (const u of foundUsers) {
        userMap.set(u.id, { email: u.email, publicName: u.publicName });
      }
    }

    for (const inv of candidateRows) {
      if (!inv.dueDate) {
        continue;
      }
      // Instalment terms: the reminder runs from the earliest instalment
      // that is still open, not from the last due date.
      const invoiceDueIso = inv.dueDate.toISOString().slice(0, 10);
      const dueDateIso =
        (inv.status === InvoiceStatus.PAID
          ? undefined
          : openInstalments(
              readStoredSchedule(inv.metadata),
              Number(inv.amount),
              Number(inv.openAmount ?? inv.amount),
              invoiceDueIso,
            )[0]?.dueDate) ?? invoiceDueIso;
      const daysOverdue = diffDaysUtc(asOfDate, dueDateIso);
      const invoiceNumber = extractInvoiceNumber(inv);
      const invDeliveries = deliveriesByInvoice.get(inv.id) ?? [];

      const metaParsed = invoiceMetaSchema.safeParse(inv.metadata ?? {});
      const meta = metaParsed.success ? metaParsed.data : undefined;
      const legal = readLegalSnapshot(inv.metadata);
      const userFallback = meta?.customerId
        ? userMap.get(meta.customerId)
        : undefined;

      const recipientEmail =
        normalizeCustomerEmail(meta?.customerEmail) ??
        normalizeCustomerEmail(legal?.customer?.email) ??
        normalizeCustomerEmail(userFallback?.email);
      const customerName =
        meta?.customerName?.trim() ||
        legal?.customer?.name?.trim() ||
        userFallback?.publicName?.trim() ||
        "";

      const customerOverride = recipientEmail
        ? overrideByEmail.get(recipientEmail)
        : undefined;
      const effectivePolicy = resolveEffectivePolicy(
        companyPolicy,
        customerOverride,
      );

      const openNum =
        inv.status === InvoiceStatus.PAID
          ? 0
          : Number(inv.openAmount ?? inv.amount);
      const openAmountStr = Math.max(
        0,
        Number.isFinite(openNum) ? openNum : 0,
      ).toFixed(2);
      const paymentUrl = resolveInvoicePaymentUrl(inv);
      const paymentReference = invoiceNumber;

      let highestSentRank = -1;
      let highestSentStage: ReminderStage | null = null;
      for (const d of invDeliveries) {
        if (d.status === "sent") {
          const r = stageRank(d.stage);
          if (r > highestSentRank) {
            highestSentRank = r;
            highestSentStage = d.stage;
          }
        }
      }
      const hasUnfinished = invDeliveries.some(
        (d) => d.status === "failed" || d.status === "pending",
      );

      // Handle terminal settlement or cancellation automatically
      const isPaid =
        inv.status === InvoiceStatus.PAID ||
        (inv.status === InvoiceStatus.OPEN && openNum <= 0);
      const isCancelled =
        inv.status === InvoiceStatus.VOID ||
        inv.status === InvoiceStatus.UNCOLLECTIBLE;

      if (isPaid || isCancelled) {
        const stopReason: ReminderStopReason = isPaid ? "paid" : "cancelled";
        const eligibleForStop = selectEligibleStage(
          daysOverdue,
          effectivePolicy,
        );
        const stopStage: ReminderStage | null = hasUnfinished
          ? (invDeliveries.find(
              (d) => d.status === "failed" || d.status === "pending",
            )?.stage ?? null)
          : highestSentStage
            ? nextStageAfter(highestSentStage)
            : inv.status === InvoiceStatus.OPEN && eligibleForStop
              ? eligibleForStop
              : null;

        if (!stopStage) {
          continue;
        }
        const alreadyStopped = invDeliveries.some(
          (d) =>
            d.stage === stopStage &&
            d.status === "stopped" &&
            d.stopReason === stopReason,
        );
        if (alreadyStopped && !hasUnfinished) {
          continue;
        }

        const attemptCount = params.dryRun
          ? 0
          : await recordStoppedDelivery({
              companyId,
              invoiceId: inv.id,
              stage: stopStage,
              stopReason,
              recipientEmail,
              openAmount: openAmountStr,
              currency: inv.currency,
              paymentReference,
              paymentUrl,
              asOfDate,
            });
        stoppedCount += 1;
        items.push({
          companyId,
          invoiceId: inv.id,
          invoiceNumber,
          recipientEmail,
          dueDate: dueDateIso,
          daysOverdue,
          openAmount: openAmountStr,
          currency: inv.currency,
          stage: stopStage,
          status: "stopped",
          stopReason,
          attemptCount,
          paymentReference,
          paymentUrl,
          error: null,
        });
        continue;
      }

      if (inv.status !== InvoiceStatus.OPEN) {
        continue;
      }

      const targetStage = selectEligibleStage(daysOverdue, effectivePolicy);
      if (!targetStage) {
        continue;
      }

      if (highestSentRank >= stageRank(targetStage)) {
        skippedCount += 1;
        continue;
      }

      const activeHold = holdByInvoice.get(inv.id);
      let blockStopReason: ReminderStopReason | null = null;
      if (activeHold) {
        blockStopReason = holdReasonToStopReason(activeHold.reason);
      } else if (effectivePolicy.excluded || !effectivePolicy.enabled) {
        blockStopReason = "excluded";
      } else if (!recipientEmail) {
        blockStopReason = "no_recipient";
      }

      if (blockStopReason) {
        const alreadyStoppedForStage = invDeliveries.some(
          (d) =>
            d.stage === targetStage &&
            d.status === "stopped" &&
            d.stopReason === blockStopReason,
        );
        const attemptCount =
          params.dryRun || (alreadyStoppedForStage && !hasUnfinished)
            ? 0
            : await recordStoppedDelivery({
                companyId,
                invoiceId: inv.id,
                stage: targetStage,
                stopReason: blockStopReason,
                recipientEmail,
                openAmount: openAmountStr,
                currency: inv.currency,
                paymentReference,
                paymentUrl,
                asOfDate,
              });
        stoppedCount += 1;
        items.push({
          companyId,
          invoiceId: inv.id,
          invoiceNumber,
          recipientEmail,
          dueDate: dueDateIso,
          daysOverdue,
          openAmount: openAmountStr,
          currency: inv.currency,
          stage: targetStage,
          status: "stopped",
          stopReason: blockStopReason,
          attemptCount,
          paymentReference,
          paymentUrl,
          error: null,
        });
        continue;
      }

      if (!recipientEmail) {
        continue;
      }

      if (params.dryRun) {
        previewCount += 1;
        items.push({
          companyId,
          invoiceId: inv.id,
          invoiceNumber,
          recipientEmail,
          dueDate: dueDateIso,
          daysOverdue,
          openAmount: openAmountStr,
          currency: inv.currency,
          stage: targetStage,
          status: "preview",
          stopReason: null,
          attemptCount: 0,
          paymentReference,
          paymentUrl,
          error: null,
        });
        continue;
      }

      const claim = await claimDeliveryUnderLock({
        companyId,
        invoiceId: inv.id,
        stage: targetStage,
        recipientEmail,
        currency: inv.currency,
        paymentReference,
        paymentUrl,
        asOfDate,
      });

      if (claim.kind === "already_handled") {
        skippedCount += 1;
        continue;
      }

      if (claim.kind === "stopped") {
        await recordStoppedDelivery({
          companyId,
          invoiceId: inv.id,
          stage: targetStage,
          stopReason: claim.stopReason,
          recipientEmail,
          openAmount: openAmountStr,
          currency: inv.currency,
          paymentReference,
          paymentUrl,
          asOfDate,
        });
        stoppedCount += 1;
        items.push({
          companyId,
          invoiceId: inv.id,
          invoiceNumber,
          recipientEmail,
          dueDate: dueDateIso,
          daysOverdue,
          openAmount: openAmountStr,
          currency: inv.currency,
          stage: targetStage,
          status: "stopped",
          stopReason: claim.stopReason,
          attemptCount: claim.attemptCount,
          paymentReference,
          paymentUrl,
          error: null,
        });
        continue;
      }

      const rendered = buildInvoiceReminderEmail(
        {
          companyName,
          customerName,
          invoiceNumber,
          stage: targetStage,
          openAmountFormatted: `${claim.openAmount} ${inv.currency}`,
          dueDate: dueDateIso,
          paymentReference,
          variableSymbol: buildVariableSymbol(invoiceNumber),
          bankAccountHolder:
            paySettings?.bankAccountHolder?.trim() || companyName,
          bankIban: paySettings?.bankIban?.trim() || "",
          bankBic: paySettings?.bankBic?.trim() || "",
          paymentUrl: paymentUrl ?? "",
          customText: customTextForStage(targetStage, effectivePolicy),
        },
        recipientEmail,
        locale,
      );

      let delivered = false;
      let deliveryError: string | null = null;
      try {
        const sendResult = await transport(
          {
            toEmail: recipientEmail,
            toName: customerName || recipientEmail,
            subject: rendered.subject,
            text: rendered.text,
            jsx: rendered.jsx,
            senderName: companyName,
            locale,
          },
          params.logger,
        );
        if (sendResult.success) {
          delivered = true;
        } else {
          deliveryError = sendResult.message;
        }
      } catch (error) {
        const parsed = parseError(error);
        params.logger.error(
          "Invoice reminder email transport threw unexpectedly",
          parsed,
        );
        deliveryError = parsed.message;
      }

      if (delivered) {
        await db
          .update(paymentInvoiceReminderDeliveries)
          .set({
            status: "sent",
            lastError: null,
            sentAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(paymentInvoiceReminderDeliveries.id, claim.deliveryId));
        sentCount += 1;
        items.push({
          companyId,
          invoiceId: inv.id,
          invoiceNumber,
          recipientEmail,
          dueDate: dueDateIso,
          daysOverdue,
          openAmount: claim.openAmount,
          currency: inv.currency,
          stage: targetStage,
          status: "sent",
          stopReason: null,
          attemptCount: claim.attemptCount,
          paymentReference,
          paymentUrl,
          error: null,
        });
      } else {
        await db
          .update(paymentInvoiceReminderDeliveries)
          .set({
            status: "failed",
            lastError: deliveryError,
            updatedAt: new Date(),
          })
          .where(eq(paymentInvoiceReminderDeliveries.id, claim.deliveryId));
        failedCount += 1;
        items.push({
          companyId,
          invoiceId: inv.id,
          invoiceNumber,
          recipientEmail,
          dueDate: dueDateIso,
          daysOverdue,
          openAmount: claim.openAmount,
          currency: inv.currency,
          stage: targetStage,
          status: "failed",
          stopReason: null,
          attemptCount: claim.attemptCount,
          paymentReference,
          paymentUrl,
          error: deliveryError,
        });
      }
    }
  }

  return {
    asOfDate,
    preview: params.dryRun,
    processedCount: items.length,
    sentCount,
    previewCount,
    stoppedCount,
    failedCount,
    skippedCount,
    items,
  };
}
