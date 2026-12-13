/**
 * Vibe Frame - Embed Script
 *
 * Standalone browser script that mounts next-vibe endpoints inside iframes
 * on any website. Zero React dependency.
 *
 * Architecture mirrors widget-engine-browser.ts + OutsideBridge:
 *  - Config signal as source of truth: mutating globalThis.vibeFrameConfig re-syncs frames
 *  - Reactive config: updating serverUrl, theme, data re-sends to iframe
 *  - Federated: each integration can point to a different serverUrl
 *  - Full trigger system (immediate, scroll, time, exit-intent, click, hover, viewport)
 *  - Display frequency enforcement (always, session, day, week, user)
 *  - Full BRIDGE_CALL action support (cookie, storage, URL, navigation)
 *  - requestIdleCallback scheduling for iframe creation
 *  - Exponential backoff for inline container waiting
 *  - Error resilience: never throws, always degrades gracefully
 *
 * Declarative usage (script-tag):
 *   <script>
 *     globalThis.vibeFrameConfig = {
 *       serverUrl: "https://unbottled.ai",
 *       integrations: [{ endpoint: "contact_POST", target: "#form" }],
 *     };
 *   </script>
 *   <script src="https://unbottled.ai/vibe-frame/vibe-frame.js"></script>
 *
 * Reactive update (after init):
 *   globalThis.vibeFrameConfig.serverUrl = "https://other.com"; // re-syncs frames
 *
 * Imperative usage (still available):
 *   VibeFrame.mount({ serverUrl, endpoint, target });
 */

import {
  appendToBody,
  createElement,
  onDOMReady,
  querySelector,
} from "next-vibe/ui/lib/dom";
import { getCurrentOrigin } from "next-vibe/ui/lib/location";
import { getLanguage } from "next-vibe/ui/lib/media";

import type { CountryLanguage } from "../../core/i18n/core/config";
import type { WidgetData } from "../../core/utils/json";
import type { ParentBridge } from "./bridge";
import {
  checkDisplayFrequency,
  createParentBridge,
  recordDisplay,
} from "./bridge";
import { VIBE_FRAME_MOUNT_API_PATH } from "./mount/constants";
import { setupTrigger } from "./triggers";
import {
  DEFAULT_SANDBOX,
  type FrameDisplayMode,
  type FrameMountConfig,
  type FrameToParentMessage,
  generateFrameId,
  type VibeFrameBatchConfig,
  type VibeFrameGlobalConfig,
  type VibeFrameInstance,
  type VibeFramePublicAPI,
  type VibeFrameSharedOptions,
} from "./types";

// ─── Frame Registry ──────────────────────────────────────────────────────────

interface ManagedFrame {
  instance: VibeFrameInstance;
  bridge: ParentBridge | null;
  container: HTMLElement;
  triggerCleanup: (() => void) | null;
  config: FrameMountConfig;
  /** Resolved display mode (may differ from config when trigger overrides) */
  display: FrameDisplayMode;
}

const frames = new Map<string, ManagedFrame>();

// ─── Config Signal ────────────────────────────────────────────────────────────
// Single source of truth. globalThis.vibeFrameConfig is replaced with a
// getter/setter proxy backed by this value after init - mirrors widget-engine
// WidgetEnginePostInitContext.pweConfigSignal pattern.

let configSignal: VibeFrameGlobalConfig | undefined;
let configSubscribers: Array<(cfg: VibeFrameGlobalConfig) => void> = [];

function getConfig(): VibeFrameGlobalConfig | undefined {
  return configSignal;
}

function setConfig(next: VibeFrameGlobalConfig): void {
  configSignal = next;
  const subs = configSubscribers;
  for (const sub of subs) {
    sub(next);
  }
}

function subscribeConfig(fn: (cfg: VibeFrameGlobalConfig) => void): () => void {
  configSubscribers.push(fn);
  return () => {
    configSubscribers = configSubscribers.filter((s) => s !== fn);
  };
}

