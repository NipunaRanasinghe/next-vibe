import { parseError } from "next-vibe/core/utils/parse-error";
import {
  handleChunkLoadFailure,
  isChunkLoadError,
} from "next-vibe/logger/chunk-reload";
import type { EndpointLogger } from "next-vibe/logger/types";
import {
  addDocumentListener,
  addWindowListener,
  getVisibilityState,
} from "next-vibe/ui/lib/dom";
import { isOnline } from "next-vibe/ui/lib/media";

import type { IconComponent } from "./icons";

export interface LazyIconLoadResult {
  component: IconComponent;
  cacheable: boolean;
}

/**
 * Load a lazy icon chunk, retrying once when the tab returns visible and online
 * if a ChunkLoadError happens while backgrounded or offline (Android Chrome
 * cuts background tab fetches, prod 2RatLLMgQ2ooUL3v). Visible/online chunk
 * failures and non-chunk errors still report immediately.
 */
export function startLazyIconLoad({
  registryValue,
  logger,
  load,
  missingFallback,
  errorFallback,
  onResolved,
  getVisibility = getVisibilityState,
  checkOnline = isOnline,
  onVisibilityChange = (cb: () => void): (() => void) =>
    addDocumentListener("visibilitychange", cb),
  onOnline = (cb: () => void): (() => void) => addWindowListener("online", cb),
  onChunkFailure = handleChunkLoadFailure,
}: {
  registryValue: string;
  logger: EndpointLogger;
  load: (name: string) => Promise<{ [key: string]: IconComponent }>;
  missingFallback: IconComponent;
  errorFallback: IconComponent;
  onResolved: (result: LazyIconLoadResult) => void;
  getVisibility?: () => ReturnType<typeof getVisibilityState>;
  checkOnline?: () => ReturnType<typeof isOnline>;
  onVisibilityChange?: (cb: () => void) => () => void;
  onOnline?: (cb: () => void) => () => void;
  onChunkFailure?: typeof handleChunkLoadFailure;
}): () => void {
  let cancelled = false;
  let retriedAfterDefer = false;
  let stopWaiting: (() => void) | null = null;

  const cleanupWait = (): void => {
    stopWaiting?.();
    stopWaiting = null;
  };

  const isBackgroundOrOffline = (): boolean =>
    getVisibility() === "hidden" || !checkOnline();

  const attempt = async (): Promise<void> => {
    try {
      const iconModule = await load(registryValue);
      if (cancelled) {
        return;
      }
      const IconComp = iconModule[registryValue];
      if (!IconComp) {
        logger.warn("Icon library has no export for registered icon", {
          component: "Icon",
          operation: "loadIcon",
          icon: registryValue,
        });
      }
      onResolved(
        IconComp
          ? { component: IconComp, cacheable: true }
          : { component: missingFallback, cacheable: false },
      );
    } catch (error) {
      if (cancelled) {
        return;
      }
      const parsed = parseError(error);
      if (isChunkLoadError(parsed)) {
        if (!retriedAfterDefer && isBackgroundOrOffline()) {
          retriedAfterDefer = true;
          const retryWhenReady = (): void => {
            if (cancelled || isBackgroundOrOffline()) {
              return;
            }
            cleanupWait();
            void attempt();
          };
          const stopVis = onVisibilityChange(retryWhenReady);
          const stopOnline = onOnline(retryWhenReady);
          stopWaiting = (): void => {
            stopVis();
            stopOnline();
          };
          retryWhenReady();
          return;
        }
        onChunkFailure(logger, {
          source: "icon-loader",
          error: parsed,
          level: "warn",
          context: {
            component: "Icon",
            operation: "loadIcon",
            icon: registryValue,
          },
        });
      } else {
        logger.warn("Icon library failed to load", {
          component: "Icon",
          operation: "loadIcon",
          icon: registryValue,
          error: parsed.message,
        });
      }
      onResolved({ component: errorFallback, cacheable: false });
    }
  };

  void attempt();

  return (): void => {
    cancelled = true;
    cleanupWait();
  };
}
