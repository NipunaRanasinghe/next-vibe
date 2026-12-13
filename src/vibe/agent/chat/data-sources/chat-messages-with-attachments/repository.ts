/**
 * Chat Messages With Attachments - Repository
 * Server-only. DB access.
 * Count of messages with file attachments per resolution bucket.
 */

import "server-only";

import { and, count, gte, lte, sql } from "drizzle-orm";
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

import { chatMessages } from "../../db";
import { humanChatMessage } from "../human-chat-sql";

export class QueryChatMessagesWithAttachmentsRepository {
  static async queryChatMessagesWithAttachments(data: {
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
        bucket: resolutionBucketExpr(resolution, chatMessages.createdAt).as(
          "bucket",
        ),
        cnt: count(),
      })
      .from(chatMessages)
      .where(
        and(
          humanChatMessage,
          // Check the binary JSON array size without serializing file payloads to text.
          sql`${chatMessages.metadata} @? 'strict $.attachments ? (@.type() == "array" && @.size() > 0)'`,
          gte(chatMessages.createdAt, range.from),
          lte(chatMessages.createdAt, range.to),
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
