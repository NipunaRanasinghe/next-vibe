import { createEndpointLogger } from "next-vibe/logger/server";
import { describe, expect, it, vi } from "vitest";

import { createChatInputStore } from "./input-store";

const logger = createEndpointLogger(false, "en-GLOBAL");

function createPersistence() {
  const text = new Map<string, string>();
  const files = new Map<string, File[]>();
  return {
    text,
    files,
    loadDraft: vi.fn(async (key: string) => text.get(key) ?? ""),
    loadDraftAttachments: vi.fn(async (key: string) => files.get(key) ?? []),
    saveDraft: vi.fn(async (key: string, value: string) => {
      text.set(key, value);
    }),
    saveDraftAttachments: vi.fn(async (key: string, value: File[]) => {
      files.set(key, value);
    }),
  };
}

describe("chat composer drafts", () => {
  it("keeps typed text and selected files when an older read finishes after a remount", async () => {
    const persistence = createPersistence();
    const storedText = Promise.withResolvers<string>();
    const storedFiles = Promise.withResolvers<File[]>();
    persistence.loadDraft.mockReturnValueOnce(storedText.promise);
    persistence.loadDraftAttachments.mockReturnValueOnce(storedFiles.promise);
    const store = createChatInputStore(persistence);
    store.getState().openDraft("thread", logger);
    const file = new File(["new"], "new.txt");
    store.getState().setInput("  my next message\n");
    store.getState().setAttachments([file]);

    store.getState().setIsSubmitting(true);
    store.getState().openDraft("thread", logger);
    storedText.resolve("old text");
    storedFiles.resolve([new File(["old"], "old.txt")]);
    store.getState().setIsSubmitting(false);

    await Bun.sleep(0);
    expect(persistence.text.get("thread")).toBe("  my next message\n");
    expect(persistence.files.get("thread")).toEqual([file]);
    expect(store.getState().input).toBe("  my next message\n");
    expect(store.getState().attachments).toEqual([file]);
    expect(persistence.loadDraft).toHaveBeenCalledTimes(1);

    const reopened = createChatInputStore(persistence);
    reopened.getState().openDraft("thread", logger);
    await Bun.sleep(0);
    expect(reopened.getState().input).toBe("  my next message\n");
    expect(reopened.getState().attachments).toEqual([file]);
  });

  it("drops attachments whose declared MIME type is outside the server allowlist", async () => {
    const persistence = createPersistence();
    const store = createChatInputStore(persistence);
    store.getState().openDraft("thread", logger);
    const png = new File(["png"], "photo.png", { type: "image/png" });
    const ico = new File(["ico"], "favicon.ico", { type: "image/x-icon" });
    const html = new File(["<p>x</p>"], "page.html", { type: "text/html" });
    store.getState().setAttachments([png, ico, html]);
    await Bun.sleep(0);
    expect(store.getState().attachments).toEqual([png]);
    expect(persistence.files.get("thread")).toEqual([png]);
  });

  it("loads text independently of attachment storage and keeps thread drafts isolated", async () => {
    const persistence = createPersistence();
    const delayedText = Promise.withResolvers<string>();
    const delayedFiles = Promise.withResolvers<File[]>();
    persistence.loadDraft.mockReturnValueOnce(delayedText.promise);
    persistence.loadDraftAttachments.mockReturnValueOnce(delayedFiles.promise);
    persistence.text.set("second", "second draft");
    const store = createChatInputStore(persistence);
    store.getState().openDraft("first", logger);
    store.getState().openDraft("second", logger);
    await Bun.sleep(0);
    expect(store.getState().input).toBe("second draft");
    store.getState().setInput("second draft, edited");

    delayedText.resolve("first draft");
    delayedFiles.resolve([]);
    await delayedText.promise;
    expect(store.getState().input).toBe("second draft, edited");
    store.getState().openDraft("first", logger);
    await Bun.sleep(0);
    expect(store.getState().input).toBe("first draft");
    store.getState().openDraft("second", logger);
    expect(store.getState().input).toBe("second draft, edited");
  });

  it("applies a shared-link prompt to its new-thread draft before that composer mounts", async () => {
    const persistence = createPersistence();
    persistence.text.set("new", "older stored draft");
    const store = createChatInputStore(persistence);
    store.getState().openDraft("thread", logger);
    store.getState().setInput("current thread draft");
    store.getState().prefillDraft("new", "shared prompt", logger);
    expect(store.getState().input).toBe("current thread draft");

    store.getState().openDraft("new", logger);
    await Bun.sleep(0);
    expect(store.getState().input).toBe("shared prompt");
    expect(persistence.text.get("new")).toBe("shared prompt");
  });

  it("moves a follow-up to the new thread and back without restoring the failed send over it", async () => {
    const persistence = createPersistence();
    const store = createChatInputStore(persistence);
    store.getState().openDraft("new", logger);
    store.getState().setInput("submitted");
    const restore = store.getState().consumeDraft("new", true);
    expect(store.getState().input).toBe("");
    store.getState().setInput("follow-up before promotion");
    store.getState().moveDraft("new", "thread");
    expect(store.getState().input).toBe("follow-up before promotion");
    store.getState().setInput("follow-up during thinking");
    restore();
    store.getState().moveDraft("thread", "new");
    store.getState().openDraft("new", logger);
    expect(store.getState().input).toBe("follow-up during thinking");
    await Bun.sleep(0);
    expect(persistence.text.get("new")).toBe("follow-up during thinking");
    expect(persistence.text.get("thread")).toBe("");
  });

  it("restores only unedited fields after a send fails", () => {
    const store = createChatInputStore(createPersistence());
    const file = new File(["original"], "original.txt");
    store.getState().openDraft("thread", logger);
    store.getState().setInput("submitted");
    store.getState().setAttachments([file]);
    const restore = store.getState().consumeDraft("thread", true);
    expect(store.getState().attachments).toEqual([]);
    store.getState().setInput("follow-up");
    store.getState().setInput("");
    restore();
    expect(store.getState().input).toBe("");
    expect(store.getState().attachments).toEqual([file]);
  });

  it("keeps the typed draft when sending a voice note with attachments", () => {
    const store = createChatInputStore(createPersistence());
    const file = new File(["note"], "note.txt");
    store.getState().openDraft("thread", logger);
    store.getState().setInput("independent typed draft");
    store.getState().setAttachments([file]);
    const restore = store.getState().consumeDraft("thread", false);
    expect(store.getState().input).toBe("independent typed draft");
    expect(store.getState().attachments).toEqual([]);
    restore();
    expect(store.getState().input).toBe("independent typed draft");
    expect(store.getState().attachments).toEqual([file]);
  });

  it("persists the latest attachment selection after a slower save", async () => {
    const persistence = createPersistence();
    const firstSave = Promise.withResolvers<void>();
    const first = new File(["first"], "first.txt");
    const last = new File(["last"], "last.txt");
    persistence.saveDraftAttachments.mockImplementationOnce(async (key) => {
      await firstSave.promise;
      persistence.files.set(key, [first]);
    });
    const store = createChatInputStore(persistence);
    store.getState().openDraft("thread", logger);
    store.getState().setAttachments([first]);
    store.getState().setAttachments([last]);
    await Bun.sleep(0);
    expect(persistence.saveDraftAttachments).toHaveBeenCalledTimes(1);
    firstSave.resolve();
    await Bun.sleep(0);
    expect(persistence.files.get("thread")).toEqual([last]);
  });
});
