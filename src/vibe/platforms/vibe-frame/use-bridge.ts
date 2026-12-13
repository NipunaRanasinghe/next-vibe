/**
 * Vibe Frame - React Hook for Frame-Side Bridge
 *
 * Used inside the iframe to communicate with the parent page.
 * Sets up the postMessage bridge and provides send/listen helpers.
 */

"use client";

import { addWindowListener } from "next-vibe/ui/lib/dom";
import { useCallback, useEffect, useRef, useState } from "react";

import type { WidgetData } from "../../core/utils/json";
import type { FrameToParentMessage, ParentToFrameMessage } from "./types";
import { isFrameMessage, isVibeFrameMessage } from "./types";

interface UseFrameBridgeReturn {
  /** Send a typed message to the parent frame */
  send: (message: FrameToParentMessage) => void;
  /** Last received parent message */
  lastMessage: ParentToFrameMessage | null;
}

/**
 * Hook that manages the frame-side bridge for postMessage communication.
 * Listens for parent messages and provides a send function.
 */
export function useFrameBridge(
  frameId: string,
  onMessage?: (message: ParentToFrameMessage) => void,
): UseFrameBridgeReturn {
  const [lastMessage, setLastMessage] = useState<ParentToFrameMessage | null>(
    null,
  );
  const onMessageRef = useRef(onMessage);

  // Keep the ref pointing at the latest handler without re-subscribing
  useEffect(() => {
    onMessageRef.current = onMessage;
  });

  const send = useCallback((message: FrameToParentMessage): void => {
    parent.postMessage(message, "*");
  }, []);

  useEffect(() => {
    function handleMessage(event: MessageEvent<WidgetData>): void {
      if (!isVibeFrameMessage(event)) {
        return;
      }

      const data = event.data;
      // Only handle parent-to-frame messages (no frameId field)
      if (isFrameMessage(data)) {
        return;
      }

      setLastMessage(data);
      onMessageRef.current?.(data);
    }

    const cleanup = addWindowListener("message", handleMessage);

    // Notify parent that we're ready
    send({ type: "vf:ready", frameId });

    return cleanup;
  }, [frameId, send]);

  return { send, lastMessage };
}
