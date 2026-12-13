/**
 * Referral Lead Clicks - Repository
 * Server-only. DB access.
 * Count of lead referral link clicks per resolution bucket.
 */

import "server-only";

import { and, count, eq, gte, lte, sql } from "drizzle-orm";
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
import { leads } from "next-vibe/identity/lead/db";

import { growthVisits } from "@/leads/growth/db";

import { referralCodes } from "../../db";

export class QueryReferralsLeadClicksRepository {
  static async queryReferralsLeadClicks(data: {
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
        bucket: resolutionBucketExpr(resolution, growthVisits.visitedAt).as(
          "bucket",
        ),
        cnt: count(),
      })
      .from(growthVisits)
      .innerJoin(leads, eq(leads.id, growthVisits.leadId))
      .innerJoin(referralCodes, eq(referralCodes.code, growthVisits.refCode))
      .where(
        and(
          eq(leads.isBot, false),
          gte(growthVisits.visitedAt, range.from),
          lte(growthVisits.visitedAt, range.to),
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
