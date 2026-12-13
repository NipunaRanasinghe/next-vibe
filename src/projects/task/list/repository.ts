/**
 * Task List Repository
 * Every member reads tasks. "My tasks" = tasks assigned to the employee
 * linked to the caller's login.
 */

import "server-only";

import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { documentPage, documentSearchPattern } from "@/finance/document-list";
import { hrEmployees } from "@/hr/db";

import { projects, projectTasks, timesheetEntries } from "../../db";
import {
  priorityFromNumber,
  ProjectsScope,
  ProjectTaskOpenStatuses,
  TaskInbox,
} from "../../enum";
import {
  canWriteProjects,
  linkedEmployeeId,
  numberOrNull,
  projectsServerError,
  resolveProjectsCompany,
} from "../../shared/access";
import { hoursOf } from "../../shared/billing";
import type {
  TaskListRequestOutput,
  TaskListResponseOutput,
} from "./definition";

export class TaskListRepository {
  static async listTasks(
    data: TaskListRequestOutput,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<TaskListResponseOutput>> {
    try {
      const resolved = await resolveProjectsCompany(
        userId,
        data.companyId,
        logger,
        locale,
      );
      if (!resolved.success) {
        return resolved;
      }
      const member = resolved.data;
      if (!member) {
        return success({
          total: 0,
          ...documentPage(0, data.page, data.pageSize),
          selectedCompanyId: null,
          canWrite: false,
          statusCounts: {},
          tasks: [],
        });
      }
      const companyId = member.companyId;
      const mine =
        data.scope === ProjectsScope.MINE
          ? await linkedEmployeeId(db, companyId, userId)
          : null;
      const pattern = data.search
        ? documentSearchPattern(data.search)
        : undefined;
      // Person activity newer than the latest agent reply.
      const newFromPeople = sql<boolean>`(${projectTasks.lastPersonActivityAt} is not null and (${projectTasks.lastAgentActivityAt} is null or ${projectTasks.lastPersonActivityAt} > ${projectTasks.lastAgentActivityAt}))`;
      const inbox: SQL | undefined =
        data.inbox === TaskInbox.NEW_FROM_PEOPLE
          ? and(
              isNotNull(projectTasks.lastPersonActivityAt),
              or(
                isNull(projectTasks.lastAgentActivityAt),
                gt(
                  projectTasks.lastPersonActivityAt,
                  projectTasks.lastAgentActivityAt,
                ),
              ),
            )
          : data.inbox === TaskInbox.OPEN
            ? inArray(projectTasks.status, [...ProjectTaskOpenStatuses])
            : undefined;
      // Everything but the status: the kanban shows every column's total.
      const filters = and(
        eq(projectTasks.companyId, companyId),
        data.scope === ProjectsScope.MINE
          ? mine
            ? eq(projectTasks.assigneeEmployeeId, mine)
            : sql`false`
          : undefined,
        data.projectId ? eq(projectTasks.projectId, data.projectId) : undefined,
        data.assigneeEmployeeId
          ? eq(projectTasks.assigneeEmployeeId, data.assigneeEmployeeId)
          : undefined,
        inbox,
        data.tag
          ? sql`exists (select 1 from jsonb_array_elements_text(${projectTasks.tags}) as tag where lower(tag) = lower(${data.tag.replace(/^#/u, "")}))`
          : undefined,
        data.activitySince
          ? or(
              gt(projectTasks.lastPersonActivityAt, data.activitySince),
              gt(projectTasks.lastAgentActivityAt, data.activitySince),
              gt(projectTasks.updatedAt, data.activitySince),
            )
          : undefined,
        pattern
          ? or(
              ilike(projectTasks.title, pattern),
              ilike(projects.name, pattern),
              ilike(projectTasks.assigneeLabel, pattern),
              ilike(hrEmployees.name, pattern),
              sql`${projectTasks.tags}::text ilike ${pattern}`,
            )
          : undefined,
      );
      const where = and(
        filters,
        data.status ? eq(projectTasks.status, data.status) : undefined,
      );
      const countRows = await db
        .select({ status: projectTasks.status, value: count() })
        .from(projectTasks)
        .innerJoin(projects, eq(projects.id, projectTasks.projectId))
        .leftJoin(
          hrEmployees,
          eq(hrEmployees.id, projectTasks.assigneeEmployeeId),
        )
        .where(filters)
        .groupBy(projectTasks.status);
      const statusCounts = Object.fromEntries(
        countRows.map((row) => [row.status, row.value]),
      );
      const total = countRows
        .filter((row) => !data.status || row.status === data.status)
        .reduce((sum, row) => sum + row.value, 0);
      const pagination = documentPage(total, data.page, data.pageSize);
      const rows = await db
        .select({
          id: projectTasks.id,
          title: projectTasks.title,
          projectId: projectTasks.projectId,
          projectName: projects.name,
          parentId: projectTasks.parentId,
          status: projectTasks.status,
          priority: projectTasks.priority,
          assigneeEmployeeId: projectTasks.assigneeEmployeeId,
          employeeName: hrEmployees.name,
          assigneeLabel: projectTasks.assigneeLabel,
          tags: projectTasks.tags,
          newFromPeople,
          lastActivityAt: projectTasks.updatedAt,
          deadline: projectTasks.deadline,
          plannedHours: projectTasks.plannedHours,
          completedAt: projectTasks.completedAt,
        })
        .from(projectTasks)
        .innerJoin(projects, eq(projects.id, projectTasks.projectId))
        .leftJoin(
          hrEmployees,
          eq(hrEmployees.id, projectTasks.assigneeEmployeeId),
        )
        .where(where)
        .orderBy(
          desc(projectTasks.priority),
          asc(projectTasks.sortOrder),
          asc(projectTasks.createdAt),
          asc(projectTasks.id),
        )
        .limit(data.pageSize)
        .offset((pagination.currentPage - 1) * data.pageSize);
      const logged = rows.length
        ? await db
            .select({
              taskId: timesheetEntries.taskId,
              hours: sql<string>`sum(${timesheetEntries.hours})`,
            })
            .from(timesheetEntries)
            .where(
              inArray(
                timesheetEntries.taskId,
                rows.map((row) => row.id),
              ),
            )
            .groupBy(timesheetEntries.taskId)
        : [];
      const loggedByTask = new Map(
        logged.map((row) => [row.taskId, hoursOf(Number(row.hours))]),
      );

      return success({
        total,
        ...pagination,
        selectedCompanyId: companyId,
        canWrite: canWriteProjects(member.role),
        statusCounts,
        tasks: rows.map(({ employeeName, assigneeLabel, ...row }) => ({
          ...row,
          assigneeName: employeeName ?? assigneeLabel,
          tagLine: row.tags.length
            ? row.tags.map((tag) => `#${tag}`).join(" ")
            : null,
          newFromPeople: row.newFromPeople,
          lastActivityAt: row.lastActivityAt.toISOString(),
          priority: priorityFromNumber(row.priority),
          plannedHours: numberOrNull(row.plannedHours),
          loggedHours: loggedByTask.get(row.id) ?? 0,
          completedAt: row.completedAt?.toISOString() ?? null,
        })),
      });
    } catch (error) {
      logger.error("Failed to list tasks", parseError(error));
      return projectsServerError(locale);
    }
  }
}
