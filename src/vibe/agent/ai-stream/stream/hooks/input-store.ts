/**
 * Chat Input Store (Zustand)
 * Owns composer drafts independently of the widgets that display them.
 */

"use client";

import type { EndpointLogger } from "next-vibe/logger/types";
import type { TextareaRefObject } from "next-vibe/ui/components/textarea";
import { createRef, type RefObject } from "react";
import { create, type StoreApi, type UseBoundStore } from "zustand";

import { isAllowedFileType } from "../../../chat/incognito/file-utils";
import { ImageQuality, ImageSize } from "../../../image-generation/enum";
import { MusicDuration } from "../../../music-generation/enum";
import {
  loadDraft,
  loadDraftAttachments,
  saveDraft,
  saveDraftAttachments,
} from "./use-input-autosave";

export { ImageQuality, ImageSize, MusicDuration };

type ImageSizeValue = (typeof ImageSize)[keyof typeof ImageSize];
type ImageQualityValue = (typeof ImageQuality)[keyof typeof ImageQuality];
type MusicDurationValue = (typeof MusicDuration)[keyof typeof MusicDuration];

interface Draft {
  key: string;
  moved?: true;
  input?: { value: string };
  attachments?: { value: File[] };
}

const draftStorage = {
  loadDraft,
  loadDraftAttachments,
  saveDraft,
  saveDraftAttachments,
};
const emptyAttachments: File[] = [];

export interface ChatInputStore {
  input: string;
  attachments: File[];
  draftKey: string | null;
  inputRef: RefObject<TextareaRefObject | null>;
  /** Image generation settings */
  imageSize: ImageSizeValue;
  imageQuality: ImageQualityValue;
  /** Music generation settings */
  musicDuration: MusicDurationValue;
  /** True from the moment send is clicked until the stream confirms it started (streaming-state-changed). Drives stop button visibility immediately. */
  isSubmitting: boolean;
  openDraft: (key: string, logger: EndpointLogger) => void;
  prefillDraft: (key: string, input: string, logger: EndpointLogger) => void;
  moveDraft: (from: string, to: string) => void;
  /** Clear what this send consumes and return a failure recovery callback. */
  consumeDraft: (key: string, withText: boolean) => () => void;
  setInput: (input: string) => void;
  setAttachments: (attachments: File[] | ((prev: File[]) => File[])) => void;
  setImageSize: (size: ImageSizeValue) => void;
  setImageQuality: (quality: ImageQualityValue) => void;
  setMusicDuration: (duration: MusicDurationValue) => void;
  setIsSubmitting: (value: boolean) => void;
}

