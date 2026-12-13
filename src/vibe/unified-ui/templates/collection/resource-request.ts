"use client";

import { useSilentHistory } from "next-vibe/ui/hooks/use-navigation";
import {
  getCurrentPathname,
  getCurrentSearch,
  getHistoryNavState,
} from "next-vibe/ui/lib/location";
import { useMemo, useState } from "react";
import { z } from "zod";

import { copyCatalogSearchParams } from "@/_pages/tools/initial-state";

import type { CreateApiEndpointAny } from "../../../core/definition/endpoint-base";
import type { ResourceView } from "../../../core/definition/resource-view";
import { type WidgetData, WidgetDataSchema } from "../../../core/utils/json";
import type { SenseView } from "../../../dataflow/views/saved/schema";
import type { EndpointReturn } from "../../hooks/endpoint-types";
import {
  navigationField,
  serializeNavigationData,
} from "../../hooks/use-url-nav-stack";
import {
  readResourceField,
  readResourceRecord,
  type ResourceRecord,
} from "./projection";
import { resourcePagePatch } from "./resource-pagination";

type ResourceRead = EndpointReturn<{ GET: CreateApiEndpointAny }>["read"];

const resourceRequestSchema = z.record(z.string(), WidgetDataSchema);

function parseResourceRequest(
  endpoint: CreateApiEndpointAny,
  values: ResourceRecord,
): ResourceRecord | undefined {
  const parsed = endpoint.requestSchema.safeParse(values);
  if (!parsed.success) {
    return undefined;
  }
  const request = resourceRequestSchema.safeParse(parsed.data);
  return request.success ? request.data : undefined;
}

export interface ResourceReadController {
  request: ResourceRecord;
  /**
   * Submits the patched request. `local` only stages it (form, URL and
   * `request`) without fetching the page: views that load their own data
   * (kanban columns) use it, and `stale` stays true until a real apply.
   */
  apply: (
    patch?: ResourceRecord,
    pageChange?: boolean,
    local?: boolean,
  ) => void;
  /** The page data is older than `request` (staged with `local`). */
  stale?: boolean;
}

export function collectionRequestKeys(view: ResourceView): string[] {
  return [...new Set([...(view.filters ?? []), ...(view.sort ?? [])])];
}

function navigationRequestKeys(view: ResourceView): string[] {
  const { paging, company } = view;
  return [
    ...collectionRequestKeys(view),
    ...(company ? [company.request] : []),
    ...(paging.kind === "page" ? [paging.page, paging.pageSize] : []),
    ...(paging.kind === "offset" ? [paging.offset, paging.limit] : []),
    ...(paging.kind === "cursor" ? [paging.cursor] : []),
  ];
}

function comparableValue(item: WidgetData): string {
  return JSON.stringify(item instanceof Date ? item.toISOString() : item);
}

const zodTypeFieldSchema = z.custom<z.core.$ZodType>(
  (value) => value instanceof z.ZodType,
);

function requestFieldSchema(
  schema: z.core.$ZodType | undefined,
  path: string,
): z.core.$ZodType | undefined {
  let field = schema;
  for (const segment of path.split(".")) {
    let container = field;
    while (
      container instanceof z.ZodOptional ||
      container instanceof z.ZodNullable ||
      container instanceof z.ZodDefault ||
      container instanceof z.ZodPrefault
    ) {
      container = container.unwrap();
    }
    if (
      !(container instanceof z.ZodObject) ||
      !Object.hasOwn(container.shape, segment)
    ) {
      return undefined;
    }
    const nextField = zodTypeFieldSchema.safeParse(container.shape[segment]);
    if (!nextField.success) {
      return undefined;
    }
    field = nextField.data;
  }
  return field;
}

/**
 * The value a request field has when nobody touched it: its schema default
 * (`.default("createdAt")`), or nothing. A list whose filters all hold these
 * values is not filtered by the user, so it shows "No X yet", not "No match".
 */
