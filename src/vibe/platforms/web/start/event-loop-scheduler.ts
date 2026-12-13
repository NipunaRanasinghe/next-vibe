import { readFile } from "node:fs/promises";

interface HostCpuTicks {
  totalTicks: number;
  stealTicks: number;
  idleTicks: number;
  ioWaitTicks: number;
}

interface HostCpuSample extends HostCpuTicks {
  vcpus?: ReadonlyMap<string, HostCpuTicks>;
}

function parseHostCpuTicks(line?: string): HostCpuTicks | undefined {
  const ticks = line?.trim().split(/\s+/).slice(0, 8).map(Number);
  const idleTicks = ticks?.[3];
  const ioWaitTicks = ticks?.[4];
  const stealTicks = ticks?.[7];
  if (
    !ticks ||
    idleTicks === undefined ||
    ioWaitTicks === undefined ||
    stealTicks === undefined ||
    ticks.some((value) => !Number.isSafeInteger(value) || value < 0)
  ) {
    return undefined;
  }
  // Guest and guest_nice are already included in user and nice.
  return {
    totalTicks: ticks.reduce((total, value) => total + value, 0),
    stealTicks,
    idleTicks,
    ioWaitTicks,
  };
}

export function parseHostCpuSample(
  stat: string,
  includeVcpus = false,
): HostCpuSample | undefined {
  const aggregate = parseHostCpuTicks(/^cpu[ \t]+([^\n]+)/m.exec(stat)?.[1]);
  if (!aggregate || !includeVcpus) {
    return aggregate;
  }
  const vcpus = new Map<string, HostCpuTicks>();
  for (const [, cpu, line] of stat.matchAll(/^(cpu\d+)[ \t]+([^\n]+)/gm)) {
    const ticks = parseHostCpuTicks(line);
    if (cpu && ticks) {
      vcpus.set(cpu, ticks);
    }
  }
  return { ...aggregate, vcpus };
}

export async function readHostCpuSample(
  includeVcpus = false,
): Promise<HostCpuSample | undefined> {
  if (process.platform !== "linux") {
    return undefined;
  }
  try {
    return parseHostCpuSample(
      await readFile("/proc/stat", "utf8"),
      includeVcpus,
    );
  } catch {
    // Some containers do not expose the host counters.
    return undefined;
  }
}

export function hostCpuStealPercent(
  before: Pick<HostCpuTicks, "totalTicks" | "stealTicks"> | undefined,
  after: Pick<HostCpuTicks, "totalTicks" | "stealTicks"> | undefined,
): number | undefined {
  if (!before || !after) {
    return undefined;
  }
  const total = after.totalTicks - before.totalTicks;
  const steal = after.stealTicks - before.stealTicks;
  return total > 0 && steal >= 0 && steal <= total
    ? Math.round((100 * steal) / total)
    : undefined;
}

/** VM-wide CPU accounting for the lag window, with separate guest and hypervisor time. */
export function hostCpuWindow(
  before: HostCpuSample | undefined,
  after: HostCpuSample | undefined,
):
  | {
      guestBusyPct: number;
      idlePct: number;
      ioWaitPct: number;
      measuredVcpus: number;
      peakVcpuStealPct?: number;
    }
  | undefined {
  if (!before || !after) {
    return undefined;
  }
  const total = after.totalTicks - before.totalTicks;
  const idle = after.idleTicks - before.idleTicks;
  const ioWait = after.ioWaitTicks - before.ioWaitTicks;
  const steal = after.stealTicks - before.stealTicks;
  const busy = total - idle - ioWait - steal;
  if (total <= 0 || idle < 0 || ioWait < 0 || steal < 0 || busy < 0) {
    return undefined;
  }
  let measuredVcpus = 0;
  let peakVcpuStealPct: number | undefined;
  for (const [cpu, current] of after.vcpus ?? []) {
    const pct = hostCpuStealPercent(before.vcpus?.get(cpu), current);
    if (pct !== undefined) {
      measuredVcpus++;
      peakVcpuStealPct = Math.max(peakVcpuStealPct ?? 0, pct);
    }
  }
  return {
    guestBusyPct: Math.round((100 * busy) / total),
    idlePct: Math.round((100 * idle) / total),
    ioWaitPct: Math.round((100 * ioWait) / total),
    measuredVcpus,
    peakVcpuStealPct,
  };
}

