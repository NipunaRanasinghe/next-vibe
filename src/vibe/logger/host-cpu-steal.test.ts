import { describe, expect, it } from "bun:test";

import { fingerprintFromEvidence } from "./fingerprint-evidence";
import {
  formatHostCpuStealWarningMessage,
  HOST_CPU_STEAL_VENDOR_WARNING,
} from "./host-cpu-steal";

function key(box: string, dayUtc: string, lagMs: number): string | undefined {
  const meta = {
    vendor: "Example Hosting",
    box,
    dayUtc,
    lagMs,
    stallHostCpuStealPct: 75,
    windowHostCpuStealPct: 40,
  };
  const formatted = formatHostCpuStealWarningMessage(
    HOST_CPU_STEAL_VENDOR_WARNING,
    meta,
  );
  return fingerprintFromEvidence("warn", null, formatted, [meta]);
}

describe("host CPU steal vendor warning", () => {
  it("names the vendor, box, and measured steal/lag evidence in the stored message", () => {
    expect(
      formatHostCpuStealWarningMessage(HOST_CPU_STEAL_VENDOR_WARNING, {
        vendor: "Example Hosting",
        box: "node-1",
        stallHostCpuStealPct: 82,
        lagMs: 266,
      }),
    ).toBe(
      "[EventLoop] Lag from host CPU steal on Example Hosting (node-1): 82% steal, 266 ms lag",
    );
    expect(
      formatHostCpuStealWarningMessage(HOST_CPU_STEAL_VENDOR_WARNING, {
        vendor: "unknown",
        box: "node-1",
        windowHostCpuStealPct: 33,
      }),
    ).toBe(
      "[EventLoop] Lag from host CPU steal on the hosting vendor's machine (node-1): 33% steal",
    );
  });

  it("groups one row per box and UTC day with the same fingerprint as the base message", () => {
    const first = key("node-1", "2026-12-11", 140);
    const legacy = fingerprintFromEvidence(
      "warn",
      null,
      HOST_CPU_STEAL_VENDOR_WARNING,
      [{ vendor: "Example Hosting", box: "node-1", dayUtc: "2026-12-11", lagMs: 140 }],
    );
    expect(first).toBeDefined();
    expect(first).toBe(legacy);
    expect(key("node-1", "2026-12-11", 310)).toBe(first);
    expect(key("node-2", "2026-12-11", 140)).not.toBe(first);
    expect(key("node-1", "2026-12-12", 140)).not.toBe(first);
  });
});
