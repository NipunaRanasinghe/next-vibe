/**
 * One-word cause for a WebSocket outage, attached to every client drop
 * report. Each error-log pass used to re-derive it by hand from a dozen
 * fields (hiddenAtClose, timer overrun, visibility and network timing);
 * the classification makes each occurrence explain itself.
 */

/** Close code our server sends when it drains for a deploy or restart. */
export const WS_SERVICE_RESTART_CODE = 1012;

/** The browser replaced a socket whose negotiated heartbeat went silent. */
export const WS_BROWSER_HEARTBEAT_STALE_CODE = 4004;

/** RFC 6455 uses 1005 locally when a Close frame carries no status. */
const WS_CLOSE_WITHOUT_STATUS = 1005;

/** A reconnect timer firing this late means the tab or device was suspended. */
const SUSPENDED_TIMER_OVERRUN_MS = 10_000;
/** A close this soon after a network change is attributed to the change. */
const NETWORK_CHANGE_WINDOW_MS = 15_000;
/** A close this soon after the tab became visible was detected on resume. */
const RESUME_WINDOW_MS = 3_000;
/**
 * The page's own liveness timer stopped this long: the device slept or froze
 * the page (laptop lid, screen lock, occluded window) while it still counted
 * as visible. The server stopped getting pongs and closed the socket.
 */
export const DEVICE_SUSPEND_MIN_MS = 10_000;
/** A close this soon after such a suspend ended is attributed to it. */
const DEVICE_RESUME_WINDOW_MS = 15_000;

export type WsDropCause =
  | "server-restart"
  | "heartbeat-timeout"
  | "heartbeat-silent"
  | "resume-handshake-timeout"
  | "resume-handshake-failed"
  | "handshake-timeout"
  | "handshake-failed"
  | "handshake-close-without-status"
  | "browser-offline"
  | "network-change"
  | "background-suspended"
  | "background-tab"
  | "detected-on-resume"
  | "device-suspended"
  | "going-away"
  | "close-without-status"
  | "server-close"
  | "silent-drop";

export interface WsDropEvidence {
  code: number;
  plannedRestart?: boolean;
  resumedFromBackgroundPark?: boolean;
  handshakeTimedOut?: boolean;
  wasClean: boolean;
  online: boolean;
  hiddenAtClose: boolean;
  /** null = the socket never opened */
  connectedForMs: number | null;
  msSinceVisibilityChange: number | null;
  msSinceNetworkChange: number | null;
  maxReconnectTimerOverrunMs: number;
  /**
   * How long the page's liveness timer had stopped right before the close
   * (null = it kept ticking), and how long ago the last such suspend ended.
   */
  deviceSuspendedMs?: number | null;
  msSinceDeviceResume?: number | null;
}

export function classifyWsDrop(drop: WsDropEvidence): WsDropCause {
  if (drop.code === WS_SERVICE_RESTART_CODE || drop.plannedRestart) {
    return "server-restart";
  }
  // The hub sends 4002 when its inbound heartbeat deadline expires. The
  // browser can receive that frame even if the closing handshake fails.
  if (drop.code === 4002) {
    return "heartbeat-timeout";
  }
  if (drop.code === WS_BROWSER_HEARTBEAT_STALE_CODE) {
    return "heartbeat-silent";
  }
  if (drop.connectedForMs === null) {
    if (drop.code === WS_CLOSE_WITHOUT_STATUS && !drop.handshakeTimedOut) {
      return "handshake-close-without-status";
    }
    if (drop.resumedFromBackgroundPark) {
      return drop.handshakeTimedOut
        ? "resume-handshake-timeout"
        : "resume-handshake-failed";
    }
    return drop.handshakeTimedOut ? "handshake-timeout" : "handshake-failed";
  }
  if (!drop.online) {
    return "browser-offline";
  }
  if (
    drop.msSinceNetworkChange !== null &&
    drop.msSinceNetworkChange < NETWORK_CHANGE_WINDOW_MS
  ) {
    return "network-change";
  }
  if (drop.hiddenAtClose) {
    // Hidden tabs get throttled or frozen (mobile background, laptop lid):
    // the browser stops answering pings and the server closes the socket.
    return drop.maxReconnectTimerOverrunMs >= SUSPENDED_TIMER_OVERRUN_MS
      ? "background-suspended"
      : "background-tab";
  }
  if (
    drop.msSinceVisibilityChange !== null &&
    drop.msSinceVisibilityChange < RESUME_WINDOW_MS
  ) {
    // The socket died while the tab was hidden; the browser only surfaced
    // the close once the tab came back.
    return "detected-on-resume";
  }
  if (
    (drop.deviceSuspendedMs ?? 0) >= DEVICE_SUSPEND_MIN_MS ||
    (drop.msSinceDeviceResume !== null &&
      drop.msSinceDeviceResume !== undefined &&
      drop.msSinceDeviceResume < DEVICE_RESUME_WINDOW_MS)
  ) {
    // Visible, but the device slept or froze the page: no pongs, so the
    // server closed the socket, and the browser surfaced it on wake.
    return "device-suspended";
  }
  if (drop.wasClean && drop.code === 1001) {
    return "going-away";
  }
  if (drop.code === WS_CLOSE_WITHOUT_STATUS) {
    return "close-without-status";
  }
  if (drop.wasClean) {
    return "server-close";
  }
  // Visible, online, no recent network or visibility change: a real
  // mid-session cut (edge, proxy, NAT timeout or server stall).
  return "silent-drop";
}