/** Summarize the /proc/stat intervals that crossed the lag attribution thresholds. */
export function describeHostCpuSteal(
  windowPct: number | undefined,
  bracketedStallPct: number | undefined,
): string | undefined {
  const evidence: string[] = [];
  if (windowPct !== undefined && windowPct >= 30) {
    evidence.push(`${String(windowPct)}% host CPU steal in the lag window`);
  }
  if (bracketedStallPct !== undefined && bracketedStallPct >= 50) {
    evidence.push(
      `${String(bracketedStallPct)}% host CPU steal in the scheduler sample bracketing the stall`,
    );
  }
  return evidence.length > 0 ? evidence.join(", ") : undefined;
}

/**
 * The main thread waited runnable while the guest's CPUs were saturated by
 * work outside this container (prod Woji4Py9 12-11 10:50: 637 ms+ runnable
 * wait, host 1% idle, the container used 0.9 s of ~20 s busy CPU time).
 *
 * The runnable wait itself proves no CPU was free for the thread during the
 * stall; the 5 s window's idle share does not, because the stall covers only
 * part of it (prod K-Mi1h5y 12-11 13:31: 178 ms runnable wait, window 25%
 * idle, container 6% of the busy CPU while a deploy staged assets on the
 * host). So the window only has to show the guest mostly busy.
 */
export function describeHostCpuContention(
  windowHostCpu: ReturnType<typeof hostCpuWindow>,
  windowCgroupCpuMs: number | undefined,
  windowMs: number,
  schedulerEvidence: string,
): string | undefined {
  if (
    schedulerEvidence !== "main-thread-runnable-wait" ||
    !windowHostCpu ||
    windowHostCpu.measuredVcpus <= 0 ||
    windowHostCpu.guestBusyPct < 30 ||
    windowCgroupCpuMs === undefined ||
    windowMs <= 0
  ) {
    return undefined;
  }
  const busyHostCpuMs =
    (windowMs * windowHostCpu.measuredVcpus * windowHostCpu.guestBusyPct) / 100;
  if (busyHostCpuMs <= 0 || windowCgroupCpuMs > busyHostCpuMs / 4) {
    return undefined;
  }
  return `host ${String(windowHostCpu.idlePct)}% idle, this container used ${String(Math.round((100 * windowCgroupCpuMs) / busyHostCpuMs))}% of the busy CPU time`;
}

/**
 * Host contention alone does not explain stalls dominated by application CPU.
 *
 * Exception: the prod guest kernels run without
 * CONFIG_PARAVIRT_TIME_ACCOUNTING, so the thread's schedstat CPU time also
 * counts time the hypervisor stole while the thread was current. A
 * "main-thread-cpu" stall under heavy steal is then mostly stolen time: when
 * the CPU left after removing the measured steal share is under half the
 * stall, steal explains the stall (prod 9IkJ-zjq 12-08 22:50: 193 ms
 * "CPU" in a 190 ms stall at 69% steal; mHYMrlsI 12-11 01:10: 141 ms at 63%).
 */
export function isHostCpuStealLag(
  hostCpuStealEvidence: string | undefined,
  schedulerEvidence: string,
  stolenCpu?: {
    stallMs: number;
    stallThreadCpuMs: number | undefined;
    stealPct: number | undefined;
    /**
     * The sampling profiler caught no JavaScript frame during the stall. The
     * CPU schedstat attributes to the thread then did not run our code: under
     * measured steal it is hypervisor time (prod CUlIIniy 12-09 14:00: 156 ms
     * "CPU" in a 162 ms stall, 31% steal, zero JS samples, zero GC samples).
     */
    noJsSamples?: boolean;
  },
): boolean {
  if (hostCpuStealEvidence === undefined) {
    return false;
  }
  if (schedulerEvidence !== "main-thread-cpu") {
    return true;
  }
  if (
    !stolenCpu ||
    stolenCpu.stallThreadCpuMs === undefined ||
    stolenCpu.stealPct === undefined ||
    stolenCpu.stallMs <= 0
  ) {
    return false;
  }
  if (stolenCpu.noJsSamples === true && stolenCpu.stealPct > 0) {
    return true;
  }
  const ownCpuMs =
    (stolenCpu.stallThreadCpuMs * (100 - stolenCpu.stealPct)) / 100;
  return ownCpuMs < stolenCpu.stallMs / 2;
}

