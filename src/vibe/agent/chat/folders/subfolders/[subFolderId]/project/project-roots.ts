import { DefaultFolderId } from "next-vibe/core/execution-context";

const PROJECT_ROOT_FOLDERS: ReadonlySet<string> = new Set([
  DefaultFolderId.PRIVATE,
  DefaultFolderId.SHARED,
]);

export function supportsFolderProjects(rootFolderId: string): boolean {
  return PROJECT_ROOT_FOLDERS.has(rootFolderId);
}