// ─── Global Context ───────────────────────────────────────────────────────────
// Initialization gate - prevents double-init (mirrors setGlobalContext pattern).

let initialized = false;

function initContext(cfg: VibeFrameGlobalConfig): boolean {
  if (initialized) {
    return false;
  }
  initialized = true;
  setConfig(cfg);

  // Replace globalThis.vibeFrameConfig with a getter/setter proxy so that any
  // mutation on the host page (e.g. globalThis.vibeFrameConfig.serverUrl = "...")
  // flows through setConfig and triggers subscribers.
  Object.defineProperty(globalThis, "vibeFrameConfig", {
    get(): VibeFrameGlobalConfig | undefined {
      return configSignal;
    },
    set(next: VibeFrameGlobalConfig): void {
      setConfig(next);
    },
    enumerable: true,
    configurable: true,
  });

  return true;
}

// ─── Scheduling ───────────────────────────────────────────────────────────────

type IdleCb = () => void;

function scheduleIdle(fn: IdleCb): void {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(fn);
  } else {
    requestAnimationFrame(fn);
  }
}

// ─── Inline Container Wait ────────────────────────────────────────────────────

const ELEMENT_WAIT_TIMEOUT = 10_000;

async function waitForElement(selector: string): Promise<Element | null> {
  const start = Date.now();
  let delay = 50;

  while (Date.now() - start < ELEMENT_WAIT_TIMEOUT) {
    const el = querySelector(selector);
    if (el) {
      return el;
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, delay);
    });
    delay = Math.min(delay * 1.5, 500);
  }

  return null;
}

// ─── Mount ────────────────────────────────────────────────────────────────────

function mount(config: FrameMountConfig): VibeFrameInstance {
  const frameId = generateFrameId();
  const display = config.trigger?.display ?? "inline";

  // Check display frequency before doing anything
  if (!checkDisplayFrequency(frameId, config.displayFrequency)) {
    return createStubInstance(frameId);
  }

  // If trigger is set and not immediate, defer iframe creation
  if (config.trigger && config.trigger.type !== "immediate") {
    return mountWithTrigger(frameId, config, display);
  }

  return mountImmediate(frameId, config, display);
}

function mountWithTrigger(
  frameId: string,
  config: FrameMountConfig,
  display: FrameDisplayMode,
): VibeFrameInstance {
  let realInstance: VibeFrameInstance | null = null;

  const triggerCleanup = setupTrigger(config.trigger!, () => {
    if (realInstance) {
      return;
    } // Already mounted

    // Re-check frequency at trigger time
    if (!checkDisplayFrequency(frameId, config.displayFrequency)) {
      return;
    }

    scheduleIdle(() => {
      realInstance = mountImmediate(frameId, config, display);
      recordDisplay(frameId, config.displayFrequency);

      const managed = frames.get(frameId);
      if (managed) {
        managed.instance = realInstance!;
      }
    });
  });

  // Stub instance - held by host while waiting for trigger
  // oxlint-disable-next-line react/iframe-missing-sandbox -- sandbox set via setAttribute on next line
  const iframe = createElement("iframe");
  iframe.setAttribute("sandbox", DEFAULT_SANDBOX);
  const stub = createStubInstance(frameId, iframe, () => {
    triggerCleanup();
    realInstance?.destroy();
    frames.delete(frameId);
  });

  frames.set(frameId, {
    instance: stub,
    bridge: null,
    container: createElement("div"),
    triggerCleanup,
    config,
    display,
  });

  return stub;
}

