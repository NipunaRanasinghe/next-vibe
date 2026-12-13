/**
 * Unified Task Runner Repository
 * Implements single unified task runner as per spec.md requirements
 * Handles both cron tasks and side tasks with overlap prevention
 */

import "server-only";

import type { CountryLanguage } from "../../core/i18n/core/config";
import type { ResponseType } from "../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../core/route/response.schema";
import { parseError } from "../../core/utils/parse-error";
import type {
  JwtPayloadType,
  JwtPrivatePayloadType,
} from "../../identity/auth/types";
import { UserPermissionRole } from "../../identity/roles/enum";
import type { EndpointLogger } from "../../logger/types";
import { TaskCategory } from "../enum";
import { scopedTranslation as tasksScopedTranslation } from "../i18n";
import type {
  UnifiedRunnerRequestOutput,
  UnifiedRunnerResponseOutput,
} from "./definition";
import type { CronTaskAny, Task, TaskRunner, TaskStatus } from "./types";

/**
 * Unified Task Runner Repository
 * Implements the complete unified task runner as per spec.md
 */
export class UnifiedTaskRunnerRepository {
  /**
   * Fallback user for system tasks (userId IS NULL in DB).
   * Only used when a task has no owner - e.g. seeded infrastructure tasks.
   * User-created tasks always execute as their owner's actual roles.
   */
  private static readonly CRON_SYSTEM_USER: JwtPrivatePayloadType = {
    id: "system-cron",
    leadId: "system-cron-lead",
    isPublic: false,
    roles: [UserPermissionRole.ADMIN],
  };
  static runnerName = "unified-task-runner" as const;
  static runnerDescription = "description" as const;
  static environment: "development" | "production" | "serverless" =
    "development";

  private static runningTasks = new Map<string, TaskStatus>();
  private static runningProcesses = new Map<string, AbortController>();
  private static taskRunnersSettled = Promise.resolve();
  static isRunning = false;
  private static errors: Array<{
    taskName: string;
    error: string;
    timestamp: Date;
  }> = [];

  // Execution context stored when runner starts
  static systemLocale: CountryLanguage | undefined = undefined;
  static logger: EndpointLogger | undefined = undefined;
  private static systemCronUser: JwtPrivatePayloadType =
    UnifiedTaskRunnerRepository.CRON_SYSTEM_USER;

