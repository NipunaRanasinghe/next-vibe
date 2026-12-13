/**
 * Custom Widget for Messages List
 *
 * Context-aware: when inside a ChatBootProvider, renders the full interactive
 * ChatMessages component (streaming, branch nav, edit, etc.).
 * When standalone (e.g. ai-stream/run embeds), renders read-only LinearMessageView.
 */

"use client";

import { platform } from "next-vibe/core/env-client";
import { DefaultFolderId } from "next-vibe/core/execution-context";
import { Div } from "next-vibe/ui/components/div";
import {
  useWidgetLocale,
  useWidgetLogger,
  useWidgetResponse,
  useWidgetSelector,
  useWidgetUser,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import React, { useContext, useEffect, useMemo, useRef, useState } from "react";

import { LAYOUT, useInputHeight } from "@/_pages/chat/lib/config/constants";
import { buildMessagePath } from "@/_pages/chat/lib/utils/thread-builder";

import type { ChatMessage } from "../../../../db";
import { NEW_MESSAGE_ID } from "../../../../enum";
import { ChatBootContext } from "../../../../hooks/context";
import { useChatStore } from "../../../../hooks/store";
import {
  useChatNavigationStore,
  useChatNavigationStoreApi,
} from "../../../../hooks/use-chat-navigation-store";
import type definition from "../definition";
import messagesDefinition from "../definition";
import {
  isDeletedThread,
  leaveGoneThread,
  shouldLeaveThread,
} from "./gone-thread";
import { LinearMessageView } from "./linear-view/view";
import { ChatMessages } from "./messages";

/**
 * Messages Widget Container
 *
 * When rendered inside a ChatBootProvider (full chat page): delegates to ChatMessages
 * which provides streaming, branch navigation, scroll management, all view modes,
 * and full interactive callbacks.
 *
 * When rendered standalone (ai-stream/run embeds): renders a read-only LinearMessageView.
 */
export const MessagesWidget = React.memo(
  function MessagesWidget(): React.JSX.Element {
    const bootContext = useContext(ChatBootContext);
    const isEmbedded = useChatNavigationStore((s) => s.isEmbedded);

    // Interactive mode: inside a ChatBootProvider and not an embedded read-only view
    if (bootContext && !isEmbedded) {
      return <InteractiveMessages />;
    }

    // Read-only mode: standalone embed or no ChatBootProvider
    return <ReadOnlyMessages />;
  },
);

/**
 * Interactive messages - renders the full ChatMessages component.
 * Reads settings and messages from scoped stores directly.
 */
function InteractiveMessages(): React.JSX.Element {
  useLeaveGoneThread();
  return <ChatMessages showBranding />;
}

/**
 * The list query this widget renders answered `gone` (the thread was deleted,
 * e.g. from another device while this tab slept), a signed-in 403 (another
 * account's thread), or this tab learned the thread was deleted (the
 * `thread-deleted` event, a delete from any list in this tab). Leave it once
 * instead of rendering its cached messages, whose attachments the server no
 * longer serves.
 */
function useLeaveGoneThread(): void {
  const response = useWidgetResponse();
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const navigationStore = useChatNavigationStoreApi();
  const activeThreadId = useChatNavigationStore((s) => s.activeThreadId);
  const markedDeleted = useChatStore(
    (s) => activeThreadId !== null && s.deletedThreadIds.has(activeThreadId),
  );
  const leftThreadIdRef = useRef<string | null>(null);
  const deleted = isDeletedThread(response, markedDeleted);
  const gone = deleted || shouldLeaveThread(response, !user.isPublic);

  useEffect(() => {
    const navigation = navigationStore.getState();
    const threadId = navigation.activeThreadId;
    if (
      !gone ||
      !threadId ||
      threadId === NEW_MESSAGE_ID ||
      leftThreadIdRef.current === threadId
    ) {
      return;
    }
    leftThreadIdRef.current = threadId;
    void leaveGoneThread({
      threadId,
      rootFolderId: navigation.currentRootFolderId,
      subFolderId: navigation.currentSubFolderId,
      locale,
      logger,
      navigation,
      deleted,
    });
  }, [gone, deleted, navigationStore, locale, logger]);
}

/**
 * CLI polling hook — fetches messages directly inside the React tree via
 * executeQuery + useState. React Query's setQueryData from outside the render
 * cycle doesn't trigger Ink's reconciler; this hook guarantees re-renders.
 */
function useCliMessages(widgetMessages: ChatMessage[]): ChatMessage[] {
  const isCli = typeof window === "undefined" && !platform.isReactNative;
  const [cliMessages, setCliMessages] = useState<ChatMessage[] | null>(null);
  const locale = useWidgetLocale();
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const rootFolderId = useChatNavigationStore((s) => s.currentRootFolderId);
  const activeThreadId = useChatNavigationStore((s) => s.activeThreadId);

  useEffect(() => {
    if (!isCli || !activeThreadId) {
      return undefined;
    }
    const poll = async (): Promise<void> => {
      const { executeQuery } =
        await import("next-vibe/unified-ui/hooks/query-executor");
      const response = await executeQuery<typeof messagesDefinition.GET>({
        endpoint: messagesDefinition.GET,
        logger,
        requestData: {
          rootFolderId,
        },
        pathParams: {
          threadId: activeThreadId,
        },
        locale,
        user,
      });
      if (response?.success) {
        setCliMessages(
          response.data.messages.map((msg) => ({
            ...msg,
            createdAt:
              msg.createdAt instanceof Date
                ? msg.createdAt
                : new Date(msg.createdAt),
            updatedAt:
              msg.updatedAt instanceof Date
                ? msg.updatedAt
                : new Date(msg.updatedAt),
          })),
        );
      }
    };
    // Initial fetch
    void poll();
    const interval = setInterval(() => {
      void poll();
    }, 1000);
    return (): void => {
      clearInterval(interval);
    };
  }, [isCli, activeThreadId, rootFolderId, logger, locale, user]);

  if (!isCli) {
    return widgetMessages;
  }
  return cliMessages ?? widgetMessages;
}

/**
 * Read-only messages - renders LinearMessageView with all callbacks null.
 * Used by ai-stream/run embeds where no ChatBootProvider exists.
 */
function ReadOnlyMessages(): React.JSX.Element {
  const locale = useWidgetLocale();
  const logger = useWidgetLogger();
  const user = useWidgetUser();
  const inputHeight = useInputHeight();
  const activeThreadId = useChatNavigationStore((s) => s.activeThreadId);

  // Subscribe only to the messages array - re-renders when messages change,
  // NOT when streamingState or backgroundTasks change.
  const rawMessages = useWidgetSelector<typeof definition.GET>()(
    (d) => d?.messages || [],
  );

  // CLI: poll directly inside React tree since setQueryData from outside
  // doesn't trigger Ink's reconciler
  const effectiveMessages = useCliMessages(rawMessages);

  const messages: ChatMessage[] = useMemo(() => {
    if (effectiveMessages.length === 0) {
      return [];
    }
    return effectiveMessages.map((msg) => {
      const createdAt =
        msg.createdAt instanceof Date ? msg.createdAt : new Date(msg.createdAt);
      const updatedAt =
        msg.updatedAt instanceof Date ? msg.updatedAt : new Date(msg.updatedAt);
      return { ...msg, authorName: null, createdAt, updatedAt };
    });
  }, [effectiveMessages]);

  const emptyBranchIndices = useMemo(() => ({}), []);
  const { path, branchInfo } = useMemo(
    () => buildMessagePath(messages, emptyBranchIndices),
    [messages, emptyBranchIndices],
  );

  const emptyAttachments = useMemo<File[]>(() => [], []);

  if (path.length === 0) {
    return <Div />;
  }

  return (
    <Div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
      <Div className="max-w-3xl mx-auto px-4 sm:px-8 md:px-10 flex flex-col gap-5 pt-15 w-full">
        <Div
          style={{
            paddingBottom: `${inputHeight + LAYOUT.MESSAGES_BOTTOM_PADDING}px`,
          }}
        >
          <LinearMessageView
            messages={path}
            threadId={activeThreadId ?? null}
            branchInfo={branchInfo}
            locale={locale}
            logger={logger}
            currentUserId={null}
            user={user}
            collapseState={null}
            rootFolderId={DefaultFolderId.PRIVATE}
            subFolderId={null}
            onRetryMessage={null}
            onSwitchBranch={null}
            onBranchMessage={null}
            onStartEdit={null}
            onStartRetry={null}
            onStartAnswer={null}
            answerAsAI={null}
            onCancelAction={null}
            onCancelQueued={null}
            editingMessageId={null}
            retryingMessageId={null}
            answeringMessageId={null}
            answerContent=""
            onSetAnswerContent={null}
            editorAttachments={emptyAttachments}
            isLoadingRetryAttachments={false}
            selectedSkill={null}
            selectedModel={null}
            sendMessage={null}
            onLoadNewerHistory={null}
            isLoadingNewerHistory={false}
            onVoteMessage={null}
            ttsAutoplay={false}
            voiceId={undefined}
          />
        </Div>
      </Div>
    </Div>
  );
}
