import { DefaultFolderId } from "../../../core/execution-context";

export function headlessPlacement(params: {
  root: DefaultFolderId;
  subFolderId?: string | null | undefined;
  appendThreadId?: string | undefined;
  parentRoot: DefaultFolderId;
  parentTool: boolean;
  scheduled: boolean;
}): { root: DefaultFolderId; createChildFolder: boolean } {
  if (
    params.root === DefaultFolderId.INCOGNITO ||
    (params.parentTool && params.parentRoot === DefaultFolderId.INCOGNITO)
  ) {
    return { root: DefaultFolderId.INCOGNITO, createChildFolder: false };
  }
  if (params.appendThreadId || (params.scheduled && !params.parentTool)) {
    return { root: params.root, createChildFolder: false };
  }
  if (
    params.parentTool ||
    (params.root === DefaultFolderId.BACKGROUND && !params.subFolderId)
  ) {
    return { root: DefaultFolderId.BACKGROUND, createChildFolder: true };
  }
  return { root: params.root, createChildFolder: false };
}
