import type { ResourceView } from "../../../core/definition/resource-view";
import type { WidgetData } from "../../../core/utils/json";
import {
  readResourceField,
  type ResourceRecord,
  validCount,
} from "./projection";

export function resourcePage(
  paging: ResourceView["paging"],
  request: ResourceRecord,
  response: ResourceRecord | undefined,
  size: number,
): { page: number; pageSize: number; total?: number; next?: string } {
  if (paging.kind === "complete") {
    return { page: 1, pageSize: Math.max(1, size), total: size };
  }
  if (paging.kind === "cursor") {
    const next = readResourceField(response, paging.next);
    return {
      page: 1,
      pageSize: Math.max(1, size),
      ...(typeof next === "string" && next.length > 0 && { next }),
    };
  }
  const sizeKey = paging.kind === "offset" ? paging.limit : paging.pageSize;
  const appliedSizeKey =
    paging.kind === "offset" ? paging.appliedLimit : paging.appliedPageSize;
  const appliedSize = appliedSizeKey
    ? validCount(readResourceField(response, appliedSizeKey))
    : undefined;
  const pageSize =
    appliedSize ||
    validCount(readResourceField(request, sizeKey)) ||
    Math.max(1, size);
  const positionKey = paging.kind === "offset" ? paging.offset : paging.page;
  const appliedPositionKey =
    paging.kind === "offset" ? paging.appliedOffset : paging.appliedPage;
  const appliedPosition = appliedPositionKey
    ? validCount(readResourceField(response, appliedPositionKey))
    : undefined;
  const requestPosition = validCount(readResourceField(request, positionKey));
  const position =
    paging.kind === "offset"
      ? Math.floor((appliedPosition ?? requestPosition ?? 0) / pageSize) + 1
      : appliedPosition || requestPosition || 1;
  const total = validCount(readResourceField(response, paging.total));
  return {
    page:
      total === undefined
        ? position
        : Math.min(position, Math.max(1, Math.ceil(total / pageSize))),
    pageSize,
    total,
  };
}

export function resourcePagePatch(
  paging: ResourceView["paging"],
  page: number,
  pageSize: number,
): Record<string, WidgetData> {
  switch (paging.kind) {
    case "page":
      return { [paging.page]: page };
    case "offset":
      return { [paging.offset]: (page - 1) * pageSize };
    case "cursor":
      return { [paging.cursor]: undefined };
    case "complete":
    default:
      return {};
  }
}