interface ThreadSchedulerSample {
  cpuNs: number;
  runQueueNs: number;
  /** Times the thread gave up the CPU to wait (syscall, futex, sleep). */
  voluntarySwitches?: number;
}

/** voluntary_ctxt_switches from /proc/<pid>/task/<tid>/status. */
export function parseVoluntarySwitches(status: string): number | undefined {
  const value = /^voluntary_ctxt_switches:\s*(\d+)$/m.exec(status)?.[1];
  const count = value === undefined ? Number.NaN : Number(value);
  return Number.isSafeInteger(count) ? count : undefined;
}

export function parseThreadSchedstat(
  stat: string,
): ThreadSchedulerSample | undefined {
  const [cpuNs, runQueueNs, timeslices] = stat.trim().split(/\s+/).map(Number);
  if (
    cpuNs !== undefined &&
    Number.isSafeInteger(cpuNs) &&
    cpuNs >= 0 &&
    runQueueNs !== undefined &&
    Number.isSafeInteger(runQueueNs) &&
    runQueueNs >= 0 &&
    timeslices !== undefined &&
    Number.isSafeInteger(timeslices) &&
    timeslices > 0
  ) {
    return { cpuNs, runQueueNs };
  }
  return undefined;
}

export async function readThreadSchedulerSample(): Promise<
  ThreadSchedulerSample | undefined
> {
  if (process.platform !== "linux") {
    return undefined;
  }
  try {
    // Pin the read to the main thread regardless of which thread does the I/O.
    // Prod lag rows with the thread neither on CPU nor runnable for most of
    // the stall (Vf_xfDoo, lCRQ0fCh: 65-136 ms) could not tell a blocking
    // wait from anything else; the voluntary switch count can.
    const [stat, status] = await Promise.all([
      readFile(`/proc/self/task/${process.pid}/schedstat`, "utf8"),
      readFile(`/proc/self/task/${process.pid}/status`, "utf8").catch(() => ""),
    ]);
    const sample = parseThreadSchedstat(stat);
    return (
      sample && { ...sample, voluntarySwitches: parseVoluntarySwitches(status) }
    );
  } catch {
    // Some hosts hide procfs. The regular lag diagnostics still apply.
  }
  return undefined;
}

export function threadSchedulerDelta(
  before: ThreadSchedulerSample | undefined,
  after: ThreadSchedulerSample | undefined,
):
  | {
      stallThreadCpuMs: number;
      stallRunQueueMs?: number;
      stallVoluntarySwitches?: number;
    }
  | undefined {
  if (!before || !after || after.cpuNs < before.cpuNs) {
    return undefined;
  }
  const voluntary =
    before.voluntarySwitches !== undefined &&
    after.voluntarySwitches !== undefined &&
    after.voluntarySwitches >= before.voluntarySwitches
      ? after.voluntarySwitches - before.voluntarySwitches
      : undefined;
  return {
    stallThreadCpuMs: Math.round((after.cpuNs - before.cpuNs) / 1e6),
    // A zero counter can mean scheduler delay accounting is disabled.
    stallRunQueueMs:
      after.runQueueNs > before.runQueueNs
        ? Math.round((after.runQueueNs - before.runQueueNs) / 1e6)
        : undefined,
    ...(voluntary === undefined ? {} : { stallVoluntarySwitches: voluntary }),
  };
}

interface SchedulerReadTiming {
  readStartedAt: number;
  readElapsedMs: number;
}

/** Use the preceding read if the latest one completed inside the stall. */
export function schedulerReadBeforeStall<T extends SchedulerReadTiming>(
  latest: T | undefined,
  preceding: T | undefined,
  stallStartedAt: number,
): T | undefined {
  return latest &&
    latest.readStartedAt + latest.readElapsedMs > stallStartedAt &&
    preceding &&
    preceding.readStartedAt + preceding.readElapsedMs <= stallStartedAt
    ? preceding
    : latest;
}

/** The ticker may share a pending read that started before the stall ended. */
export async function readSchedulerAfterStall<T extends SchedulerReadTiming>(
  pending: Promise<T>,
  read: () => Promise<T>,
  stallEndedAt: number,
): Promise<T> {
  const sample = await pending;
  return sample.readStartedAt >= stallEndedAt ? sample : read();
}

