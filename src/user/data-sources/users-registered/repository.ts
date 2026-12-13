/**
 * Users Registered - Repository
 * Server-only. DB access.
 * Counts new user registrations per resolution bucket, optionally only the
 * ones whose email is confirmed.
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
import { users } from "next-vibe/identity/user/db";

export class QueryUsersRegisteredRepository {
  static async queryUsersRegistered(data: {
    resolution: Resolution;
    range: TimeRange;
    lookback?: number;
    /** Only accounts whose email is confirmed (signup cohort, current state). */
    emailConfirmedOnly?: boolean;
  }): Promise<
    ResponseType<{
      result: DataPoint[];
      meta: { actualResolution: Resolution; lookbackUsed: number };
    }>
  > {
    const { resolution, range, lookback } = data;
    const rows = await db
      .select({
        bucket: resolutionBucketExpr(resolution, users.createdAt).as("bucket"),
        cnt: count(),
      })
      .from(users)
      .where(
        and(
          gte(users.createdAt, range.from),
          lte(users.createdAt, range.to),
          data.emailConfirmedOnly ? eq(users.emailVerified, true) : undefined,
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
