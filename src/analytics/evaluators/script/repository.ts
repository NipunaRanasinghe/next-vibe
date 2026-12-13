/**
 * Vibe Sense - Script Evaluator Pure Computation
 * Server-only. Admin-only sandboxed custom evaluation.
 */

import "server-only";

import { runInNewContext } from "node:vm";

import type { ResponseType } from "next-vibe/core/route/response.schema";
import { success } from "next-vibe/core/route/response.schema";
import type { SignalEvent, TimeSeries } from "next-vibe/dataflow/shared/fields";
import { z } from "zod";

const scriptSignalItemSchema = z.object({
  timestamp: z.union([z.instanceof(Date), z.string(), z.number()]),
  fired: z.boolean(),
});

const scriptSignalResultSchema = z.array(
  scriptSignalItemSchema.nullable().catch(null),
);

export class ScriptEvaluatorRepository {
  static computeScript(source: TimeSeries, fn: string): SignalEvent[] {
    try {
      const parsed = scriptSignalResultSchema.safeParse(
        runInNewContext(
          `(() => { "use strict"; const fn = ${fn}; return fn(inputs); })()`,
          { inputs: source, Date },
        ),
      );
      if (!parsed.success) {
        return [];
      }
      return parsed.data
        .filter(
          (item): item is z.infer<typeof scriptSignalItemSchema> =>
            item !== null,
        )
        .map((item): SignalEvent => ({
          timestamp:
            item.timestamp instanceof Date
              ? item.timestamp
              : new Date(item.timestamp),
          fired: item.fired,
        }));
    } catch {
      return [];
    }
  }

  static handle(data: {
    source: TimeSeries;
    fn: string;
  }): ResponseType<{ signals: SignalEvent[] }> {
    const signals = ScriptEvaluatorRepository.computeScript(
      data.source,
      data.fn,
    );
    return success({ signals });
  }
}