/** File reads can be slow. Bounds use the actual read interval in that case. */
export function schedulerReadWindow(
  before: SchedulerReadTiming | undefined,
  after: SchedulerReadTiming,
  stallStartedAt: number,
  stallEndedAt: number,
): {
  coverage:
    | "bracketed"
    | "no-before-read"
    | "before-read-overlapped-stall"
    | "after-read-started-during-stall";
  outsideStallMs?: number;
} {
  if (!before) {
    return { coverage: "no-before-read" };
  }
  if (before.readStartedAt + before.readElapsedMs > stallStartedAt) {
    return { coverage: "before-read-overlapped-stall" };
  }
  if (after.readStartedAt < stallEndedAt) {
    return { coverage: "after-read-started-during-stall" };
  }
  return {
    coverage: "bracketed",
    outsideStallMs: Math.ceil(
      stallStartedAt -
        before.readStartedAt +
        (after.readStartedAt - stallEndedAt) +
        after.readElapsedMs,
    ),
  };
}

/** The kernel reads complete asynchronously and counters are rounded to milliseconds. */
export function schedulerStallBounds(
  scheduler: ReturnType<typeof threadSchedulerDelta>,
  stallMs: number,
  outsideStallMs: number,
):
  | {
      maxOutsideStallMs: number;
      minOnCpuMs: number;
      minOffCpuMs: number;
      minRunnableWaitMs?: number;
      minOffCpuOutsideRunnableWaitMs?: number;
    }
  | undefined {
  if (!scheduler) {
    return undefined;
  }
  return {
    maxOutsideStallMs: outsideStallMs,
    minOnCpuMs: Math.max(
      0,
      Math.floor(scheduler.stallThreadCpuMs - outsideStallMs - 0.5),
    ),
    minOffCpuMs: Math.max(
      0,
      Math.floor(stallMs - scheduler.stallThreadCpuMs - 0.5),
    ),
    minRunnableWaitMs:
      scheduler.stallRunQueueMs === undefined
        ? undefined
        : Math.max(
            0,
            Math.floor(scheduler.stallRunQueueMs - outsideStallMs - 0.5),
          ),
    minOffCpuOutsideRunnableWaitMs:
      scheduler.stallRunQueueMs === undefined
        ? undefined
        : Math.max(
            0,
            Math.floor(
              stallMs -
                scheduler.stallThreadCpuMs -
                scheduler.stallRunQueueMs -
                1,
            ),
          ),
  };
}

/** Attribute elapsed time using only the counters the kernel actually reported. */
export function describeSchedulerEvidence(
  scheduler: ReturnType<typeof threadSchedulerDelta>,
  stallMs: number,
  outsideStallMs = 0,
): string {
  if (!scheduler) {
    return "no-scheduler-sample";
  }
  const cpuMs = scheduler.stallThreadCpuMs;
  const waitMs = scheduler.stallRunQueueMs ?? 0;
  // A sample covers the normal tick and time spent reading after the stall.
  if (cpuMs - 0.5 - outsideStallMs >= stallMs / 2 && cpuMs > waitMs) {
    return "main-thread-cpu";
  }
  if (waitMs - 0.5 - outsideStallMs >= stallMs / 2 && waitMs > cpuMs) {
    return "main-thread-runnable-wait";
  }
  // Even if the entire scheduled interval was idle, at least this much
  // of the delay elapsed off CPU and outside the measured runnable wait.
  if (
    scheduler.stallRunQueueMs !== undefined &&
    stallMs - cpuMs - waitMs - 1 > stallMs / 2
  ) {
    return "outside-cpu-and-runnable-wait";
  }
  const bounds = schedulerStallBounds(scheduler, stallMs, outsideStallMs);
  if (
    bounds &&
    bounds.minOffCpuMs > stallMs / 2 &&
    (bounds.minRunnableWaitMs ?? 0) > 0
  ) {
    return "mostly-off-cpu-with-runnable-wait";
  }
  return "no-dominant-scheduler-counter";
}

async function readCpuPressureTotal(path: string): Promise<number | undefined> {
  try {
    const total = /^some [^\n]*\btotal=(\d+)/m.exec(
      await readFile(path, "utf8"),
    )?.[1];
    if (total !== undefined && Number.isSafeInteger(Number(total))) {
      return Number(total);
    }
  } catch {
    // PSI is optional on older kernels and isolated hosts.
  }
  return undefined;
}

