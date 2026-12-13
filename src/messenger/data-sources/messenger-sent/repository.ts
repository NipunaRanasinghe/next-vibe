/**
 * Messenger Sent - Repository
 * Server-only. DB access.
 * Count of sent messages (sentAt not null) per resolution bucket.
 */

import "server-only";

import { and, count, eq, gte, isNotNull, lte, sql } from "drizzle-orm";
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

import { emails } from "../../messages/db";
import { SENT_MESSAGE_TYPE, type SentMessageTypeFilterValue } from "./enum";

export class QueryMessengerSentRepository {
  static async queryMessengerSent(data: {
    resolution: Resolution;
    range: TimeRange;
    lookback?: number;
    messageType?: typeof SentMessageTypeFilterValue;
  }): Promise<
    ResponseType<{
      result: DataPoint[];
      meta: { actualResolution: Resolution; lookbackUsed: number };
    }>
  > {
    const { resolution, range, lookback } = data;
    const messageType = data.messageType
      ? SENT_MESSAGE_TYPE[data.messageType]
      : null;
    const rows = await db
      .select({
        bucket: resolutionBucketExpr(resolution, emails.sentAt).as("bucket"),
        cnt: count(),
      })
      .from(emails)
      .where(
        and(
          isNotNull(emails.sentAt),
          gte(emails.sentAt, range.from),
          lte(emails.sentAt, range.to),
          messageType ? eq(emails.type, messageType) : undefined,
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