export function createChatInputStore(
  persistence: typeof draftStorage = draftStorage,
): UseBoundStore<StoreApi<ChatInputStore>> {
  const drafts = new Map<string, Draft>();
  const pending = new Map<string, Promise<void>>();
  let logger: EndpointLogger | undefined;

  // File serialization and native storage are asynchronous. Keep each field's
  // reads and writes in order so an older save cannot finish over a newer edit.
  function enqueue<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = pending.get(key);
    const result = previous ? previous.then(operation) : operation();
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    pending.set(key, tail);
    void tail.finally(() => {
      if (pending.get(key) === tail) {
        pending.delete(key);
      }
    });
    return result;
  }

  function persistInput(key: string, input: string): void {
    const currentLogger = logger;
    if (currentLogger) {
      void enqueue(key, () => persistence.saveDraft(key, input, currentLogger));
    }
  }

  function persistAttachments(key: string, attachments: File[]): void {
    const currentLogger = logger;
    if (currentLogger) {
      void enqueue(`${key}-attachments`, () =>
        persistence.saveDraftAttachments(key, attachments, currentLogger),
      );
    }
  }

  return create<ChatInputStore>((set, get) => {
    let active: Draft | undefined;
    const show = (draft: Draft): void => {
      if (active === draft) {
        set({
          draftKey: draft.key,
          input: draft.input?.value ?? "",
          attachments: draft.attachments?.value ?? emptyAttachments,
        });
      }
    };

    function getOrLoadDraft(key: string, draftLogger: EndpointLogger): Draft {
      logger = draftLogger;
      const existing = drafts.get(key);
      if (existing) {
        return existing;
      }
      const draft: Draft = { key };
      drafts.set(key, draft);

      // A field with an in-memory value was already edited. A late read
      // can fill the other field independently, even after a remount.
      void enqueue(key, () => persistence.loadDraft(key, draftLogger)).then(
        (input) => {
          if (!draft.input) {
            draft.input = { value: input };
            if (draft.moved) {
              persistInput(draft.key, input);
            }
            show(draft);
          }
          return undefined;
        },
      );
      void enqueue(`${key}-attachments`, () =>
        persistence.loadDraftAttachments(key, draftLogger),
      ).then((attachments) => {
        if (!draft.attachments) {
          draft.attachments = { value: attachments };
          if (draft.moved) {
            persistAttachments(draft.key, attachments);
          }
          show(draft);
        }
        return undefined;
      });
      return draft;
    }

    function updateInput(draft: Draft, input: string): void {
      draft.input = { value: input };
      persistInput(draft.key, input);
      show(draft);
    }

    return {
      input: "",
      attachments: emptyAttachments,
      draftKey: null,
      inputRef: createRef<TextareaRefObject | null>(),
      imageSize: ImageSize.SQUARE_1024,
      imageQuality: ImageQuality.STANDARD,
      musicDuration: MusicDuration.MEDIUM,
      isSubmitting: false,
      openDraft(key, draftLogger) {
        const draft = getOrLoadDraft(key, draftLogger);
        if (active !== draft) {
          active = draft;
          show(draft);
        }
      },
      prefillDraft(key, input, draftLogger) {
        updateInput(getOrLoadDraft(key, draftLogger), input);
      },
      moveDraft(from, to) {
        if (!active || active.key !== from || from === to) {
          return;
        }
        drafts.delete(from);
        active.key = to;
        active.moved = true;
        drafts.set(to, active);
        persistInput(from, "");
        persistAttachments(from, emptyAttachments);
        if (active.input) {
          persistInput(to, active.input.value);
        }
        if (active.attachments) {
          persistAttachments(to, active.attachments.value);
        }
        show(active);
      },
      consumeDraft(key, withText) {
        const draft = drafts.get(key);
        if (!draft) {
          return () => undefined;
        }
        const originalInput = draft.input;
        const originalAttachments = draft.attachments;
        const clearedInput = { value: "" };
        const clearedAttachments = { value: emptyAttachments };
        if (withText) {
          draft.input = clearedInput;
          persistInput(key, "");
        }
        if (originalAttachments?.value.length) {
          draft.attachments = clearedAttachments;
          persistAttachments(key, emptyAttachments);
        }
        show(draft);

        return () => {
          // A failed send can restore only fields the user hasn't edited
          // since it started, including edits that intentionally left them blank.
          if (withText && draft.input === clearedInput && originalInput) {
            draft.input = originalInput;
            persistInput(draft.key, originalInput.value);
          }
          if (draft.attachments === clearedAttachments && originalAttachments) {
            draft.attachments = originalAttachments;
            persistAttachments(draft.key, originalAttachments.value);
          }
          show(draft);
        };
      },
      setInput(input) {
        if (active) {
          updateInput(active, input);
        }
      },
      setAttachments(attachments) {
        if (active) {
          const rawValue =
            typeof attachments === "function"
              ? attachments(get().attachments)
              : attachments;
          // Reject files with a declared MIME type outside the server allowlist
          // (e.g. pasted image/x-icon or dropped text/html) before submit.
          const value = rawValue.filter(
            (file) => !file.type || isAllowedFileType(file.type),
          );
          active.attachments = { value };
          persistAttachments(active.key, value);
          show(active);
        }
      },
      setImageSize: (imageSize) => set({ imageSize }),
      setImageQuality: (imageQuality) => set({ imageQuality }),
      setMusicDuration: (musicDuration) => set({ musicDuration }),
      setIsSubmitting: (isSubmitting) => set({ isSubmitting }),
    };
  });
}

export const useChatInputStore = createChatInputStore();