export async function readCpuPressureSample(): Promise<
  | {
      host?: number;
      cgroup?: number;
    }
  | undefined
> {
  if (process.platform !== "linux") {
    return undefined;
  }
  const [host, cgroup] = await Promise.all([
    readCpuPressureTotal("/proc/pressure/cpu"),
    readCpuPressureTotal("/sys/fs/cgroup/cpu.pressure"),
  ]);
  return host === undefined && cgroup === undefined
    ? undefined
    : { host, cgroup };
}

function counterDeltaMs(before?: number, after?: number): number | undefined {
  return before !== undefined && after !== undefined && after >= before
    ? Math.round((after - before) / 1_000)
    : undefined;
}

/** Time in the five-second lag window with at least one runnable task waiting. */
export function cpuPressureWindow(
  before: Awaited<ReturnType<typeof readCpuPressureSample>>,
  after: Awaited<ReturnType<typeof readCpuPressureSample>>,
): { hostSomeMs?: number; cgroupSomeMs?: number } | undefined {
  const hostSomeMs = counterDeltaMs(before?.host, after?.host);
  const cgroupSomeMs = counterDeltaMs(before?.cgroup, after?.cgroup);
  return hostSomeMs === undefined && cgroupSomeMs === undefined
    ? undefined
    : { hostSomeMs, cgroupSomeMs };
}

interface CpuThrottleSample {
  periods: number;
  microseconds: number;
}

interface CgroupCpuSample {
  usageMicroseconds?: number;
  quota?: CpuThrottleSample;
}

function parseCpuCounter(match: string | undefined): number | undefined {
  const value = Number(match);
  return Number.isSafeInteger(value) ? value : undefined;
}

export function parseCgroupCpuStat(stat: string): CgroupCpuSample | undefined {
  const usageMicroseconds = parseCpuCounter(
    /^usage_usec (\d+)$/m.exec(stat)?.[1],
  );
  const periods = parseCpuCounter(/^nr_throttled (\d+)$/m.exec(stat)?.[1]);
  const microseconds = parseCpuCounter(
    /^throttled_usec (\d+)$/m.exec(stat)?.[1],
  );
  const quota =
    periods !== undefined && microseconds !== undefined
      ? { periods, microseconds }
      : undefined;
  return usageMicroseconds !== undefined || quota
    ? { usageMicroseconds, quota }
    : undefined;
}

/** Read cgroup v2 CPU usage and quota counters when Docker exposes them. */
export async function readCgroupCpuSample(): Promise<
  CgroupCpuSample | undefined
> {
  if (process.platform !== "linux") {
    return undefined;
  }
  try {
    return parseCgroupCpuStat(
      await readFile("/sys/fs/cgroup/cpu.stat", "utf8"),
    );
  } catch {
    // Optional on platforms without a unified cgroup.
    return undefined;
  }
}

/** CPU time of all container processes over the lag window, summed across cores. */
export function cgroupCpuUsageMs(
  before: CgroupCpuSample | undefined,
  after: CgroupCpuSample | undefined,
): number | undefined {
  return counterDeltaMs(before?.usageMicroseconds, after?.usageMicroseconds);
}

export function cpuThrottleWindow(
  before: CpuThrottleSample | undefined,
  after: CpuThrottleSample | undefined,
): { throttledPeriods: number; throttledMs: number } | undefined {
  if (!before || !after || after.periods < before.periods) {
    return undefined;
  }
  const throttledMs = counterDeltaMs(before.microseconds, after.microseconds);
  return throttledMs === undefined
    ? undefined
    : { throttledPeriods: after.periods - before.periods, throttledMs };
}

/**
 * A stall that ended before the web proxy bound its port, with no request in
 * flight, could not delay anyone: the edge keeps a booting node's traffic on
 * the peer until its warm-up finishes. That is boot cost, not user-facing lag.
 */
export function isLagBeforeTraffic(
  stall:
    | { webProxyBound: boolean; inFlightRequestsAtRecovery: string }
    | null
    | undefined,
): boolean {
  return (
    stall?.webProxyBound === false &&
    stall.inFlightRequestsAtRecovery === "none"
  );
}