  static async manageRunner(
    data: UnifiedRunnerRequestOutput,
    user: JwtPayloadType,
    systemLocale: CountryLanguage,
    logger: EndpointLogger,
    skipTanstack: boolean,
    skipDataflowSeed = false,
  ): Promise<ResponseType<UnifiedRunnerResponseOutput>> {
    const { t } = tasksScopedTranslation.scopedT(systemLocale);
    try {
      logger.debug("Managing unified task runner", {
        action: data.action,
        taskFilter: data.taskFilter || "all",
        dryRun: data.dryRun,
        userId: user.id,
      });

      const timestamp = new Date();

      switch (data.action) {
        case "status":
          return success({
            success: true,
            actionResult: data.action,
            message: "unifiedRunner.post.response.message",
            timestamp,
          });

        case "start":
          // Load task registry and start the runner for real
          await UnifiedTaskRunnerRepository.startAndBlock(
            systemLocale,
            logger,
            skipTanstack,
            skipDataflowSeed,
          );
          // Reached after a signal stopped the runner (graceful shutdown).
          return success({
            success: true,
            actionResult: data.action,
            message: "unifiedRunner.post.response.message",
            timestamp,
          });

        case "stop":
          await UnifiedTaskRunnerRepository.stop();
          return success({
            success: true,
            actionResult: data.action,
            message: "unifiedRunner.post.response.message",
            timestamp,
          });

        case "restart":
          await UnifiedTaskRunnerRepository.stop();
          await UnifiedTaskRunnerRepository.startAndBlock(
            systemLocale,
            logger,
            skipTanstack,
            skipDataflowSeed,
          );
          return success({
            success: true,
            actionResult: data.action,
            message: "unifiedRunner.post.response.message",
            timestamp,
          });

        default:
          return fail({
            message: t("errors.getTaskRunnerStatus", { action: data.action }),
            errorType: ErrorResponseTypes.VALIDATION_ERROR,
          });
      }
    } catch (error) {
      logger.error("Failed to manage unified task runner", {
        error: parseError(error).message,
        action: data.action,
      });

      return fail({
        message: t("errors.startTaskRunner", {
          error: parseError(error).message,
        }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  private static stopTaskRunner(taskName: string): void {
    const controller =
      UnifiedTaskRunnerRepository.runningProcesses.get(taskName);
    if (controller) {
      controller.abort();
      UnifiedTaskRunnerRepository.runningProcesses.delete(taskName);
      UnifiedTaskRunnerRepository.runningTasks.delete(taskName);
    }
  }

  private static isTaskRunning(taskName: string): boolean {
    const status = UnifiedTaskRunnerRepository.runningTasks.get(taskName);
    return status?.status === "running";
  }

  /** Names of tasks currently executing (also read by the event-loop lag monitor). */
  static getRunningTasks(type?: "cron" | "task-runner"): string[] {
    return [...UnifiedTaskRunnerRepository.runningTasks.values()]
      .filter(
        (task) =>
          (type === undefined || task.type === type) &&
          UnifiedTaskRunnerRepository.isTaskRunning(task.name),
      )
      .map((task) => task.name);
  }

  static start(
    tasks: Task[],
    signal: AbortSignal,
    systemLocale: CountryLanguage,
    logger: EndpointLogger,
    skipTanstack: boolean,
  ): ResponseType<void> {
    if (signal.aborted) {
      return success();
    }
    try {
      // Store execution context
      UnifiedTaskRunnerRepository.systemLocale = systemLocale;
      UnifiedTaskRunnerRepository.logger = logger;

      UnifiedTaskRunnerRepository.logger.debug("Starting unified task runner", {
        taskCount: tasks.length,
        environment: UnifiedTaskRunnerRepository.environment,
      });

      UnifiedTaskRunnerRepository.isRunning = true;

      // Start all side tasks and task runners in background
      UnifiedTaskRunnerRepository.startTasksInBackground(
        tasks,
        signal,
        systemLocale,
        skipTanstack,
      );

      UnifiedTaskRunnerRepository.logger.debug("Task runner startup initiated");

      return success();
    } catch (error) {
      const errorMsg = parseError(error).message;

      // Use logger if available, otherwise fall back to console (during initialization)
      if (UnifiedTaskRunnerRepository.logger) {
        UnifiedTaskRunnerRepository.logger.error(
          "Failed to start task runner",
          {
            error: errorMsg,
          },
        );
      }

      const { t: tasksT } = tasksScopedTranslation.scopedT(systemLocale);
      return fail({
        message: tasksT("errors.startTaskRunner", { error: errorMsg }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Start tasks in background (async)
   */
  private static startTasksInBackground(
    tasks: Task[],
    signal: AbortSignal,
    systemLocale: CountryLanguage,
    skipTanstack: boolean,
  ): void {
    try {
      // Start all task runners
      const taskRunners = tasks.filter(
        (task): task is TaskRunner<string> => task.type === "task-runner",
      );

      UnifiedTaskRunnerRepository.logger!.debug("Starting task runners", {
        taskRunnerCount: taskRunners.length,
        taskNames: taskRunners.map((t) => t.name),
      });

      // Start each task runner in parallel
      const taskRunnerPromises = taskRunners.map(async (task) => {
        if (!task.enabled) {
          UnifiedTaskRunnerRepository.logger!.debug(
            `Skipping disabled task runner: ${task.name}`,
          );
          return;
        }
        // Development runners (the generator watcher) belong to `vibe dev`.
        // `vibe start` serves a prebuilt bundle; NODE_ENV=development in .env
        // must not make it regenerate sources or grab stdin in raw mode.
        if (
          task.category === TaskCategory.DEVELOPMENT &&
          UnifiedTaskRunnerRepository.environment !== "development"
        ) {
          UnifiedTaskRunnerRepository.logger!.debug(
            `Skipping development task runner outside development: ${task.name}`,
          );
          return;
        }

        UnifiedTaskRunnerRepository.logger!.debug(
          `Starting task runner: ${task.name}`,
        );

        try {
          // Create abort controller for this specific task runner
          const taskController = new AbortController();
          UnifiedTaskRunnerRepository.runningProcesses.set(
            task.name,
            taskController,
          );

          // Mark task runner as running
          UnifiedTaskRunnerRepository.markTaskAsRunning(
            task.name,
            "task-runner",
          );

          // Start the task runner
          await task.run({
            signal: AbortSignal.any([signal, taskController.signal]),
            logger: UnifiedTaskRunnerRepository.logger!,
            systemLocale: UnifiedTaskRunnerRepository.systemLocale!,
            userLocale: UnifiedTaskRunnerRepository.systemLocale!,
            cronUser: UnifiedTaskRunnerRepository.systemCronUser,
            skipTanstack,
          });

          UnifiedTaskRunnerRepository.logger!.debug(
            `Task runner completed: ${task.name}`,
          );
          UnifiedTaskRunnerRepository.markTaskAsCompleted(task.name);
        } catch (error) {
          const errorObj = parseError(error);
          UnifiedTaskRunnerRepository.logger!.error(
            `Task runner failed: ${task.name}`,
            errorObj,
          );
          UnifiedTaskRunnerRepository.markTaskAsFailed(
            task.name,
            errorObj.message,
          );

          if (task.onError) {
            await task.onError({
              error: errorObj,
              logger: UnifiedTaskRunnerRepository.logger!,
              systemLocale: UnifiedTaskRunnerRepository.systemLocale!,
              userLocale: UnifiedTaskRunnerRepository.systemLocale!,
              cronUser: UnifiedTaskRunnerRepository.systemCronUser,
            });
          }
        }
      });

      // Don't await all promises - let them run in background
      UnifiedTaskRunnerRepository.taskRunnersSettled = Promise.allSettled(
        taskRunnerPromises,
      )
        .then(() => {
          UnifiedTaskRunnerRepository.logger!.debug(
            "All task runners have completed or failed",
          );
          return;
        })
        .catch((error) => {
          UnifiedTaskRunnerRepository.logger!.error(
            "Error in task runner promises",
            parseError(error),
          );
        });

      // Cron tasks are executed by the pulse runner (task-runner.ts),
      // not scheduled here - pulse fires every minute and uses isCronTaskDue()
      const cronTasks = tasks.filter(
        (task): task is CronTaskAny => task.type === "cron",
      );
      UnifiedTaskRunnerRepository.logger!.debug(
        "Cron tasks registered (executed via pulse runner)",
        {
          cronTaskCount: cronTasks.length,
          taskNames: cronTasks.map((t) => t.name),
        },
      );

      UnifiedTaskRunnerRepository.logger!.debug(
        "Task runner startup completed",
        {
          totalTasks: tasks.length,
          taskRunnersStarted: taskRunners.filter((t) => t.enabled).length,
          cronTasksScheduled: cronTasks.filter((t) => t.enabled).length,
          systemLocale,
          signal: signal.aborted ? "aborted" : "active",
        },
      );
    } catch (error) {
      const errorMsg = parseError(error).message;
      UnifiedTaskRunnerRepository.logger!.error(
        "Background task startup failed",
        {
          error: errorMsg,
        },
      );
    }
  }

  /** Wait for runners to return after the owning process aborts their signal. */
  static async waitForTaskRunners(): Promise<ResponseType<void>> {
    await UnifiedTaskRunnerRepository.taskRunnersSettled;
    return success();
  }

  /**
   * Load task registry, call start(), then block until SIGINT/SIGTERM.
   * Used by manageRunner("start") when invoked via CLI or HTTP.
   * Returns after stop() completes on a signal: a graceful shutdown (every
   * rolling deploy) is a normal end of the runner, not a failure.
   */
  private static async startAndBlock(
    systemLocale: CountryLanguage,
    logger: EndpointLogger,
    skipTanstack: boolean,
    skipDataflowSeed = false,
  ): Promise<void> {
    // Load only the task runners (pulse, alert, dev-watcher). Cron tasks are
    // seeded into Postgres during DB setup and resolved lazily by route inside
    // PulseHealthRepository - importing all 30+ cron task definitions here
    // blocked the event loop for 150-200+ ms on boot for zero runtime effect.
    const { taskRunners } = await import("@/generated/tasks/runners");

    if (!skipDataflowSeed) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
      // Upsert dataflow seed graphs when launched standalone (outside vibe start
      // DB seeding) so graphs appear in the UI.
      const { prod: seedTasks } = await import("../../dataflow/seeds");
      await seedTasks(logger);
    }

    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });

    const abortController = new AbortController();
    const { signal } = abortController;

    const startResult = UnifiedTaskRunnerRepository.start(
      taskRunners,
      signal,
      systemLocale,
      logger,
      skipTanstack,
    );
    if (!startResult.success) {
      logger.error("Failed to start task runner", {
        message: startResult.message,
      });
      process.exit(1);
    }

    logger.debug(
      `Task runner started with ${taskRunners.length} runner(s). Press Ctrl+C to stop.`,
    );

    // Block until a process signal stops the runner.
    await new Promise<void>((resolve) => {
      const shutdown = (): void => {
        logger.info("Shutting down task runner...");
        abortController.abort();
        void UnifiedTaskRunnerRepository.stop().then(() => {
          resolve();
          return undefined;
        });
      };

      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    });
  }

  private static async stop(): Promise<ResponseType<void>> {
    UnifiedTaskRunnerRepository.isRunning = false;

    // Stop all running task runners
    for (const [taskName] of UnifiedTaskRunnerRepository.runningProcesses) {
      UnifiedTaskRunnerRepository.stopTaskRunner(taskName);
    }

    UnifiedTaskRunnerRepository.runningTasks.clear();
    UnifiedTaskRunnerRepository.runningProcesses.clear();

    // Add a small delay to ensure cleanup is complete
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });

    return success();
  }

  static getStatus(): {
    running: boolean;
    activeTasks: string[];
    errors: Array<{ taskName: string; error: string; timestamp: Date }>;
  } {
    return {
      running: UnifiedTaskRunnerRepository.isRunning,
      activeTasks: UnifiedTaskRunnerRepository.getRunningTasks(),
      errors: UnifiedTaskRunnerRepository.errors,
    };
  }

  // Helper methods
  private static markTaskAsRunning(
    taskName: string,
    type: "cron" | "task-runner",
  ): void {
    const controller = new AbortController();
    UnifiedTaskRunnerRepository.runningProcesses.set(taskName, controller);

    const existingStatus =
      UnifiedTaskRunnerRepository.runningTasks.get(taskName);
    UnifiedTaskRunnerRepository.runningTasks.set(taskName, {
      name: taskName,
      type,
      status: "running",
      runCount: (existingStatus?.runCount || 0) + 1,
      errorCount: existingStatus?.errorCount || 0,
      successCount: existingStatus?.successCount || 0,
      lastRun: new Date(),
    });
  }

  private static markTaskAsCompleted(taskName: string): void {
    const status = UnifiedTaskRunnerRepository.runningTasks.get(taskName);
    if (status) {
      UnifiedTaskRunnerRepository.runningTasks.set(taskName, {
        ...status,
        status: "completed",
        successCount: status.successCount + 1,
        lastExecutionDuration: Date.now() - (status.lastRun?.getTime() || 0),
      });
    }
    UnifiedTaskRunnerRepository.runningProcesses.delete(taskName);
  }

  private static markTaskAsFailed(taskName: string, error: string): void {
    const status = UnifiedTaskRunnerRepository.runningTasks.get(taskName);
    if (status) {
      UnifiedTaskRunnerRepository.runningTasks.set(taskName, {
        ...status,
        status: "failed",
        errorCount: status.errorCount + 1,
        lastError: error,
        lastExecutionDuration: Date.now() - (status.lastRun?.getTime() || 0),
      });
    }

    UnifiedTaskRunnerRepository.errors.push({
      taskName,
      error,
      timestamp: new Date(),
    });

    // Keep only the most recent 100 errors to prevent unbounded memory growth
    if (UnifiedTaskRunnerRepository.errors.length > 100) {
      UnifiedTaskRunnerRepository.errors.splice(
        0,
        UnifiedTaskRunnerRepository.errors.length - 100,
      );
    }

    UnifiedTaskRunnerRepository.runningProcesses.delete(taskName);
  }
}
