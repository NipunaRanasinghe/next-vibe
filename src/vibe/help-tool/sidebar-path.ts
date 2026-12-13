import type { JwtPayloadType } from "../identity/auth/types";
import type { HelpGetRequestInput } from "./definition";

/** Admin sidebar path ([cat] or [cat, sub]) encoded in the URL search params. */
export function parseSidebarPathFromSearch(search: {
  get: (key: string) => string | null;
}): string[] {
  // Links saved while the "All tools" button leaked its click event into the
  // path carry cat=[object Object]; treat those as the catalog root.
  const read = (key: string): string | null => {
    const value = search.get(key);
    return value?.startsWith("[object ") ? null : value;
  };
  const cat = read("cat");
  const sub = cat ? read("sub") : null;
  if (cat && sub) {
    return [cat, sub];
  }
  if (cat) {
    return [cat];
  }
  return [];
}

function toolNavigationViewer(viewer: JwtPayloadType): string {
  return JSON.stringify([
    viewer.isPublic ? ["guest"] : ["user", viewer.id],
    viewer.roles.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  ]);
}

export function isToolNavigationScopeForViewer(
  scope: string,
  viewer: JwtPayloadType,
): boolean {
  return scope.startsWith(`${toolNavigationViewer(viewer)}:`);
}

/** Match asynchronous catalog data to the current viewer and visibility settings. */
export function toolNavigationScope(
  filters: Pick<
    HelpGetRequestInput,
    "viewAsRole" | "instanceId" | "includeProdOnly"
  >,
  viewer: JwtPayloadType,
): string {
  return `${toolNavigationViewer(viewer)}:${JSON.stringify([
    filters.viewAsRole ?? null,
    filters.instanceId ?? null,
    filters.includeProdOnly === true,
  ])}`;
}
