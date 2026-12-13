/**
 * Invoices Paid - Repository
 * Server-only. DB access.
 * Count of paid invoices per resolution bucket (bucketed by paidAt).
 */

import "server-only";

import { and, count, gte, isNotNull, lte, sql } from "drizzle-orm";
import {
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type {
  DataPoint,
  Resolution,
  TimeRange,
} from "next-vibe/dataflow/shared/fields";
import { resolutionBucketExpr } from "next-vibe/dataflow/shared/query-utils";
import { fillGaps } from "next-vibe/dataflow/shared/range";

import { paymentInvoices } from "../../db";

export class QueryPaymentsInvoicesPaidRepository {
  static async queryPaymentsInvoicesPaid(data: {
    resolution: Resolution;
    range: TimeRange;
    lookback?: number;
  }): Promise<
    ResponseType<{
      result: DataPoint[];
      meta: { actualResolution: Resolution; lookbackUsed: number };
    }>
  > {
    const { resolution, range, lookback } = data;
    const rows = await db
      .select({
        bucket: resolutionBucketExpr(resolution, paymentInvoices.paidAt).as(
          "bucket",
        ),
        cnt: count(),
      })
      .from(paymentInvoices)
      .where(
        and(
          isNotNull(paymentInvoices.paidAt),
          gte(paymentInvoices.paidAt, range.from),
          lte(paymentInvoices.paidAt, range.to),
        ),
      )
      .groupBy(sql`1`)
      .orderBy(sql`1`);

    const raw = rows.map((r): DataPoint => ({
      timestamp: new Date(r.bucket),
      value: r.cnt,
    }));
    const result = fillGaps(raw, range, resolution);
    return success({
      result,
      meta: {
        actualResolution: resolution ?? "enums.resolution.1d",
        lookbackUsed: lookback ?? 0,
      },
    });
  }
}
