/**
 * Vibe Sense - Script Transformer Compute
 * Server-only pure computation. No DB access.
 * Executes a sandboxed user-supplied function over a time series.
 */

import "server-only";

import { runInNewContext } from "node:vm";

import type { ResponseType } from "next-vibe/core/route/response.schema";
import { success } from "next-vibe/core/route/response.schema";
import { GraphResolution } from "next-vibe/dataflow/enum";
import type {
  DataPoint,
  Resolution,
  TimeSeries,
} from "next-vibe/dataflow/shared/fields";
import { z } from "zod";

const scriptDataPointSchema = z.object({
  timestamp: z.union([z.instanceof(Date), z.string(), z.number()]),
  value: z.number(),
});

const scriptDataPointResultSchema = z.array(
  scriptDataPointSchema.nullable().catch(null),
);

export class ScriptTransformerRepository {
  /**
   * Execute a user-supplied script function over a time series.
   *
   * The fn string receives `points: TimeSeries` and must return
   * `{timestamp: Date | string, value: number}[]`.
   *
   * Returns empty array if the script throws or returns invalid data.
   */
  static computeScript(points: TimeSeries, fn: string): TimeSeries {
    try {
      const parsed = scriptDataPointResultSchema.safeParse(
        runInNewContext(
          `(() => { "use strict"; const fn = ${fn}; return fn(points); })()`,
          { points, Date },
        ),
      );
      if (!parsed.success) {
        return [];
      }
      return parsed.data
        .filter(
          (item): item is z.infer<typeof scriptDataPointSchema> =>
            item !== null,
        )
        .map((item): DataPoint => ({
          timestamp:
            item.timestamp instanceof Date
              ? item.timestamp
              : new Date(item.timestamp),
          value: item.value,
        }));
    } catch {
      return [];
    }
  }

  static handle(data: {
    source: TimeSeries;
    fn: string;
    resolution?: Resolution | null;
    lookback?: number | null;
  }): ResponseType<{
    result: TimeSeries;
    meta: { actualResolution: Resolution; lookbackUsed: number };
  }> {
    const result = ScriptTransformerRepository.computeScript(
      data.source,
      data.fn,
    );
    return success({
      result,
      meta: {
        actualResolution: data.resolution ?? GraphResolution.ONE_DAY,
        lookbackUsed: data.lookback ?? 0,
      },
    });
  }
}
