/**
 * Preview popup component for >>references in flat message view
 */

"use client";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { DivRefObject } from "next-vibe/ui/components/div";
import { Div } from "next-vibe/ui/components/div";
import { Span } from "next-vibe/ui/components/span";
import { useWindowSize } from "next-vibe/ui/hooks/use-window-size";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import type { JSX } from "react";
import { useCallback, useState } from "react";

import { getIdColor } from "@/_pages/chat/lib/utils/formatting";

import type { ChatMessage } from "../../../../../db";
import { ChatMessageRole } from "../../../../../enum";
import { scopedTranslation } from "../../i18n";

const MARGIN = 8; // px gap from viewport edges

interface MessagePreviewProps {
  message: ChatMessage;
  shortId: string;
  position: { x: number; y: number };
  locale: CountryLanguage;
  rootFolderId: DefaultFolderId;
}

/**
 * Preview popup that appears when hovering over message references (>>123).
 * Clamped to stay within the viewport horizontally and flips below the anchor
 * if there's not enough space above.
 */
export function MessagePreview({
  message,
  shortId,
  position,
  locale,
  rootFolderId,
}: MessagePreviewProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const idColor = getIdColor(shortId);
  const isUser = message.role === ChatMessageRole.USER;

  // Measure the popup once it is attached; position is derived during render
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const refCallback = useCallback((node: DivRefObject | null) => {
    if (!node) {
      return;
    }
    const { width, height } = node.getBoundingClientRect();
    setSize({ width, height });
  }, []);
  const { width: vw, height: vh } = useWindowSize();

  // Center-align horizontally, then clamp to viewport
  const clampedLeft = size
    ? Math.max(
        MARGIN,
        Math.min(position.x - size.width / 2, vw - size.width - MARGIN),
      )
    : position.x;

  // Flip below if not enough space above
  const flipBelow = size
    ? position.y - size.height - MARGIN < 0 &&
      position.y + size.height + MARGIN < vh
    : false;

  const top = flipBelow ? position.y + MARGIN : position.y - MARGIN;
  const transform = flipBelow ? "translateY(0)" : "translateY(-100%)";

  return (
    <Div
      ref={refCallback}
      style={{
        position: "fixed",
        zIndex: 50,
        left: `${clampedLeft}px`,
        top: `${top}px`,
        transform,
        pointerEvents: "none",
      }}
    >
      <Div
        className={cn(
          "w-80 p-3 rounded-lg",
          "bg-background/95 backdrop-blur-sm",
          "border border-border shadow-xl",
          "animate-in fade-in-0 zoom-in-95 duration-150",
        )}
      >
        {/* Preview Header */}
        <Div className="flex items-center gap-2 mb-2 text-xs">
          <Span
            className={cn(
              "font-semibold",
              isUser ? "text-foreground" : "text-primary",
            )}
          >
            {isUser
              ? rootFolderId === DefaultFolderId.PUBLIC ||
                rootFolderId === DefaultFolderId.SHARED
                ? (message.authorName ?? t("widget.flatView.anonymous"))
                : t("widget.flatView.youLabel")
              : t("widget.flatView.assistantFallback")}
          </Span>
          <Span
            style={{
              backgroundColor: `${idColor}20`,
              color: idColor,
              borderColor: idColor,
            }}
          >
            <Span className="px-1.5 py-0.5 rounded text-xs font-mono border">
              {shortId}
            </Span>
          </Span>
        </Div>

        {/* Preview Content */}
        <Div className="text-sm text-foreground/90 line-clamp-4">
          {message.content}
        </Div>
      </Div>
    </Div>
  );
}