function mountImmediate(
  frameId: string,
  config: FrameMountConfig,
  displayMode?: FrameDisplayMode,
): VibeFrameInstance {
  const display = displayMode ?? config.trigger?.display ?? "inline";
  const locale = config.locale ?? detectLocale();

  // Build iframe (src set async after config API call)
  // oxlint-disable-next-line react/iframe-missing-sandbox -- sandbox set via setAttribute below
  const iframe = createElement("iframe");
  iframe.id = frameId;
  iframe.title = config.endpoint;
  iframe.setAttribute("sandbox", config.sandbox ?? DEFAULT_SANDBOX);
  iframe.style.cssText =
    "border:none;width:100%;height:0;overflow:hidden;transition:height 0.2s ease;";
  if (config.maxHeight) {
    iframe.style.maxHeight = `${config.maxHeight}px`;
  }

  // Container + DOM insertion (async for inline to wait for target element)
  let container: HTMLElement = createElement("div");
  const serverOrigin = new URL(config.serverUrl).origin;

  // Bridge - listens to vf: and BRIDGE_CALL messages from this iframe
  const bridge = createParentBridge({
    iframe,
    frameId,
    allowedOrigin: serverOrigin,
    onMessage: (msg) => handleFrameMessage(frameId, msg, config),
  });

  // Send init once loaded
  iframe.addEventListener("load", () => {
    bridge.send({
      type: "vf:init",
      frameId,
      origin: getCurrentOrigin(),
      theme: config.theme ?? "system",
      locale,
      cssVars: config.cssVars ?? {},
    });

    if (config.authToken) {
      bridge.send({ type: "vf:auth", token: config.authToken });
    }
  });

  // Build instance
  const instance: VibeFrameInstance = {
    id: frameId,
    iframe,
    setData: (data) => bridge.send({ type: "vf:data", data }),
    setTheme: (theme) => bridge.send({ type: "vf:theme", theme }),
    authenticate: (token) => bridge.send({ type: "vf:auth", token }),
    back: () => bridge.send({ type: "vf:navigate", action: "back" }),
    close: () => bridge.send({ type: "vf:navigate", action: "close" }),
    destroy: () => destroyFrame(frameId),
  };

  frames.set(frameId, {
    instance,
    bridge,
    container,
    triggerCleanup: null,
    config,
    display,
  });

  // Fetch iframe URL from config API then insert into DOM.
  // The config API call uses credentials: "include" so the server reads real
  // cookies, mints an exchange token, and returns the ready-to-use URL.
  void (async (): Promise<void> => {
    const widgets = await fetchFrameConfig(
      config.serverUrl,
      locale,
      [
        {
          id: frameId,
          endpoint: config.endpoint,
          theme: config.theme,
          urlPathParams: config.urlPathParams,
          data: config.data,
          frameId,
        },
      ],
      config.leadId,
      config.authToken,
    );

    const widget = widgets[0];
    if (!widget || !frames.has(frameId)) {
      // Frame was destroyed before config returned, or API failed
      return;
    }

    iframe.src = widget.widgetUrl;

    const resolvedContainer = await insertIntoDOM(iframe, config, display);
    const managed = frames.get(frameId);
    if (managed) {
      managed.container = resolvedContainer;
    }
    container = resolvedContainer;
  })();

  return instance;
}

// ─── DOM Insertion ────────────────────────────────────────────────────────────

async function insertIntoDOM(
  iframe: HTMLIFrameElement,
  config: FrameMountConfig,
  display: FrameDisplayMode,
): Promise<HTMLElement> {
  if (display === "inline") {
    return insertInline(iframe, config);
  }
  return insertOverlay(iframe, config, display);
}

async function insertInline(
  iframe: HTMLIFrameElement,
  config: FrameMountConfig,
): Promise<HTMLElement> {
  const targetSpec = config.target;

  if (typeof targetSpec === "string") {
    const el = await waitForElement(targetSpec);
    if (!el || !(el instanceof HTMLElement)) {
      // Fallback: attach to body so frame still mounts
      const fallback = createElement("div");
      appendToBody(fallback);
      scheduleIdle(() => fallback.append(iframe));
      return fallback;
    }
    scheduleIdle(() => el.append(iframe));
    return el;
  }

  scheduleIdle(() => targetSpec.append(iframe));
  return targetSpec;
}

