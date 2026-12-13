import { describe, expect, it } from "bun:test";

import { DefaultFolderId } from "../../../core/execution-context";
import { headlessPlacement } from "./child-placement";

const direct = {
  root: DefaultFolderId.BACKGROUND,
  parentRoot: DefaultFolderId.BACKGROUND,
  parentTool: false,
  scheduled: false,
};

describe("headless agent folder placement", () => {
  it("places direct background launches and new children of private chats in their own background folder", () => {
    const expected = { root: DefaultFolderId.BACKGROUND, createChildFolder: true };
    expect(headlessPlacement(direct)).toEqual(expected);
    expect(
      headlessPlacement({
        ...direct,
        root: DefaultFolderId.PRIVATE,
        parentRoot: DefaultFolderId.PRIVATE,
        parentTool: true,
        subFolderId: crypto.randomUUID(),
      }),
    ).toEqual(expected);
  });

  it("preserves scheduled folders, explicit top-level destinations, and existing thread placement", () => {
    const folder = crypto.randomUUID();
    expect(
      headlessPlacement({ ...direct, scheduled: true, subFolderId: folder }).createChildFolder,
    ).toBe(false);
    expect(headlessPlacement({ ...direct, subFolderId: folder }).createChildFolder).toBe(false);
    expect(
      headlessPlacement({ ...direct, appendThreadId: crypto.randomUUID(), parentTool: true })
        .createChildFolder,
    ).toBe(false);
    expect(headlessPlacement({ ...direct, root: DefaultFolderId.PRIVATE })).toEqual({
      root: DefaultFolderId.PRIVATE,
      createChildFolder: false,
    });
  });

  it("keeps incognito children out of persisted folders", () => {
    const expected = { root: DefaultFolderId.INCOGNITO, createChildFolder: false };
    expect(headlessPlacement({ ...direct, root: DefaultFolderId.INCOGNITO })).toEqual(expected);
    expect(
      headlessPlacement({ ...direct, parentRoot: DefaultFolderId.INCOGNITO, parentTool: true }),
    ).toEqual(expected);
  });
});
