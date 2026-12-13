/**
 * Error Logs Cleanup Cron Task
 * Prunes error_logs older than 180 days (and caps the table at 100K rows,
 * see repository.ts). Runs daily at midnight. Account ids in kept rows are
 * pseudonymised when the account is deleted (pseudonymise.ts).
 */

import "server-only";

import { TASK_TIMEOUTS } from "../../../tasks/constants";
import { CronTaskPriority, TaskCategory } from "../../../tasks/enum";
import { createCronTask, type Task } from "../../../tasks/unified-runner/types";
import definitions from "./definition";
import { tools } from "./route";

const errorLogsCleanupTask = createCronTask(definitions.POST, tools.POST, {
  id: "error-logs-cleanup",
  name: "errorMonitor.cleanup.name",
  description: "errorMonitor.cleanup.description",
  // Offset off 00:00 UTC to avoid overlapping shared-host midnight cron spikes.
  schedule: "19 0 * * *",
  category: TaskCategory.MAINTENANCE,
  enabled: true,
  hidden: true,
  priority: CronTaskPriority.LOW,
  timeout: TASK_TIMEOUTS.SHORT,
  taskInput: undefined,
});

export const tasks: Task[] = [errorLogsCleanupTask];
export default tasks;