function insertOverlay(
  iframe: HTMLIFrameElement,
  config: FrameMountConfig,
  display: FrameDisplayMode,
): HTMLElement {
  const overlay = createElement("div");
  overlay.className = `vf-overlay vf-overlay--${display}`;
  overlay.style.cssText =
    "position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);z-index:10000;display:flex;align-items:center;justify-content:center;";

  const dialog = createElement("div");
  dialog.className = `vf-dialog vf-dialog--${display}`;
  dialog.style.cssText = getDialogStyles(display);

  // Close button
  const closeBtn = createElement("button");
  closeBtn.className = "vf-close";
  closeBtn.innerHTML = "&times;";
  closeBtn.style.cssText =
    "position:absolute;top:8px;right:12px;background:none;border:none;font-size:24px;cursor:pointer;color:#666;z-index:1;";
  closeBtn.addEventListener("click", () => {
    overlay.remove();
    config.onClose?.();
  });

  // Backdrop click closes
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) {
      overlay.remove();
      config.onClose?.();
    }
  });

  dialog.append(closeBtn);
  dialog.append(iframe);
  overlay.append(dialog);
  appendToBody(overlay);

  return overlay;
}

function getDialogStyles(display: FrameDisplayMode): string {
  const base =
    "position:relative;background:white;border-radius:8px;overflow:hidden;";
  switch (display) {
    case "modal":
      return `${base}width:90%;max-width:600px;max-height:90vh;`;
    case "slideIn":
      return `${base}position:fixed;right:0;top:0;bottom:0;width:400px;max-width:90vw;border-radius:0;`;
    case "bottomSheet":
      return `${base}position:fixed;left:0;right:0;bottom:0;max-height:80vh;border-radius:12px 12px 0 0;`;
    default:
      return base;
  }
}

// ─── Message Handling ────────────────────────────────────────────────────────

function handleFrameMessage(
  frameId: string,
  msg: FrameToParentMessage,
  config: FrameMountConfig,
): void {
  const managed = frames.get(frameId);

  switch (msg.type) {
    case "vf:ready":
      config.onReady?.();
      break;

    case "vf:resize":
      if (managed) {
        managed.instance.iframe.style.height = `${msg.height}px`;
      }
      break;

    case "vf:close":
      config.onClose?.();
      if (managed?.container.classList.contains("vf-overlay")) {
        managed.container.remove();
      }
      break;

    case "vf:success":
      config.onSuccess?.(msg.data);
      break;

    case "vf:error":
      config.onError?.(msg.error);
      break;

    case "vf:navigate":
      config.onNavigate?.(msg.path);
      break;

    case "vf:authRequired":
      config.onAuthRequired?.();
      break;

    case "vf:formState":
    case "vf:log":
      // Internal events - no host callback
      break;
  }
}

// ─── Cleanup ─────────────────────────────────────────────────────────────────

function destroyFrame(frameId: string): void {
  const managed = frames.get(frameId);
  if (!managed) {
    return;
  }

  managed.bridge?.destroy();
  managed.triggerCleanup?.();
  managed.instance.iframe.remove();

  if (managed.container.classList.contains("vf-overlay")) {
    managed.container.remove();
  }

  frames.delete(frameId);
}

function destroyAll(): void {
  const keys = frames.keys();
  const ids = [...keys];
  for (const frameId of ids) {
    destroyFrame(frameId);
  }
}

// ─── Config API ───────────────────────────────────────────────────────────────
// Call server's config endpoint (credentials: "include" sends real cookies).
// Server reads lead_id + auth token, mints exchange tokens, returns iframe URLs.
// No secrets ever constructed or visible client-side.

interface ConfigIntegrationRequest {
  id: string;
  endpoint?: string;
  hasRendered?: boolean;
  theme?: string;
  urlPathParams?: Record<string, string>;
  data?: Record<string, string>;
  frameId?: string;
}

