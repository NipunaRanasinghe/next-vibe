/**
 * Growth Funnel Step - Repository
 * Server-only. Counts journeys whose step timestamp falls in each bucket.
 */

import "server-only";

import {
  and,
  count,
  eq,
  gte,
  isNotNull,
  lte,
  type SQL,
  sql,
} from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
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

import { growthJourneys } from "../../db";
import {
  AttributionTouch,
  type AttributionTouchValue,
  ChannelTypeFilter,
  type ChannelTypeFilterValue,
  FunnelStep,
  type FunnelStepValue,
} from "../../enum";

export class GrowthFunnelStepRepository {
  static async query(data: {
    resolution: Resolution;
    range: TimeRange;
    lookback?: number;
    step: typeof FunnelStepValue;
    touch: typeof AttributionTouchValue;
    channelType: typeof ChannelTypeFilterValue;
    channel: string;
  }): Promise<
    ResponseType<{
      result: DataPoint[];
      meta: { actualResolution: Resolution; lookbackUsed: number };
    }>
  > {
    const { resolution, range, lookback } = data;
    const column = GrowthFunnelStepRepository.stepColumn(data.step);
    const conditions: SQL[] = [
      eq(leads.isBot, false),
      isNotNull(column),
      gte(column, range.from),
      lte(column, range.to),
    ];
    const first = data.touch === AttributionTouch.FIRST;
    if (data.channelType !== ChannelTypeFilter.ALL) {
      conditions.push(
        eq(
          first
            ? growthJourneys.firstChannelType
            : growthJourneys.lastChannelType,
          data.channelType,
        ),
      );
    }
    const channel = data.channel.trim();
    if (channel.length > 0) {
      conditions.push(
        eq(
          first ? growthJourneys.firstChannel : growthJourneys.lastChannel,
          channel,
        ),
      );
    }

    const rows = await db
      .select({
        bucket: resolutionBucketExpr(resolution, column).as("bucket"),
        cnt: count(),
      })
      .from(growthJourneys)
      .innerJoin(leads, eq(leads.id, growthJourneys.leadId))
      .where(and(...conditions))
      .groupBy(sql`1`)
      .orderBy(sql`1`);

    const raw = rows.map((r): DataPoint => ({
      timestamp: new Date(r.bucket),
      value: r.cnt,
    }));
    return success({
      result: fillGaps(raw, range, resolution),
      meta: {
        actualResolution: resolution,
        lookbackUsed: lookback ?? 0,
      },
    });
  }

  private static stepColumn(step: typeof FunnelStepValue): PgColumn {
    const columns: Record<typeof FunnelStepValue, PgColumn> = {
      [FunnelStep.VISIT]: growthJourneys.firstTouchAt,
      [FunnelStep.CHAT]: growthJourneys.firstChatAt,
      [FunnelStep.SIGNUP]: growthJourneys.signedUpAt,
      [FunnelStep.NEWSLETTER]: growthJourneys.newsletterConfirmedAt,
      [FunnelStep.PAID]: growthJourneys.firstPaidAt,
      [FunnelStep.RETAINED]: growthJourneys.retainedAt,
    };
    return columns[step];
  }
}
