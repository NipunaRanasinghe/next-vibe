import { afterEach, describe, expect, it, jest, mock, spyOn } from "bun:test";

import {
  recordRendererTick,
  rendererStallsBetween,
  resetRendererStallsForTests,
  startRendererStallMonitor,
} from "./renderer-stalls";

describe("renderer stalls", () => {
  afterEach(() => {
    resetRendererStallsForTests();
  });

  it("ignores ordinary tick jitter", () => {
    expect(recordRendererTick(1_250, 250, () => "none")).toBeNull();
    expect(rendererStallsBetween(0, 10_000)).toEqual([]);
  });

  it("records a frozen loop with the work in flight when it came back", () => {
    // prod 12-11 16:14 S1: ~11 s freeze while the first AI stream POST ran
    const stall = recordRendererTick(
      21_200,
      11_200,
      () => "POST vibe/agent/ai-stream/stream handler age=11s",
    );
    expect(stall).toEqual({
      startedAt: 10_100,
      endedAt: 21_200,
      stallMs: 11_100,
      inFlight: "POST vibe/agent/ai-stream/stream handler age=11s",
    });
    // A request that started inside the stall sees it; one after does not.
    expect(rendererStallsBetween(15_000, 30_000)).toHaveLength(1);
    expect(rendererStallsBetween(10_000, 10_099)).toHaveLength(0);
    expect(rendererStallsBetween(21_300, 30_000)).toHaveLength(0);
  });

  it("ignores a wall-clock jump and samples renderer process CPU across a delayed tick", () => {
    jest.useFakeTimers();
    const monotonic = spyOn(performance, "now").mockReturnValue(0);
    const wall = spyOn(Date, "now").mockReturnValue(1_000);
    const resources = process.resourceUsage();
    const cpu = spyOn(process, "resourceUsage").mockReturnValue({
      ...resources,
      userCPUTime: 0,
      systemCPUTime: 0,
    });
    const onStall = mock();
    try {
      startRendererStallMonitor(() => "none", onStall);
      monotonic.mockReturnValue(100);
      wall.mockReturnValue(6_000);
      cpu.mockReturnValue({
        ...resources,
        userCPUTime: 20_000,
        systemCPUTime: 5_000,
      });
      jest.advanceTimersByTime(100);
      expect(onStall).not.toHaveBeenCalled();

      monotonic.mockReturnValue(2_700);
      wall.mockReturnValue(8_600);
      cpu.mockReturnValue({
        ...resources,
        userCPUTime: 1_970_000,
        systemCPUTime: 35_000,
        minorPageFault: resources.minorPageFault + 11,
        majorPageFault: resources.majorPageFault + 4,
        fsRead: resources.fsRead + 32,
      });
      jest.advanceTimersByTime(100);
      expect(onStall).toHaveBeenCalledTimes(1);
      expect(onStall).toHaveBeenCalledWith(
        { startedAt: 6_100, endedAt: 8_600, stallMs: 2_500, inFlight: "none" },
        expect.objectContaining({
          cpuUserMs: 1_950,
          cpuSystemMs: 30,
          minorFaults: 11,
          majorFaults: 4,
          fsReads: 32,
        }),
      );
    } finally {
      resetRendererStallsForTests();
      cpu.mockRestore();
      wall.mockRestore();
      monotonic.mockRestore();
      jest.useRealTimers();
    }
  });

  it("keeps the latest eight stalls", () => {
    for (let i = 0; i < 10; i++) {
      recordRendererTick(i * 10_000 + 3_000, 3_000, () => "none");
    }
    const stalls = rendererStallsBetween(0, 1_000_000);
    expect(stalls).toHaveLength(8);
    expect(stalls[0]?.startedAt).toBe(20_100);
  });
});