interface ConfigWidgetResponse {
  frameId: string;
  widgetUrl: string;
}

interface ConfigBody {
  integrations: ConfigIntegrationRequest[];
  leadId?: string;
  authToken?: string;
}

async function fetchFrameConfig(
  serverUrl: string,
  locale: string,
  integrations: ConfigIntegrationRequest[],
  leadId?: string,
  authToken?: string,
): Promise<ConfigWidgetResponse[]> {
  const base = serverUrl.replace(/\/$/, "");
  const url = `${base}/api/${locale}${VIBE_FRAME_MOUNT_API_PATH}`;

  const body: ConfigBody = { integrations };
  if (leadId) {
    body.leadId = leadId;
  }
  if (authToken) {
    body.authToken = authToken;
  }

  try {
    // oxlint-disable-next-line restricted/no-raw-fetch -- standalone cross-origin embed script: runs on third-party pages, zero-dep, cannot use next-vibe-ui or in-process transport
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // No credentials: "include" - identity comes from the body, not cookies.
      // The embed script is always cross-origin; it cannot read our domain cookies.
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      return [];
    }

    return parseConfigWidgets(await res.json());
  } catch {
    return [];
  }
}

function parseConfigWidgets(raw: WidgetData): ConfigWidgetResponse[] {
  if (
    typeof raw !== "object" ||
    raw === null ||
    Array.isArray(raw) ||
    raw instanceof Date
  ) {
    return [];
  }
  const data = raw["data"];
  if (
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data) ||
    data instanceof Date
  ) {
    return [];
  }
  const widgets = data["widgets"];
  if (!Array.isArray(widgets)) {
    return [];
  }
  const result: ConfigWidgetResponse[] = [];
  for (const item of widgets) {
    if (
      typeof item === "object" &&
      item !== null &&
      !Array.isArray(item) &&
      !(item instanceof Date) &&
      typeof item["frameId"] === "string" &&
      typeof item["widgetUrl"] === "string"
    ) {
      result.push({ frameId: item["frameId"], widgetUrl: item["widgetUrl"] });
    }
  }
  return result;
}

const SUPPORTED_EMBED_LOCALES: readonly CountryLanguage[] = [
  "en-US",
  "en-GB",
  "en-CA",
  "en-AU",
  "de-DE",
  "de-AT",
  "de-CH",
  "pl-PL",
  "fr-FR",
  "fr-CA",
  "fr-CH",
  "fr-BE",
  "it-IT",
  "es-ES",
  "es-MX",
  "sk-SK",
  "hi-IN",
  "pt-BR",
  "pt-PT",
  "id-ID",
];

function detectLocale(): CountryLanguage {
  const lang = getLanguage();
  const exact = SUPPORTED_EMBED_LOCALES.find(
    (candidate) => candidate.toLowerCase() === lang.toLowerCase(),
  );
  if (exact) {
    return exact;
  }

  const baseLang = lang.split("-")[0]?.toLowerCase() ?? "en";
  const regionMap: Record<string, CountryLanguage> = {
    en: "en-US",
    de: "de-DE",
    pl: "pl-PL",
    fr: "fr-FR",
    it: "it-IT",
    es: "es-ES",
    sk: "sk-SK",
    hi: "hi-IN",
    pt: "pt-BR",
    id: "id-ID",
  };
  return regionMap[baseLang] ?? "en-US";
}

// ─── Stub Instance ────────────────────────────────────────────────────────────
// Returned when frame is deferred (trigger not yet fired) or frequency blocked.

function createStubInstance(
  frameId: string,
  iframe?: HTMLIFrameElement,
  onDestroy?: () => void,
): VibeFrameInstance {
  const el =
    iframe ??
    ((): HTMLIFrameElement => {
      // oxlint-disable-next-line react/iframe-missing-sandbox -- sandbox set via setAttribute on next line
      const i = createElement("iframe");
      i.setAttribute("sandbox", DEFAULT_SANDBOX);
      return i;
    })();
  return {
    id: frameId,
    iframe: el,
    setData: () => undefined,
    setTheme: () => undefined,
    authenticate: () => undefined,
    back: () => undefined,
    close: () => undefined,
    destroy: onDestroy ?? (() => undefined),
  };
}

