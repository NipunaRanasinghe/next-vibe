/**
 * Running Task Registry
 *
 * In-process map of the abort controllers of tasks THIS process is executing
 * (pulse attempts and async-tool goroutines). The watchdog aborts through it so
 * a cancelled task actually stops working, not just its DB row.
 *
 * Cross-process cancels reach AI loops through StreamControl (thread channel);
 * a task nobody holds a controller for is an orphan and is recovered by row.
 *
 * Stored on globalThis: dev HMR re-evaluates modules and a module-level Map
 * would lose every in-flight controller.
 */

import "server-only";

import { and, eq, or } from "drizzle-orm";

import { defaultLocale } from "../../core/i18n/core/config";
import { db } from "../../database";
import { watchForAccessRevocation } from "../../identity/auth/account-access";
import { users } from "../../identity/user/db";
import { createEndpointLogger } from "../../logger/server";
import { cronTasks } from "../cron/db";

interface RunningTaskEntry {
  controller: AbortController;
  /** Set when the watchdog / an admin cancelled this run */
  cancelReason: string | null;
  /** Human-readable name (task display name / tool name) for diagnostics */
  label: string;
  /** Wall clock (ms) the run was registered */
  startedAt: number;
  stopAccessWatch: () => void;
}

interface FinishedTaskEntry {
  label: string;
  startedAt: number;
  endedAt: number;
}

/**
 * How many finished runs to remember. The event-loop lag probe samples on the
 * first tick AFTER a stall, so a run that caused the stall and then finished
 * (or whose bookkeeping blocked right after it unregistered) was invisible:
 * prod lag rows 2026-11-15 named no task although a cron run had ended a few
 * ms before the stall began.
 */
const FINISHED_RING_SIZE = 60;

interface PhaseEntry {
  label: string;
  startedAt: number;
}

declare global {
  var __vibeRunningTasks: Map<string, RunningTaskEntry> | undefined;
  var __vibeFinishedTasks: FinishedTaskEntry[] | undefined;
  var __vibeActivePhases: Map<number, PhaseEntry> | undefined;
  var __vibePhaseSeq: number | undefined;
}

function entries(): Map<string, RunningTaskEntry> {
  globalThis.__vibeRunningTasks ??= new Map();
  return globalThis.__vibeRunningTasks;
}

function finished(): FinishedTaskEntry[] {
  globalThis.__vibeFinishedTasks ??= [];
  return globalThis.__vibeFinishedTasks;
}

function phases(): Map<number, PhaseEntry> {
  globalThis.__vibeActivePhases ??= new Map();
  return globalThis.__vibeActivePhases;
}

function pushFinished(entry: FinishedTaskEntry): void {
  const ring = finished();
  ring.push(entry);
  if (ring.length > FINISHED_RING_SIZE) {
    ring.splice(0, ring.length - FINISHED_RING_SIZE);
  }
}

export class RunningTaskRegistry {
  /** Describe both active work and phases that ended before the delayed tick. */
  static describeWindow(
    startedAt: number,
    endedAt: number,
    runningCronTasks: readonly string[] = [],
  ): {
    labels: string[];
    timings: string;
    overlaps: { label: string; overlapMs: number }[];
  } {
    const runs = RunningTaskRegistry.activeSince(startedAt - 1000);
    return {
      overlaps: runs
        .map((run) => ({
          label: run.label,
          overlapMs: Math.round(
            Math.min(endedAt, run.endedAt ?? endedAt) -
              Math.max(startedAt, run.startedAt),
          ),
        }))
        .filter((run) => run.overlapMs > 0)
        .toSorted((a, b) => b.overlapMs - a.overlapMs)
        .slice(0, 8),
      labels: [
        ...new Set([...runningCronTasks, ...runs.map((run) => run.label)]),
      ],
      timings: runs
        .map(
          (run) =>
            `${run.label} ${new Date(run.startedAt).toISOString()}..${
              run.endedAt === null
                ? "running"
                : new Date(run.endedAt).toISOString()
            }`,
        )
        .join("; "),
    };
  }

