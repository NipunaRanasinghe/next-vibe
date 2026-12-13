/**
 * Drop causes for the WS client samples seen in the prod error log
 * (2026-11-25): hidden tabs, frozen timers, resumed tabs, deploy drains.
 */

import { describe, expect, it } from "vitest";

import type { WsDropEvidence } from "./drop-cause";
import { classifyWsDrop } from "./drop-cause";

const base: WsDropEvidence = {
  code: 1006,
  wasClean: false,
  online: true,
  hiddenAtClose: false,
  connectedForMs: 456_448,
  msSinceVisibilityChange: null,
  msSinceNetworkChange: null,
  maxReconnectTimerOverrunMs: 0,
};

describe("classifyWsDrop", () => {
  it("names a deploy drain before anything else (including iOS 1005 with restart notice)", () => {
    expect(
      classifyWsDrop({ ...base, code: 1012, wasClean: true, hiddenAtClose: true }),
    ).toBe("server-restart");
    expect(
      classifyWsDrop({ ...base, code: 1005, wasClean: true, plannedRestart: true }),
    ).toBe("server-restart");
  });

  it("separates post-park wake handshake failures from cold handshake failures", () => {
    expect(
      classifyWsDrop({
        ...base,
        connectedForMs: null,
        resumedFromBackgroundPark: true,
      }),
    ).toBe("resume-handshake-failed");
    expect(
      classifyWsDrop({
        ...base,
        connectedForMs: null,
        resumedFromBackgroundPark: true,
        handshakeTimedOut: true,
      }),
    ).toBe("resume-handshake-timeout");
  });

  it("reports a close without status before open independently of an upgrade timeout", () => {
    expect(
      classifyWsDrop({ ...base, code: 1005, connectedForMs: null, wasClean: true }),
    ).toBe("handshake-close-without-status");
    expect(classifyWsDrop({ ...base, code: 1005, wasClean: true })).toBe(
      "close-without-status",
    );
    expect(
      classifyWsDrop({
        ...base,
        code: 1005,
        connectedForMs: null,
        handshakeTimedOut: true,
      }),
    ).toBe("handshake-timeout");
  });

  it("separates a failed handshake, offline browser and network change", () => {
    expect(classifyWsDrop({ ...base, connectedForMs: null })).toBe("handshake-failed");
    expect(classifyWsDrop({ ...base, online: false })).toBe("browser-offline");
    expect(classifyWsDrop({ ...base, msSinceNetworkChange: 2_000 })).toBe("network-change");
  });

  it("recognizes explicit hub timeouts and client upgrade deadlines", () => {
    expect(classifyWsDrop({ ...base, code: 4002 })).toBe("heartbeat-timeout");
    expect(
      classifyWsDrop({ ...base, connectedForMs: null, handshakeTimedOut: true }),
    ).toBe("handshake-timeout");
  });

  it("splits hidden tabs by whether timers were suspended", () => {
    expect(
      classifyWsDrop({ ...base, hiddenAtClose: true, maxReconnectTimerOverrunMs: 276_257 }),
    ).toBe("background-suspended");
    expect(classifyWsDrop({ ...base, hiddenAtClose: true, maxReconnectTimerOverrunMs: 295 })).toBe(
      "background-tab",
    );
  });

  it("recognizes a close surfaced right after the tab came back", () => {
    expect(classifyWsDrop({ ...base, msSinceVisibilityChange: 125 })).toBe("detected-on-resume");
  });

  it("names a visible page whose device slept or froze it", () => {
    expect(classifyWsDrop({ ...base, deviceSuspendedMs: 74_000 })).toBe("device-suspended");
    expect(classifyWsDrop({ ...base, msSinceDeviceResume: 4_000 })).toBe("device-suspended");
    expect(classifyWsDrop({ ...base, deviceSuspendedMs: 900, msSinceDeviceResume: 60_000 })).toBe(
      "silent-drop",
    );
  });

  it("leaves visible mid-session cuts as silent drops", () => {
    expect(classifyWsDrop(base)).toBe("silent-drop");
    expect(classifyWsDrop({ ...base, code: 1011, wasClean: true })).toBe("server-close");
  });
});
