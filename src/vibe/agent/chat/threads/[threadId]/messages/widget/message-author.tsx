"use client";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Div } from "next-vibe/ui/components/div";
import { Span } from "next-vibe/ui/components/span";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import { Icon } from "next-vibe/unified-ui/widgets/form-fields/icon-field/icon-component";
import type { JSX } from "react";
import { useSyncExternalStore } from "react";

import { formatRelativeTime } from "@/_pages/chat/lib/utils/formatting";

import type { ChatModelId } from "../../../../../ai-stream/models";
import { getChatModelById } from "../../../../../ai-stream/models";
import { scopedTranslation } from "../i18n";
import { AiBadge } from "./ai-badge";

function noopSubscribe(): () => void {
  return (): void => undefined;
}

// false during SSR + hydration, true on the client afterwards
function useIsMounted(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

function RelativeTimestamp({
  timestamp,
  locale,
}: {
  timestamp: Date;
  locale: CountryLanguage;
}): JSX.Element {
  // Empty during SSR + hydration (relative time differs server vs client)
  const isMounted = useIsMounted();
  const label = isMounted
    ? formatRelativeTime(timestamp.getTime(), locale)
    : "";

  return (
    <Span className="text-xs text-muted-foreground shrink-0">{label}</Span>
  );
}

interface MessageAuthorProps {
  authorName: string | null;
  authorId: string | null;
  currentUserId: string | undefined;
  isAI: boolean;
  model: ChatModelId | null;
  timestamp: Date;
  edited?: boolean;
  compact?: boolean;
  className?: string;
  /** Skill used for this message */
  character?: string | null;
  /** Skill name from API data */
  characterName?: string | null;
  locale: CountryLanguage;
  rootFolderId: DefaultFolderId;
}

export function MessageAuthorInfo({
  authorName,
  authorId,
  isAI,
  model,
  timestamp,
  edited = false,
  compact = false,
  className,
  characterName,
  locale,
  rootFolderId,
}: MessageAuthorProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);

  const authorColor = isAI ? "text-primary" : "text-foreground";

  // Determine display name based on author
  let displayName: string;
  if (isAI) {
    // AI messages show model name or "Assistant"
    displayName = authorName ?? t("widget.messages.assistant");
  } else if (
    rootFolderId === DefaultFolderId.PUBLIC ||
    rootFolderId === DefaultFolderId.SHARED
  ) {
    // Public/shared: authorName is stored - show it with ID slice, or Anonymous
    const name = authorName ?? t("widget.messages.anonymous");
    const idSlice = authorId ? authorId.slice(0, 8) : null;
    displayName = idSlice
      ? t("widget.messages.authorWithId", { name, id: idSlice })
      : name;
  } else {
    // Private/incognito/cron: authorName not stored - always "You"
    displayName = t("widget.messages.you");
  }

  return (
    <Div className={cn("flex items-center gap-2", className)}>
      {/* Author info - horizontally aligned */}
      <Div className="flex items-center gap-2 min-w-0">
        <Span
          className={cn(
            "font-medium truncate flex items-center gap-1.5",
            compact ? "text-xs" : "text-sm",
            authorColor,
          )}
        >
          {/* Show model icon for AI messages */}
          {isAI && model && (
            <Icon
              icon={getChatModelById(model).icon}
              className={cn(compact ? "h-3 w-3" : "h-3.5 w-3.5")}
            />
          )}
          {displayName}
        </Span>

        {isAI &&
          (rootFolderId === DefaultFolderId.PUBLIC ||
            rootFolderId === DefaultFolderId.SHARED) && (
            <AiBadge locale={locale} />
          )}

        {/* Show character for both AI and user messages */}
        {characterName && (
          <Span
            className="text-xs text-muted-foreground truncate"
            suppressHydrationWarning
          >
            {/* eslint-disable-next-line i18next/no-literal-string -- Formatting characters */}
            {`(${characterName})`}
          </Span>
        )}

        <RelativeTimestamp timestamp={timestamp} locale={locale} />

        {edited && (
          <Span className="text-xs text-muted-foreground italic shrink-0">
            {/* eslint-disable-next-line i18next/no-literal-string -- Formatting characters */}
            {`(${t("widget.messages.edited")})`}
          </Span>
        )}
      </Div>
    </Div>
  );
}
