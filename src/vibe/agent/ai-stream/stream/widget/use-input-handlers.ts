/**
 * Input Handlers Hook
 * Handles input submission, keyboard events, model changes, and prompt filling
 */

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { TextareaKeyboardEvent } from "next-vibe/ui/components/textarea";
import { useSilentHistory } from "next-vibe/ui/hooks/use-navigation";
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";

import type { DefaultFolderId } from "../../../../core/execution-context";
import { useChatStore } from "../../../chat/hooks/store";
import {
  useChatNavigationStore,
  useChatNavigationStoreApi,
} from "../../../chat/hooks/use-chat-navigation-store";
import { useChatInputStore } from "../hooks/input-store";
import type { SendMessageResult } from "../hooks/send-message";
import { getDraftKey } from "../hooks/use-input-autosave";
import {
  getCommittedThreadUrl,
  ownsSendNavigation,
  shouldWarnOnNavigationRevert,
} from "./send-navigation";

// Utility functions
const isValidInput = (input: string): boolean => input.trim().length > 0;
const isSubmitKeyPress = (e: TextareaKeyboardEvent): boolean =>
  e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey;

interface UseInputHandlersProps {
  sendMessage: (
    params: {
      content: string;
      threadId?: string;
      parentId?: string;
      toolConfirmations?: Array<{
        messageId: string;
        confirmed: boolean;
        updatedArgs?: Record<string, string | number | boolean | null>;
      }>;
      /** Audio input for voice-to-voice mode */
      audioInput?: { file: File };
      /** File attachments */
      attachments: File[];
      /** Image generation settings */
      imageSize?: string;
      imageQuality?: string;
      /** Music generation settings */
      musicDuration?: string;
    },
    onNewThread?: (
      threadId: string,
      rootFolderId: DefaultFolderId,
      subFolderId: string | null,
    ) => void,
  ) => Promise<SendMessageResult>;
  locale: CountryLanguage;
  logger: EndpointLogger;
  draftKey: string;
  /**
   * Checked before the composer is cleared. false = do not send now (e.g.
   * the uncensored-model consent dialog opened); the text stays as typed.
   */
  canSend?: (resendOnAgree?: boolean) => boolean | Promise<boolean>;
  canSendMedia?: (content: string, attachments: readonly File[]) => boolean;
}

interface UseInputHandlersReturn {
  submitMessage: () => Promise<void>;
  /** Submit with explicit content - bypasses async state issues */
  submitWithContent: (content: string) => Promise<void>;
  /** Submit with audio file - for voice-to-voice mode (server transcribes) */
  submitWithAudio: (audioFile: File) => Promise<void>;
  handleSubmit: () => Promise<void>;
  handleKeyDown: (e: TextareaKeyboardEvent) => void;
  handleScreenshot: () => Promise<void>;
}

