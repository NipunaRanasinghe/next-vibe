import "server-only";

import { HISTORY_INTERVALS, TASK_TIMEOUTS } from "next-vibe/tasks/constants";
import { CronTaskPriority, TaskCategory } from "next-vibe/tasks/enum";
import {
  createCronTask,
  type Task,
} from "next-vibe/tasks/unified-runner/types";

import definition from "./definition";
import { tools } from "./route";

export const tasks: Task[] = [
  createCronTask(definition.POST, tools.POST, {
    id: "supplier-bill-duplicate-review",
    name: "duplicates.scheduled",
    description: "duplicates.scheduleDescription",
    // Offset off :00/5-min boundaries to avoid overlapping shared-host cron spikes.
    schedule: "3/5 * * * *",
    category: TaskCategory.SYSTEM,
    enabled: true,
    hidden: true,
    historyInterval: HISTORY_INTERVALS.EVERY_HOUR,
    priority: CronTaskPriority.LOW,
    timeout: TASK_TIMEOUTS.MEDIUM,
    taskInput: undefined,
  }),
];

export default tasks;