  static register(
    taskId: string,
    controller: AbortController,
    label: string,
  ): void {
    entries().get(taskId)?.stopAccessWatch();
    const stopAccessWatch = watchForAccessRevocation(
      async () => {
        const [revoked] = await db
          .select({ id: cronTasks.id })
          .from(cronTasks)
          .innerJoin(users, eq(users.id, cronTasks.userId))
          .where(
            and(
              eq(cronTasks.id, taskId),
              or(eq(users.isBanned, true), eq(users.isActive, false)),
            ),
          )
          .limit(1);
        return revoked !== undefined;
      },
      () => {
        RunningTaskRegistry.cancel(taskId, "Account access revoked");
      },
      createEndpointLogger(false, defaultLocale),
    );
    entries().set(taskId, {
      controller,
      cancelReason: null,
      label,
      startedAt: Date.now(),
      stopAccessWatch,
    });
  }

  /**
   * Drop the entry. Returns the cancel reason when the run was cancelled by the
   * watchdog / an admin, so the caller can finish as CANCELLED and not retry.
   */
  static unregister(
    taskId: string,
    controller: AbortController,
  ): string | null {
    const entry = entries().get(taskId);
    if (!entry || entry.controller !== controller) {
      return null;
    }
    entries().delete(taskId);
    entry.stopAccessWatch();
    pushFinished({
      label: entry.label,
      startedAt: entry.startedAt,
      endedAt: Date.now(),
    });
    return entry.cancelReason;
  }

  /**
   * Mark a stretch of work that is not a cancellable run (pulse bookkeeping
   * around a task: owner lookup, route import, history write, emits) so lag
   * rows can name it. Phases never count as runs: size(), cancel() and the
   * deploy drain ignore them. Returns the function that ends the phase.
   * `minRecordedMs`: a phase that ends faster is not kept in the finished
   * ring, so per-item phases (one per tool import) do not push older evidence
   * out; while it runs it is listed like any other phase.
   */
  static beginPhase(label: string, minRecordedMs = 0): () => void {
    globalThis.__vibePhaseSeq = (globalThis.__vibePhaseSeq ?? 0) + 1;
    const id = globalThis.__vibePhaseSeq;
    const startedAt = Date.now();
    phases().set(id, { label, startedAt });
    return (): void => {
      const endedAt = Date.now();
      if (phases().delete(id) && endedAt - startedAt >= minRecordedMs) {
        pushFinished({ label, startedAt, endedAt });
      }
    };
  }

  /** Abort a run held by this process. False = no local run (orphan / other process). */
  static cancel(taskId: string, reason: string): boolean {
    const entry = entries().get(taskId);
    if (!entry) {
      return false;
    }
    entry.cancelReason = reason;
    entry.stopAccessWatch();
    if (!entry.controller.signal.aborted) {
      entry.controller.abort(new Error(reason));
    }
    return true;
  }

  static has(taskId: string): boolean {
    return entries().has(taskId);
  }

  /**
   * Runs and phases that were in flight at any point since `sinceMs`: the
   * ones still running (endedAt null) plus the ones that finished after it. The lag
   * monitor passes the stall start minus a margin.
   */
  static activeSince(
    sinceMs: number,
  ): { label: string; startedAt: number; endedAt: number | null }[] {
    const running = [...entries().values(), ...phases().values()].map(
      (entry) => ({
        label: entry.label,
        startedAt: entry.startedAt,
        endedAt: null,
      }),
    );
    const ended = finished().filter((entry) => entry.endedAt >= sinceMs);
    return [...running, ...ended];
  }

  /** Runs this process holds right now (deploy drain status). */
  static size(): number {
    return entries().size;
  }

  /**
   * The runs this process holds, oldest first (deploy drain status). Runs
   * record no progress, so the drain can only judge them by age.
   */
  static describeRunning(): { id: string; label: string; ageMs: number }[] {
    const now = Date.now();
    return Array.from(entries(), ([id, entry]) => ({
      id,
      label: entry.label,
      ageMs: now - entry.startedAt,
    })).toSorted((a, b) => b.ageMs - a.ageMs);
  }

  /**
   * Abort every run this process holds (shutdown drain timed out). Each run
   * finishes as CANCELLED instead of staying RUNNING until the watchdog sweep.
   */
  static cancelAll(reason: string): number {
    let cancelled = 0;
    for (const taskId of entries().keys()) {
      if (RunningTaskRegistry.cancel(taskId, reason)) {
        cancelled++;
      }
    }
    return cancelled;
  }
}