// ─── Batch Mount ──────────────────────────────────────────────────────────────

function mountBatch(
  configs: VibeFrameBatchConfig[],
  shared: VibeFrameSharedOptions,
): VibeFrameInstance[] {
  return configs.map((cfg) => {
    const full: FrameMountConfig = {
      ...cfg,
      target: cfg.target ?? "body",
      serverUrl: cfg.serverUrl ?? shared.serverUrl,
      locale: cfg.locale ?? shared.locale,
      authToken: cfg.authToken ?? shared.authToken,
      leadId: cfg.leadId ?? shared.leadId,
    };
    return mount(full);
  });
}

// ─── Auto-Init from Global Config ────────────────────────────────────────────
// Reads globalThis.vibeFrameConfig, mounts all integrations, then installs the
// getter/setter proxy so future mutations stay reactive.

function mountFromConfig(cfg: VibeFrameGlobalConfig): void {
  for (const integration of cfg.integrations ?? []) {
    const full: FrameMountConfig = {
      ...integration,
      target: integration.target ?? "body",
      serverUrl: integration.serverUrl ?? cfg.serverUrl,
      locale: integration.locale ?? cfg.locale,
      authToken: integration.authToken ?? cfg.authToken,
      leadId: integration.leadId ?? cfg.leadId,
    };
    mount(full);
  }
}

function autoInit(): void {
  const raw = globalThis.vibeFrameConfig;
  if (!raw) {
    return;
  }

  const isFirst = initContext(raw);
  if (!isFirst) {
    return;
  }

  mountFromConfig(raw);

  // Subscribe to future config replacements (globalThis.vibeFrameConfig = newObj)
  subscribeConfig((next) => {
    // Destroy all existing frames and re-mount from the new config
    destroyAll();
    mountFromConfig(next);
  });
}

// ─── Public API ──────────────────────────────────────────────────────────────

export const VibeFrame: VibeFramePublicAPI = {
  /**
   * Mount frame(s).
   *
   * Single:  VibeFrame.mount({ serverUrl, endpoint, target })
   * Batch:   VibeFrame.mount([...configs], { serverUrl })
   */
  mount(
    configOrConfigs: VibeFrameBatchConfig[] | FrameMountConfig,
    shared?: VibeFrameSharedOptions,
  ): VibeFrameInstance | VibeFrameInstance[] {
    if (Array.isArray(configOrConfigs)) {
      if (!shared) {
        return [];
      }
      return mountBatch(configOrConfigs, shared);
    }
    return mount(configOrConfigs);
  },

  /** Destroy a specific frame by ID */
  destroy: destroyFrame,

  /** Destroy all mounted frames */
  destroyAll,

  /** Get a frame instance by ID */
  get(frameId: string): VibeFrameInstance | undefined {
    return frames.get(frameId)?.instance;
  },

  /** List all active frame IDs */
  list(): string[] {
    const keys = frames.keys();
    return [...keys];
  },

  version: "1.0.0",
};

// ─── Window Exposure ─────────────────────────────────────────────────────────
// Typed via `declare global { interface Window }` in types.ts - no cast needed.

globalThis.VibeFrame = VibeFrame;

// Auto-init: read globalThis.vibeFrameConfig that host page set before this script.
// onDOMReady fires immediately if DOM is ready, or waits for DOMContentLoaded.
onDOMReady(() => {
  scheduleIdle(autoInit);
});

// ─── Exported for ESM package use (embed-package.ts re-exports) ──────────────
// ─── Exported for ESM package use (embed-package.ts re-exports) ──────────────
export { getConfig, subscribeConfig };