export function isDefaultRequestValue(
  endpoint: CreateApiEndpointAny,
  key: string,
  value: WidgetData,
): boolean {
  const field = requestFieldSchema(endpoint.requestSchema, key);
  if (!(field instanceof z.ZodType)) {
    return false;
  }
  const fallback = field.safeParse(undefined);
  if (!fallback.success || fallback.data === undefined) {
    return false;
  }
  const parsed = WidgetDataSchema.safeParse(fallback.data);
  return (
    parsed.success && comparableValue(parsed.data) === comparableValue(value)
  );
}

/**
 * A list link may name one of the view's presets: `?preset=<id>` lands with
 * that preset's filters applied, as if the user picked it. Request fields
 * still win (`?preset=late&arg.vendorId=...`). Only used when the endpoint
 * has no request field of that name. Without `?preset`, the view's default
 * preset fills the fields the link does not set.
 */
export const RESOURCE_PRESET_PARAM = "preset";

export function expandResourcePreset(
  endpoint: CreateApiEndpointAny,
  args: Record<string, string>,
): Record<string, string> {
  const id = Object.hasOwn(args, RESOURCE_PRESET_PARAM)
    ? args[RESOURCE_PRESET_PARAM]
    : undefined;
  if (navigationField(endpoint.requestSchema, RESOURCE_PRESET_PARAM)) {
    return args;
  }
  if (id === undefined) {
    // The default preset fills only the fields the link leaves open, so a
    // menu entry or a saved link with its own filter keeps it.
    const fallback = endpoint.ui?.view?.presets?.find(
      (candidate) => candidate.default,
    );
    if (!fallback) {
      return args;
    }
    const given = new Set(
      Object.keys(args).map((key) => key.replace(/(\[\]|:bool)$/u, "")),
    );
    return {
      ...Object.fromEntries(
        Object.entries(serializeNavigationData(fallback.request)).filter(
          ([key]) => !given.has(key.replace(/(\[\]|:bool)$/u, "")),
        ),
      ),
      ...args,
    };
  }
  const rest = Object.fromEntries(
    Object.entries(args).filter(([key]) => key !== RESOURCE_PRESET_PARAM),
  );
  const preset = endpoint.ui?.view?.presets?.find(
    (candidate) => candidate.id === id,
  );
  return preset
    ? { ...serializeNavigationData(preset.request), ...rest }
    : rest;
}

export function collectionSearchParams(
  search: URLSearchParams,
  view: ResourceView,
  request: ResourceRecord,
  scopeChanged = false,
): URLSearchParams {
  const keys = new Set(navigationRequestKeys(view));
  const companyKey = view.company?.request;
  if (
    companyKey &&
    !scopeChanged &&
    !search.has(companyKey) &&
    !search.has(`arg.${companyKey}`)
  ) {
    keys.delete(companyKey);
  }
  const next = new URLSearchParams(search);
  // The preset link was expanded into request fields on arrival; the fields
  // written below are the truth from now on.
  if (!keys.has(RESOURCE_PRESET_PARAM)) {
    next.delete(RESOURCE_PRESET_PARAM);
  }
  const catalogFields = copyCatalogSearchParams(search);
  const argumentsToWrite: Record<string, WidgetData> = {};
  for (const key of keys) {
    argumentsToWrite[key] = readResourceField(request, key);
    for (const suffix of ["", "[]", ":bool"]) {
      // Replace both old bare and canonical arg-prefixed bindings for this view.
      if (!catalogFields.has(key)) {
        next.delete(`${key}${suffix}`);
      }
      next.delete(`arg.${key}${suffix}`);
    }
  }
  for (const [key, value] of Object.entries(
    serializeNavigationData(argumentsToWrite, { preserveEmptyArrays: true }),
  )) {
    next.set(`arg.${key}`, value);
  }
  return next;
}

