/**
 * Vibe Frame - Trigger System
 *
 * Data-driven trigger evaluation. Detects scroll, time, exit-intent, click,
 * hover, and viewport conditions. Mirrors widget-engine widget-triggers.ts.
 * Framework-agnostic - no React or Preact dependency.
 */

import {
  addDocumentListener,
  addWindowListener,
  getDocumentScrollHeight,
  getScrollY,
} from "next-vibe/ui/lib/dom";

import type { FrameTriggerConfig } from "./types";

// This is the embed iframe script — it reads window directly rather than via
// next-vibe-ui's screen helpers (which require an EndpointLogger).

// ─── Trigger State ────────────────────────────────────────────────────────────

export interface TriggerState {
  scroll: number; // 0-100 scroll percentage
  time: number; // ms since page load
  clicks: number; // total click count
  moves: number; // debounced mousemove count
  keys: number; // keydown count
  exit: boolean; // mouse left viewport through top
  viewport: { w: number; h: number; mobile: boolean };
}

// ─── Shared State ─────────────────────────────────────────────────────────────
// Global state updated by event listeners, shared across all triggers.
// Using simple mutable object avoids per-trigger listener overhead.

// Initial viewport is zeroed — populated by initSharedState() in the browser.
// Computing it at module load would run on the server during SSR/import.
let sharedState: TriggerState = {
  scroll: 0,
  time: 0,
  clicks: 0,
  moves: 0,
  keys: 0,
  exit: false,
  viewport: { w: 0, h: 0, mobile: false },
};

let sharedStateInitialized = false;
const startTime = Date.now();

function updateViewport(): void {
  const w = window.innerWidth;
  sharedState = {
    ...sharedState,
    viewport: { w, h: window.innerHeight, mobile: w < 768 },
  };
}

function initSharedState(): void {
  if (sharedStateInitialized) {
    return;
  }
  sharedStateInitialized = true;

  // Seed the viewport now that we're in the browser.
  updateViewport();

  // Scroll
  let scrollTimeout: ReturnType<typeof setTimeout>;
  addWindowListener("scroll", () => {
    clearTimeout(scrollTimeout);
    scrollTimeout = setTimeout(() => {
      const scrollHeight = getDocumentScrollHeight() - window.innerHeight;
      if (scrollHeight > 0) {
        sharedState = {
          ...sharedState,
          scroll: Math.round((getScrollY() / scrollHeight) * 100),
        };
      }
    }, 100);
  });

  // Clicks
  addWindowListener("click", () => {
    sharedState = { ...sharedState, clicks: sharedState.clicks + 1 };
  });

  // Mouse moves (debounced)
  let moveTimeout: ReturnType<typeof setTimeout>;
  addWindowListener("mousemove", () => {
    clearTimeout(moveTimeout);
    moveTimeout = setTimeout(() => {
      sharedState = { ...sharedState, moves: sharedState.moves + 1 };
    }, 50);
  });

  // Keys
  addWindowListener("keydown", () => {
    sharedState = { ...sharedState, keys: sharedState.keys + 1 };
  });

  // Exit intent - mouse leaves through top of viewport
  addDocumentListener("mouseleave", (event) => {
    if (event.clientY <= 0) {
      sharedState = { ...sharedState, exit: true };
    }
  });

  // Viewport changes
  addWindowListener("resize", updateViewport);

  // Time - updated every second
  setInterval(() => {
    sharedState = { ...sharedState, time: Date.now() - startTime };
  }, 1000);
}

// ─── Trigger Setup ────────────────────────────────────────────────────────────

/**
 * Set up a trigger that fires a callback when the condition is met.
 * Returns a cleanup function to remove all event listeners.
 *
 * Mirrors widget-engine behavior/widget-triggers.ts evaluateTrigger().
 */
export function setupTrigger(
  config: FrameTriggerConfig,
  onTrigger: () => void,
): () => void {
  // Initialize shared state tracking on first trigger setup
  initSharedState();

  switch (config.type) {
    case "immediate":
      onTrigger();
      return noop;

    case "scroll":
      return scrollTrigger(config.scrollPercent ?? 50, onTrigger);

    case "time":
      return timeTrigger(config.delayMs ?? 3000, onTrigger);

    case "exit-intent":
      return exitIntentTrigger(onTrigger);

    case "click":
      return clickTrigger(config.selector ?? "", onTrigger);

    case "hover":
      return hoverTrigger(config.selector ?? "", onTrigger);

    case "viewport":
      return viewportTrigger(config, onTrigger);

    default:
      onTrigger();
      return noop;
  }
}

const noop = (): void => undefined;

// ─── Scroll Trigger ──────────────────────────────────────────────────────────

function scrollTrigger(percent: number, callback: () => void): () => void {
  let fired = false;

  function check(): void {
    if (fired) {
      return;
    }
    if (sharedState.scroll >= percent) {
      fired = true;
      callback();
    }
  }

  // Poll - relies on shared state being updated by scroll listener
  const interval = setInterval(check, 200);

  // Check immediately (page may already be scrolled)
  const scrollHeight = getDocumentScrollHeight() - window.innerHeight;
  if (scrollHeight > 0) {
    const current = Math.round((getScrollY() / scrollHeight) * 100);
    if (current >= percent) {
      fired = true;
      clearInterval(interval);
      callback();
      return noop;
    }
  }

  return () => clearInterval(interval);
}

// ─── Time Trigger ────────────────────────────────────────────────────────────

function timeTrigger(delayMs: number, callback: () => void): () => void {
  const timer = setTimeout(callback, delayMs);
  return () => clearTimeout(timer);
}

// ─── Exit Intent Trigger ─────────────────────────────────────────────────────

function exitIntentTrigger(callback: () => void): () => void {
  let fired = false;

  function onMouseLeave(event: MouseEvent): void {
    if (fired) {
      return;
    }
    if (event.clientY <= 0) {
      fired = true;
      callback();
    }
  }

  return addDocumentListener("mouseleave", onMouseLeave);
}

// ─── Click Trigger ───────────────────────────────────────────────────────────

function clickTrigger(selector: string, callback: () => void): () => void {
  if (!selector) {
    return noop;
  }

  function onClick(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(selector)) {
      callback();
    }
  }

  return addDocumentListener("click", onClick);
}

// ─── Hover Trigger ───────────────────────────────────────────────────────────

function hoverTrigger(selector: string, callback: () => void): () => void {
  if (!selector) {
    return noop;
  }

  let fired = false;

  function onMouseEnter(event: Event): void {
    if (fired) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(selector)) {
      fired = true;
      callback();
    }
  }

  return addDocumentListener("mouseover", onMouseEnter);
}

// ─── Viewport Trigger ────────────────────────────────────────────────────────

function viewportTrigger(
  config: FrameTriggerConfig,
  callback: () => void,
): () => void {
  let fired = false;

  function check(): void {
    if (fired) {
      return;
    }
    const { w, h, mobile } = sharedState.viewport;

    const widthOk =
      !config.viewportWidth ||
      (w >= config.viewportWidth[0] && w <= config.viewportWidth[1]);

    const heightOk =
      !config.viewportHeight ||
      (h >= config.viewportHeight[0] && h <= config.viewportHeight[1]);

    const deviceOk =
      !config.deviceType ||
      (config.deviceType === "mobile" && mobile) ||
      (config.deviceType === "desktop" && !mobile);

    if (widthOk && heightOk && deviceOk) {
      fired = true;
      callback();
    }
  }

  // Check immediately + on resize
  check();
  if (fired) {
    return noop;
  }

  const handler = (): void => check();
  return addWindowListener("resize", handler);
}
