"use client";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { Markdown } from "next-vibe/ui/components/markdown";
import { Span, type SpanMouseEvent } from "next-vibe/ui/components/span";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import { Icon } from "next-vibe/unified-ui/widgets/form-fields/icon-field/icon-component";
import type { JSX } from "react";
import React from "react";

import { Logo } from "@/_pages/_components/logo";

import { getChatModelById } from "../../../../../../ai-stream/models";
import type { ChatMessage } from "../../../../../db";
import { ChatMessageRole } from "../../../../../enum";
import type { CollapseStateStore } from "../../hooks/use-collapse-state";
import { scopedTranslation } from "../../i18n";
import { AiBadge } from "../ai-badge";
import { useMessageGroupName } from "../embedded-context";
import { ErrorMessageBubble } from "../error-message-bubble";
import { LoadingIndicator } from "../loading-indicator";
import type { groupMessagesBySequence } from "../message-grouping";
import { ToolDisplay } from "../tool-display";

interface ThreadedMessageContentProps {
  message: ChatMessage;
  showStreamProgress?: boolean;
  messageGroup?: ReturnType<typeof groupMessagesBySequence>[0];
  depth: number;
  locale: CountryLanguage;
  user: JwtPayloadType;
  collapseState?: CollapseStateStore;
  currentUserId?: string;
  onUserIdHover?: (
    userId: string | null,
    position: { x: number; y: number } | null,
  ) => void;
  logger: EndpointLogger;
  characterName: string | null;
  rootFolderId: DefaultFolderId;
}

export function ThreadedMessageContent({
  message,
  showStreamProgress,
  messageGroup,
  depth,
  locale,
  user,
  collapseState,
  onUserIdHover,
  logger,
  characterName,
  rootFolderId,
}: ThreadedMessageContentProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const { group } = useMessageGroupName();

  // Get all messages in the sequence (primary + continuations)
  const allMessagesInSequence = messageGroup
    ? [messageGroup.primary, ...messageGroup.continuations]
    : [message];

  return (
    <>
      {/* Custom Reddit-style message rendering */}
      <Div
        className={cn(
          group,
          "p-4 rounded-lg",
          "bg-muted backdrop-blur-sm",
          "border border-border/30",
          "hover:border-border/50 transition-all",
          "relative",
        )}
      >
        {/* Logo watermark for first message */}
        {depth === 0 && !message.parentId && (
          <Div className="absolute top-3 right-3 pointer-events-none bg-card backdrop-blur-xl rounded-md p-1.5 shadow-sm border border-border/10 opacity-70">
            <Logo locale={locale} pathName="/" size="h-6" />
          </Div>
        )}

        {/* Message header */}
        <Div className="flex items-center gap-2 mb-2 text-xs text-muted-foreground flex-wrap">
          <Span
            onMouseEnter={(e: SpanMouseEvent) => {
              if (message.authorId && onUserIdHover) {
                const rect = e.currentTarget?.getBoundingClientRect?.();
                if (rect) {
                  onUserIdHover(message.authorId, {
                    x: rect.left + rect.width / 2,
                    y: rect.bottom,
                  });
                }
              }
            }}
            onMouseLeave={() => {
              if (onUserIdHover) {
                onUserIdHover(null, null);
              }
            }}
          >
            <Button
              variant="ghost"
              size="unset"
              className={cn(
                "font-semibold hover:underline cursor-pointer flex items-center gap-1.5",
                message.role === ChatMessageRole.USER
                  ? "text-green-400"
                  : "text-blue-400",
              )}
            >
              {/* Show model icon for AI messages */}
              {message.role === ChatMessageRole.ASSISTANT && message.model && (
                <Icon
                  icon={getChatModelById(message.model).icon}
                  className="h-3 w-3"
                />
              )}
              {message.role === ChatMessageRole.USER
                ? rootFolderId === DefaultFolderId.PUBLIC ||
                  rootFolderId === DefaultFolderId.SHARED
                  ? (() => {
                      const name =
                        message.authorName ??
                        t("widget.threadedView.anonymous");
                      const idSlice = message.authorId
                        ? message.authorId.slice(0, 8)
                        : null;
                      return idSlice
                        ? t("widget.threadedView.authorWithId", {
                            name,
                            id: idSlice,
                          })
                        : name;
                    })()
                  : t("widget.threadedView.youLabel")
                : message.role === ChatMessageRole.ASSISTANT && message.model
                  ? getChatModelById(message.model).name
                  : t("widget.threadedView.assistantFallback")}
            </Button>
          </Span>

          {message.isAI &&
            (rootFolderId === DefaultFolderId.PUBLIC ||
              rootFolderId === DefaultFolderId.SHARED) && (
              <AiBadge locale={locale} />
            )}

          {/* Skill - only for AI messages */}
          {message.role === ChatMessageRole.ASSISTANT && characterName && (
            <>
              <Span>•</Span>
              <Span className="text-muted-foreground/80">{characterName}</Span>
            </>
          )}

          <Span>•</Span>
          <Span>{message.createdAt.toLocaleString()}</Span>
        </Div>

        {/* Message content - render all messages in sequence */}
        <Div className="text-sm">
          {allMessagesInSequence.map((msg, msgIndex) => {
            const hasContentAfter = allMessagesInSequence
              .slice(msgIndex + 1)
              .some((m) => (m.content ?? "").trim().length > 0);

            if (msg.role === ChatMessageRole.TOOL && msg.metadata?.toolCall) {
              return (
                <ToolDisplay
                  key={msg.id}
                  toolCall={msg.metadata.toolCall}
                  locale={locale}
                  user={user}
                  threadId={msg.threadId}
                  messageId={msg.id}
                  collapseState={collapseState}
                  logger={logger}
                />
              );
            }

            if (!(msg.content ?? "").trim()) {
              return null;
            }

            return (
              <React.Fragment key={msg.id}>
                {msg.role === ChatMessageRole.ASSISTANT ? (
                  <Div
                    className={cn(
                      "prose prose-sm dark:prose-invert max-w-none",
                      "prose-p:my-2 prose-p:leading-relaxed",
                      "prose-code:text-blue-400 prose-code:bg-blue-950/40 prose-code:px-1 prose-code:rounded",
                      "prose-pre:bg-black/60 prose-pre:border prose-pre:border-border/40 prose-pre:rounded-md",
                      "prose-headings:text-foreground prose-headings:font-bold",
                      "prose-a:text-blue-400 prose-a:no-underline hover:prose-a:underline",
                      msgIndex > 0 && "mt-3",
                    )}
                  >
                    <Markdown
                      content={msg.content ?? ""}
                      messageId={msg.id}
                      hasContentAfter={hasContentAfter}
                      collapseState={collapseState}
                    />
                  </Div>
                ) : (
                  <Div
                    className={cn(
                      "whitespace-pre-wrap wrap-break-word text-foreground/95",
                      msgIndex > 0 && "mt-3",
                    )}
                  >
                    {msg.content}
                  </Div>
                )}
              </React.Fragment>
            );
          })}
          {showStreamProgress && (
            <LoadingIndicator label={t("generationProgress.thinking")} />
          )}
        </Div>
      </Div>

      {message.role === ChatMessageRole.ERROR && (
        <ErrorMessageBubble
          message={message}
          rootFolderId={rootFolderId}
          messages={allMessagesInSequence}
        />
      )}
    </>
  );
}