export function useInputHandlers({
  sendMessage,
  locale,
  logger,
  draftKey,
  canSend,
  canSendMedia,
}: UseInputHandlersProps): UseInputHandlersReturn {
  const { pushState, replaceState } = useSilentHistory();
  const navigationStore = useChatNavigationStoreApi();
  const setNavigation = useChatNavigationStore((s) => s.setNavigation);
  const setLeafMessageId = useChatNavigationStore((s) => s.setLeafMessageId);
  // Keep a ref to sendMessage to avoid stale closures when React batches
  // state updates during navigation. The ref always points to the latest
  // sendMessage callback (which captures up-to-date settings, model, etc.).
  const sendMessageRef = useRef(sendMessage);
  const canSendRef = useRef(canSend);
  const checkingConsentRef = useRef(false);
  const canSendMediaRef = useRef(canSendMedia);
  useLayoutEffect(() => {
    sendMessageRef.current = sendMessage;
    canSendRef.current = canSend;
    canSendMediaRef.current = canSendMedia;
  }, [sendMessage, canSend, canSendMedia]);

  const publishThreadUrl = useCallback(
    (result: SendMessageResult, updateUrl: (url: string) => void): void => {
      const url = getCommittedThreadUrl(
        locale,
        navigationStore.getState(),
        result,
      );
      if (url) {
        updateUrl(url);
      }
    },
    [locale, navigationStore],
  );

  const adoptThread = useCallback(
    (
      threadId: string,
      rootFolderId: DefaultFolderId,
      subFolderId: string | null,
    ) => {
      useChatInputStore
        .getState()
        .moveDraft(draftKey, getDraftKey(threadId, rootFolderId, subFolderId));
      setNavigation({
        activeThreadId: threadId,
        currentRootFolderId: rootFolderId,
        currentSubFolderId: subFolderId,
      });
      setLeafMessageId(null);
    },
    [draftKey, setNavigation, setLeafMessageId],
  );

  const revertThread = useCallback(
    (
      threadId: string,
      original: ReturnType<typeof navigationStore.getState>,
    ) => {
      useChatInputStore
        .getState()
        .moveDraft(
          getDraftKey(
            threadId,
            original.currentRootFolderId,
            original.currentSubFolderId,
          ),
          draftKey,
        );
      setNavigation({
        activeThreadId: original.activeThreadId,
        currentRootFolderId: original.currentRootFolderId,
        currentSubFolderId: original.currentSubFolderId,
      });
    },
    [draftKey, setNavigation],
  );

  const submitDraft = useCallback(
    async (updateUrl: (url: string) => void) => {
      const composer = useChatInputStore.getState();
      const { input, attachments, imageSize, imageQuality, musicDuration } =
        composer;
      const original = navigationStore.getState();
      if (
        composer.draftKey !== draftKey ||
        !isValidInput(input) ||
        canSendMediaRef.current?.(input, attachments) === false
      ) {
        return;
      }
      if (canSendRef.current) {
        if (checkingConsentRef.current) {
          return;
        }
        checkingConsentRef.current = true;
        try {
          if (!(await canSendRef.current())) {
            return;
          }
        } finally {
          checkingConsentRef.current = false;
        }
        const current = useChatInputStore.getState();
        if (
          current.draftKey !== draftKey ||
          current.input !== input ||
          current.attachments !== attachments ||
          !ownsSendNavigation(navigationStore.getState(), original, null)
        ) {
          return;
        }
      }

      // Consume the submitted draft before the network request. From this point
      // the composer belongs to the next message, even while this send is pending.
      const restoreDraft = composer.consumeDraft(draftKey, true);
      composer.setIsSubmitting(true);

      const result = await sendMessageRef.current(
        { content: input, attachments, imageSize, imageQuality, musicDuration },
        (threadId, rootFolderId, subFolderId) => {
          if (ownsSendNavigation(navigationStore.getState(), original, null)) {
            adoptThread(threadId, rootFolderId, subFolderId);
          }
        },
      );
      publishThreadUrl(result, updateUrl);
      if (result.success) {
        return;
      }

      const ownsComposer = ownsSendNavigation(
        navigationStore.getState(),
        original,
        result.createdThreadId,
      );
      restoreDraft();
      if (ownsComposer) {
        composer.setIsSubmitting(false);
      }
      if (result.createdThreadId) {
        if (ownsComposer) {
          revertThread(result.createdThreadId, original);
        }
        useChatStore
          .getState()
          .clearThreadPendingCreate(result.createdThreadId);
        const revert = {
          ...result.failure,
          navigationRestored: ownsComposer,
          threadId: result.createdThreadId,
        };
        if (shouldWarnOnNavigationRevert(ownsComposer, result.failure)) {
          logger.warn(
            ownsComposer
              ? "Stream failed - reverted navigation store to pre-send state"
              : "Stream failed after the active thread changed",
            revert,
          );
        } else {
          logger.debug(
            "Stream failed - reverted navigation store to pre-send state",
            revert,
          );
        }
      }
    },
    [
      adoptThread,
      draftKey,
      logger,
      navigationStore,
      publishThreadUrl,
      revertThread,
    ],
  );

  const submitMessage = useCallback(
    (): Promise<void> => submitDraft(replaceState),
    [replaceState, submitDraft],
  );

  const submitWithContent = useCallback(
    async (content: string) => {
      const composer = useChatInputStore.getState();
      if (composer.draftKey === draftKey && isValidInput(content)) {
        composer.setInput(content);
        await submitDraft(pushState);
      }
    },
    [draftKey, pushState, submitDraft],
  );

  /**
   * Submit with audio file - for voice-to-voice mode
   * Server will transcribe audio and respond with TTS
   */
  const submitWithAudio = useCallback(
    async (audioFile: File) => {
      const original = navigationStore.getState();
      if (canSendRef.current && !(await canSendRef.current(false))) {
        return;
      }
      const composer = useChatInputStore.getState();
      if (
        composer.draftKey !== draftKey ||
        !ownsSendNavigation(navigationStore.getState(), original, null)
      ) {
        return;
      }
      const currentAttachments = composer.attachments;
      if (canSendMediaRef.current?.("", currentAttachments) === false) {
        return;
      }
      const restoreDraft = composer.consumeDraft(draftKey, false);

      const result = await sendMessageRef.current(
        {
          content: "", // Server will use transcribed audio as content
          audioInput: { file: audioFile },
          attachments: currentAttachments,
        },
        (threadId, rootFolderId, subFolderId) => {
          if (!ownsSendNavigation(navigationStore.getState(), original, null)) {
            return;
          }
          adoptThread(threadId, rootFolderId, subFolderId);
        },
      );
      publishThreadUrl(result, pushState);
      if (!result.success) {
        restoreDraft();
        if (
          result.createdThreadId &&
          ownsSendNavigation(
            navigationStore.getState(),
            original,
            result.createdThreadId,
          )
        ) {
          revertThread(result.createdThreadId, original);
        }
        if (result.createdThreadId) {
          useChatStore
            .getState()
            .clearThreadPendingCreate(result.createdThreadId);
        }
      }
    },
    [
      adoptThread,
      draftKey,
      navigationStore,
      publishThreadUrl,
      pushState,
      revertThread,
    ],
  );

  const handleKeyDown = useCallback(
    (e: TextareaKeyboardEvent) => {
      if (isSubmitKeyPress(e)) {
        e.preventDefault();
        void submitMessage();
      }
    },
    [submitMessage],
  );

  const handleScreenshot = useCallback(() => {
    // Screenshot functionality to be implemented
    logger.info("Screenshot requested");
    return Promise.resolve();
  }, [logger]);

  return useMemo(
    () => ({
      submitMessage,
      submitWithContent,
      submitWithAudio,
      handleSubmit: submitMessage,
      handleKeyDown,
      handleScreenshot,
    }),
    [
      submitMessage,
      submitWithContent,
      submitWithAudio,
      handleKeyDown,
      handleScreenshot,
    ],
  );
}
