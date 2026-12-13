/**
 * Support ticket mail sync cron: every 5 minutes, files on their tickets the
 * replies support sent from a mail client or Thea's mailbox and the
 * customer's answers to them (last 2 days; dedup by Message-ID). Runs on
 * the production instance only when a support mailbox is set up in env.
 * Reading is read-only, so it never changes a flag in a shared mailbox.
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

import {
  SUPPORT_TICKETS_MAIL_SYNC_TASK_ID,
  TICKET_MAIL_SYNC_DEFAULT_DAYS,
} from "../constants";
import definitions from "./definition";
import { ticketMailSyncEnv } from "./env";
import { resolveSupportMailbox } from "./mailboxes";
import { tools } from "./route";

const isMailSyncInstance =
  coreEnv.NODE_ENV === Environment.PRODUCTION &&
  !coreEnv.IS_PREVIEW_MODE &&
  (resolveSystemMailboxConfig(null, systemMailboxEnv) !== null ||
    resolveSupportMailbox(
      ticketMailSyncEnv,
      systemMailboxEnv.THEA_MAIL_HOST,
    ) !== null);

const supportTicketsMailSyncTask = createCronTask(
  definitions.POST,
  tools.POST,
  {
    id: SUPPORT_TICKETS_MAIL_SYNC_TASK_ID,
    name: "mailSync.taskName",
    description: "mailSync.taskDescription",
    // Offset off :00/5-min boundaries to avoid overlapping shared-host cron spikes.
    schedule: "1/5 * * * *",
    category: TaskCategory.SYSTEM,
    enabled: isMailSyncInstance,
    hidden: true,
    priority: CronTaskPriority.MEDIUM,
    timeout: TASK_TIMEOUTS.MEDIUM,
    historyInterval: HISTORY_INTERVALS.EVERY_HOUR,
    taskInput: { dryRun: false, days: TICKET_MAIL_SYNC_DEFAULT_DAYS },
  },
);

export const tasks: Task[] = [supportTicketsMailSyncTask];
export default tasks;
