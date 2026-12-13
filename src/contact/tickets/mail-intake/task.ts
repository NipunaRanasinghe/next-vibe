/**
 * Support ticket mail intake cron: every 5 minutes, files customers' mail
 * answers from the support mailbox on their tickets. Runs on the production
 * instance only when the support mailbox is set up in env (a preview or
 * local instance must never take mails out of the shared mailbox).
 */

import "server-only";

import { coreEnv } from "next-vibe/core/env";
import { Environment } from "next-vibe/env/env-util";
import { HISTORY_INTERVALS, TASK_TIMEOUTS } from "next-vibe/tasks/constants";
import { CronTaskPriority, TaskCategory } from "next-vibe/tasks/enum";
import {
  createCronTask,
  type Task,
} from "next-vibe/tasks/unified-runner/types";

import { resolveSystemMailboxConfig } from "@/messenger/system-mailbox/config";
import { systemMailboxEnv } from "@/messenger/system-mailbox/env";

import { SUPPORT_TICKETS_MAIL_INTAKE_TASK_ID } from "../constants";
import definitions from "./definition";
import { tools } from "./route";

const isMailIntakeInstance =
  coreEnv.NODE_ENV === Environment.PRODUCTION &&
  !coreEnv.IS_PREVIEW_MODE &&
  resolveSystemMailboxConfig(null, systemMailboxEnv) !== null;

const supportTicketsMailIntakeTask = createCronTask(
  definitions.POST,
  tools.POST,
  {
    id: SUPPORT_TICKETS_MAIL_INTAKE_TASK_ID,
    name: "mailIntake.taskName",
    description: "mailIntake.taskDescription",
    // Offset off :00/5-min boundaries to avoid overlapping shared-host cron spikes.
    schedule: "2/5 * * * *",
    category: TaskCategory.SYSTEM,
    enabled: isMailIntakeInstance,
    hidden: true,
    priority: CronTaskPriority.MEDIUM,
    timeout: TASK_TIMEOUTS.MEDIUM,
    historyInterval: HISTORY_INTERVALS.EVERY_HOUR,
    taskInput: { dryRun: false, limit: 25 },
  },
);

export const tasks: Task[] = [supportTicketsMailIntakeTask];
export default tasks;
