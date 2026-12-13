/**
 * Pulse Execution History Repository
 */

import "server-only";

import { and, avg, count, desc, eq, gte, lte, sql } from "drizzle-orm";

import type { CountryLanguage } from "../../../core/i18n/core/config";
import type { ResponseType } from "../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../../core/route/response.schema";
import { parseError } from "../../../core/utils/parse-error";
import { db } from "../../../database";
import type { EndpointLogger } from "../../../logger/types";
import { PulseExecutionStatus, PulseExecutionStatusDB } from "../../enum";
import { pulseExecutions } from "../db";
import { loadPulseTaskNames } from "../i18n-utils";
import type {
  PulseHistoryRequestOutput,
  PulseHistoryResponseOutput,
} from "./definition";
import type { PulseHistoryT } from "./i18n";

export class PulseHistoryRepository {
  static async getHistory(
    data: PulseHistoryRequestOutput,
    logger: EndpointLogger,
    t: PulseHistoryT,
    locale: CountryLanguage,
  ): Promise<ResponseType<PulseHistoryResponseOutput>> {
    try {
      const limit = data?.limit && data.limit > 0 ? data.limit : 50;
      const offset = data?.offset ?? 0;

      const conditions = [];

      if (data?.status) {
        const matchedStatus = PulseExecutionStatusDB.find(
          (s) => s === data.status,
        );
        conditions.push(
          matchedStatus
            ? eq(pulseExecutions.status, matchedStatus)
            : sql`FALSE`,
        );
      }
      if (data?.startDate) {
        conditions.push(
          gte(pulseExecutions.startedAt, new Date(data.startDate)),
        );
      }
      if (data?.endDate) {
        conditions.push(lte(pulseExecutions.startedAt, new Date(data.endDate)));
      }

      const where = conditions.length > 0 ? and(...conditions) : undefined;

      const rows = await db
        .select()
        .from(pulseExecutions)
        .where(where)
        .orderBy(desc(pulseExecutions.startedAt))
        .limit(limit)
        .offset(offset);

      const [countResult] = await db
        .select({ count: count() })
        .from(pulseExecutions)
        .where(where);

      const totalCount = countResult?.count ?? 0;

      const [statsResult] = await db
        .select({
          totalExecutions: count(),
          successfulExecutions: count(
            sql`CASE WHEN ${pulseExecutions.status} = ${PulseExecutionStatus.SUCCESS} THEN 1 END`,
          ),
          failedExecutions: count(
            sql`CASE WHEN ${pulseExecutions.status} = ${PulseExecutionStatus.FAILURE} THEN 1 END`,
          ),
          averageDuration: avg(pulseExecutions.durationMs),
        })
        .from(pulseExecutions)
        .where(where);

      const successRate =
        statsResult && statsResult.totalExecutions > 0
          ? Math.round(
              (statsResult.successfulExecutions / statsResult.totalExecutions) *
                100,
            )
          : 0;

      const names = await loadPulseTaskNames(
        rows.flatMap((row) => [
          ...row.tasksDue,
          ...row.tasksExecuted,
          ...row.tasksSucceeded,
          ...row.tasksFailed,
          ...row.tasksSkipped,
        ]),
        locale,
        t("widget.taskNameUnavailable"),
      );
      const nameOf = (reference: string): string =>
        names.get(reference) ?? reference;

      const executions: PulseHistoryResponseOutput["executions"] = rows.map(
        (r) => ({
          id: r.id,
          pulseId: r.pulseId,
          status: r.status,
          healthStatus: r.healthStatus,
          startedAt: r.startedAt.toISOString(),
          completedAt: r.completedAt?.toISOString() ?? null,
          durationMs: r.durationMs,
          totalTasksDiscovered: r.totalTasksDiscovered,
          tasksDue: r.tasksDue.map(nameOf),
          tasksExecuted: r.tasksExecuted.map(nameOf),
          tasksSucceeded: r.tasksSucceeded.map(nameOf),
          tasksFailed: r.tasksFailed.map(nameOf),
          tasksSkipped: r.tasksSkipped.map(nameOf),
          totalExecutionTimeMs: r.totalExecutionTimeMs,
          environment: r.environment,
          triggeredBy: r.triggeredBy,
          createdAt: r.createdAt.toISOString(),
        }),
      );

      logger.debug(`Fetched ${executions.length} pulse executions`);

      return success({
        executions,
        totalCount,
        hasMore: totalCount > offset + limit,
        summary: {
          totalExecutions: statsResult?.totalExecutions ?? 0,
          successfulExecutions: statsResult?.successfulExecutions ?? 0,
          failedExecutions: statsResult?.failedExecutions ?? 0,
          averageDuration: statsResult?.averageDuration
            ? Math.round(Number(statsResult.averageDuration))
            : null,
          successRate,
        },
      });
    } catch (error) {
      logger.error("Failed to fetch pulse history", parseError(error));
      return fail({
        message: t("errors.fetchCronTaskHistory"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