const savedFilterValue = z.union([
  z.string().max(120),
  z.boolean(),
  z.array(z.union([z.string().max(120), z.boolean()])).max(32),
]);

export function reusableFilters(
  endpoint: CreateApiEndpointAny,
  allowed: readonly string[],
  request: ResourceRecord,
): SenseView["filters"] {
  if (!(endpoint.requestSchema instanceof z.ZodObject)) {
    return undefined;
  }
  const filters: NonNullable<SenseView["filters"]> = {};
  for (const field of allowed) {
    const schema = navigationField(endpoint.requestSchema, field);
    if (!(schema instanceof z.ZodType)) {
      continue;
    }
    const value = readResourceField(request, field);
    const parsed = savedFilterValue.safeParse(
      value instanceof Date
        ? Number.isFinite(value.getTime())
          ? value.toISOString()
          : undefined
        : value,
    );
    if (parsed.success && schema.safeParse(parsed.data).success) {
      filters[field] = parsed.data;
    }
  }
  return filters;
}

/** A favorite owns the full set of savable fields, including omitted values. */
export function restoreResourceFilters(
  endpoint: CreateApiEndpointAny,
  allowed: readonly string[],
  saved: ResourceRecord,
): ResourceRecord {
  return {
    ...Object.fromEntries(allowed.map((field) => [field, undefined])),
    ...reusableFilters(endpoint, allowed, saved),
  };
}

export function useResourceRead(
  endpoint: CreateApiEndpointAny | undefined,
  view: ResourceView | undefined,
  read: ResourceRead | undefined,
): ResourceReadController {
  const { replaceState } = useSilentHistory();
  const form = view && endpoint ? read?.form : undefined;
  const initial = useMemo((): ResourceRecord => {
    if (!form || !endpoint) {
      return {};
    }
    return parseResourceRequest(endpoint, form.getValues()) ?? {};
  }, [form, endpoint]);
  const [submitted, setSubmitted] = useState<{
    form: ResourceRead["form"];
    request: ResourceRecord;
    local?: boolean;
  }>();
  const request =
    submitted && submitted.form === form ? submitted.request : initial;
  const apply: ResourceReadController["apply"] = (patch, pageChange, local) => {
    if (!view || !endpoint || !read || !form || (!local && read.isFetching)) {
      return;
    }
    const current = readResourceRecord(form.getValues()) ?? {};
    const filtersChanged = collectionRequestKeys(view).some(
      (key) =>
        JSON.stringify(readResourceField(current, key)) !==
        JSON.stringify(readResourceField(request, key)),
    );
    const values = {
      ...patch,
      ...(!pageChange || filtersChanged
        ? resourcePagePatch(view.paging, 1, 1)
        : {}),
    };
    for (const [key, value] of Object.entries(values)) {
      form.setValue(key, value);
    }
    const pathname = getCurrentPathname();
    const commit = (requestData: ResourceRecord, staged: boolean): void => {
      const next = parseResourceRequest(endpoint, requestData);
      if (!next) {
        return;
      }
      setSubmitted({ form, request: next, local: staged });
      if (getCurrentPathname() === pathname) {
        const previous = getCurrentSearch();
        const search = collectionSearchParams(
          new URLSearchParams(previous),
          view,
          next,
          Boolean(
            view.company &&
            readResourceField(request, view.company.request) !==
              readResourceField(next, view.company.request),
          ),
        ).toString();
        if (search !== previous.replace(/^\?/u, "")) {
          replaceState(
            `${pathname}${search ? `?${search}` : ""}`,
            getHistoryNavState() ?? "",
          );
        }
      }
    };
    if (local) {
      commit(readResourceRecord(form.getValues()) ?? {}, true);
      return;
    }
    void read.submitForm({
      onSuccess: ({ requestData }) => commit(requestData, false),
    });
  };
  return {
    request,
    apply,
    stale:
      submitted !== undefined &&
      submitted.form === form &&
      submitted.local === true,
  };
}
