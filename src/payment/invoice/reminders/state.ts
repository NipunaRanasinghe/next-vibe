/**
 * Read-only lookup of automated dunning policy, active hold, customer exclusion,
 * and latest delivery status for a single invoice.
 *
 * Used by the manual `send-reminder` surface to display automation state without
 * interfering with draft preparation or minimal-schema unit test databases.
 */

import "server-only";

import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "next-vibe/database";

import {
  paymentInvoiceReminderDeliveries,
  paymentInvoiceReminderHolds,
  paymentInvoiceReminderPolicies,
  type ReminderDeliveryStatus,
  type ReminderHoldReason,
  type ReminderStage,
  type ReminderStopReason,
} from "./db";
import { normalizeCustomerEmail } from "./engine";

export interface InvoiceReminderAutomationState {
  policyEnabled: boolean;
  customerExcluded: boolean;
  holdReason: ReminderHoldReason | null;
  holdNote: string | null;
  lastDeliveryStage: ReminderStage | null;
  lastDeliveryStatus: ReminderDeliveryStatus | null;
  lastDeliveryStopReason: ReminderStopReason | null;
  lastDeliverySentAt: string | null;
}

export async function readInvoiceReminderAutomationState(
  companyId: string,
  invoiceId: string,
  customerEmail: string | null | undefined,
): Promise<InvoiceReminderAutomationState | undefined> {
  try {
    const normalizedEmail = normalizeCustomerEmail(customerEmail);
    const [[companyPolicy], [customerOverride], [activeHold], [lastDelivery]] =
      await Promise.all([
        db
          .select({
            enabled: paymentInvoiceReminderPolicies.enabled,
            excluded: paymentInvoiceReminderPolicies.excluded,
          })
          .from(paymentInvoiceReminderPolicies)
          .where(
            and(
              eq(paymentInvoiceReminderPolicies.companyId, companyId),
              isNull(paymentInvoiceReminderPolicies.customerEmail),
            ),
          )
          .limit(1),
        normalizedEmail
          ? db
              .select({
                enabled: paymentInvoiceReminderPolicies.enabled,
                excluded: paymentInvoiceReminderPolicies.excluded,
              })
              .from(paymentInvoiceReminderPolicies)
              .where(
                and(
                  eq(paymentInvoiceReminderPolicies.companyId, companyId),
                  eq(
                    paymentInvoiceReminderPolicies.customerEmail,
                    normalizedEmail,
                  ),
                ),
              )
              .limit(1)
          : Promise.resolve([]),
        db
          .select({
            reason: paymentInvoiceReminderHolds.reason,
            note: paymentInvoiceReminderHolds.note,
          })
          .from(paymentInvoiceReminderHolds)
          .where(
            and(
              eq(paymentInvoiceReminderHolds.companyId, companyId),
              eq(paymentInvoiceReminderHolds.invoiceId, invoiceId),
              isNull(paymentInvoiceReminderHolds.releasedAt),
            ),
          )
          .limit(1),
        db
          .select({
            stage: paymentInvoiceReminderDeliveries.stage,
            status: paymentInvoiceReminderDeliveries.status,
            stopReason: paymentInvoiceReminderDeliveries.stopReason,
            sentAt: paymentInvoiceReminderDeliveries.sentAt,
          })
          .from(paymentInvoiceReminderDeliveries)
          .where(
            and(
              eq(paymentInvoiceReminderDeliveries.companyId, companyId),
              eq(paymentInvoiceReminderDeliveries.invoiceId, invoiceId),
            ),
          )
          .orderBy(desc(paymentInvoiceReminderDeliveries.createdAt))
          .limit(1),
      ]);

    return {
      policyEnabled: companyPolicy?.enabled ?? false,
      customerExcluded:
        (companyPolicy?.excluded ?? false) ||
        (customerOverride?.excluded ?? false) ||
        (customerOverride !== undefined && !customerOverride.enabled),
      holdReason: activeHold?.reason ?? null,
      holdNote: activeHold?.note ?? null,
      lastDeliveryStage: lastDelivery?.stage ?? null,
      lastDeliveryStatus: lastDelivery?.status ?? null,
      lastDeliveryStopReason: lastDelivery?.stopReason ?? null,
      lastDeliverySentAt: lastDelivery?.sentAt?.toISOString() ?? null,
    };
  } catch {
    // Minimal-schema unit test DBs without reminder tables fall back gracefully.
    return undefined;
  }
}
