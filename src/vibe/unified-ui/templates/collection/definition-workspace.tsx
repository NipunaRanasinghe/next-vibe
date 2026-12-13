"use client";

import {
  type SenseView,
  useSenseView,
} from "next-vibe/dataflow/views/saved/use-sense-view";
import { Button } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { Skeleton } from "next-vibe/ui/components/skeleton";
import { Span } from "next-vibe/ui/components/span";
import { P } from "next-vibe/ui/components/typography";
import { toast } from "next-vibe/ui/hooks/use-toast";
import { downloadFile } from "next-vibe/ui/lib/download";
import { type JSX, type ReactNode, useState } from "react";
import { z } from "zod";

import type { CreateApiEndpointAny } from "../../../core/definition/endpoint-base";
import { FieldDataType, WidgetType } from "../../../core/definition/enums";
import {
  resourceActionApplies,
  type ResourceActionRef,
} from "../../../core/definition/resource-view";
import {
  hasCompleteResourceViewPopulation,
  readResourceViewRowFields,
  type ResourceViewMode,
  type ResourceViewPlan,
} from "../../../core/definition/resource-view-resolver";
import type { CountryLanguage } from "../../../core/i18n/core/config";
import { toIntlLocale } from "../../../core/i18n/core/language-utils";
import type { WidgetData } from "../../../core/utils/json";
import { senseTableCsv } from "../../../dataflow/views/table/csv";
import { Platform } from "../../../platforms/platforms";
import { cn } from "../../_shared/cn";
import {
  extractAllFields,
  type ExtractedField,
  readFieldVisibility,
  withValueNonStrict,
} from "../../_shared/field-helpers";
import { formatMoney } from "../../_shared/format-money";
import { isRequestField } from "../../_shared/type-guards";
import {
  useWidgetLogger,
  useWidgetUser,
} from "../../_shared/use-widget-context";
import { apiClient } from "../../hooks/store";
import { LazyWidgetRenderer } from "../../renderers/web/LazyWidgetRenderer";
import { ControlPanelNewButton } from "../control-panel";
import { scopedTranslation as panelTranslation } from "../control-panel/i18n";
import {
  ControlPanelSearch,
  type SearchFacet,
  type SearchOption,
} from "../control-panel/search";
import type { ResourceBulkResult } from "./bulk-actions";
import { ResourceBulkEditDialog, useBulkEditEndpoint } from "./bulk-edit";
import { useCollectionCreateAction } from "./create-action";
import {
  CustomColumnCell,
  CustomColumnFilters,
  customColumnId,
  customFilterLabel,
  formatCustomValue,
  readCustomColumns,
  readCustomFilters,
  readCustomValue,
  toCustomFilterList,
} from "./custom-columns";
import { scopedTranslation } from "./i18n";
import { groupFilterValue, KanbanColumnRows } from "./kanban-column";
import { type ResourceSumValue, toResourceDecimal } from "./list-totals";
import { collectionAmountSchema } from "./model";
import {
  completeResourceGroups,
  readResourceField,
  readResourceRecord,
  readResourceRows,
  resourceCalendarDay,
  resourceIdLabel,
  type ResourceRecord,
  writeResourceField,
} from "./projection";
import { ResourceCalendar } from "./resource-calendar";
import {
  type ResourceLink,
  resourceReferenceKey,
  useResourceLinks,
} from "./resource-links";
import { resourcePage, resourcePagePatch } from "./resource-pagination";
import {
  collectionRequestKeys,
  isDefaultRequestValue,
  type ResourceReadController,
  restoreResourceFilters,
  reusableFilters,
} from "./resource-request";
import { ResourceAggregate } from "./resource-views";
import {
  type ResourceColumnView,
  type ResourceGroupView,
  ResourceRecordCard,
  type ResourceRowView,
  ResourceWorkspace,
} from "./resource-workspace";
import {
  type PendingResourceAction,
  ResourceActionDialog,
  resourceActionMode,
  type ResourceRowAction,
} from "./row-actions";
import { useCollectionSlots } from "./slots";
import { formatCollectionAmount } from "./workspace";

export interface DefinitionWorkspaceProps {
  endpoint: CreateApiEndpointAny;
  plan: ResourceViewPlan;
  title: string;
  locale: CountryLanguage;
  data: WidgetData;
  read: ResourceReadController;
  loading?: boolean;
  instanceId?: string;
}

const optionListSchema = z.array(
  z.object({
    value: z.union([z.string(), z.number(), z.boolean()]),
    label: z.string(),
  }),
);

function readLabels(
  field: ExtractedField<string> | undefined,
): string | undefined {
  if (!field) {
    return undefined;
  }
  if ("label" in field && typeof field.label === "string") {
    return field.label;
  }
  if ("text" in field && typeof field.text === "string") {
    return field.text;
  }
  return "content" in field && typeof field.content === "string"
    ? field.content
    : undefined;
}

/** Select, multiselect and badge fields carry their enum labels. */
function readOptions(
  field: ExtractedField<string> | undefined,
): z.infer<typeof optionListSchema> {
  if (!field) {
    return [];
  }
  const declared =
    "options" in field
      ? field.options
      : "enumOptions" in field
        ? field.enumOptions
        : undefined;
  return optionListSchema.safeParse(declared).data ?? [];
}

function scalarCell(value: WidgetData): string | number | boolean | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  return typeof value === "string" || typeof value === "boolean" ? value : null;
}

function hasValue(value: WidgetData): boolean {
  return (
    value !== undefined &&
    value !== null &&
    value !== "" &&
    !(Array.isArray(value) && value.length === 0)
  );
}

function lastSegment(path: string): string {
  return path.split(".").at(-1) ?? path;
}

function FilterFields({
  fields,
  keys,
  slots,
  extra,
  onApply,
  translate,
  applyLabel,
  disabled,
}: {
  fields: ReadonlyMap<string, ExtractedField<string>>;
  keys: readonly string[];
  slots: Readonly<Record<string, ReactNode>> | undefined;
  /** Controls after the declared filters, e.g. custom field filters. */
  extra?: ReactNode;
  onApply: () => void;
  translate: (key: string) => string;
  applyLabel: string;
  disabled: boolean | undefined;
}): JSX.Element | null {
  if (!keys.length && !extra) {
    return null;
  }
  return (
    <Div className="flex min-w-0 flex-col gap-3">
      {keys.map((key) => {
        if (slots && Object.hasOwn(slots, key)) {
          return (
            <Div key={key} className="min-w-0">
              {slots[key]}
            </Div>
          );
        }
        const field = fields.get(key);
        if (!field) {
          return null;
        }
        const label = readLabels(field);
        return (
          <Div key={key} className="min-w-0 [&_label]:text-xs">
            <LazyWidgetRenderer
              fieldName={key}
              field={withValueNonStrict(field, undefined, null)}
              loadingFallback={
                <Div aria-busy="true" className="space-y-2">
                  {label && (
                    <P className="text-xs font-medium">{translate(label)}</P>
                  )}
                  <Skeleton className="h-9 w-full" />
                </Div>
              }
            />
          </Div>
        );
      })}
      {extra}
      <Button
        type="button"
        onClick={onApply}
        size="unset"
        className="h-8 self-start px-3 text-sm"
        disabled={disabled}
      >
        {applyLabel}
      </Button>
    </Div>
  );
}

/** A Date or ISO timestamp at exactly UTC midnight: a calendar day. */
function isCalendarDay(value: WidgetData): value is Date | string {
  if (value instanceof Date) {
    return (
      !Number.isNaN(value.getTime()) &&
      value.toISOString().endsWith("T00:00:00.000Z")
    );
  }
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.0{1,3})?Z$/u.test(value)
  );
}

export function DefinitionWorkspace({
  endpoint,
  plan,
  title,
  locale,
  data,
  read,
  loading,
  instanceId,
}: DefinitionWorkspaceProps): JSX.Element {
  const { view } = plan;
  const slots = useCollectionSlots();
  const user = useWidgetUser();
  const logger = useWidgetLogger();
  const resolveLink = useResourceLinks(view, locale);
  const { t } = scopedTranslation.scopedT(locale);
  const { t: panelT } = panelTranslation.scopedT(locale);
  const ownerTranslator = endpoint.scopedTranslation.scopedT(locale);
  const ownerT = (key: string): string => ownerTranslator.t(key);
  const number = new Intl.NumberFormat(toIntlLocale(locale));
  const dateFormat = new Intl.DateTimeFormat(toIntlLocale(locale), {
    dateStyle: "medium",
  });
  const result = readResourceRecord(data);
  const records = readResourceRows(data, view.rows, view.identity) ?? [];
  const page = resourcePage(view.paging, read.request, result, records.length);
  const viewId = [endpoint.method, ...endpoint.path].join("/");
  const companyValue = view.company
    ? (readResourceField(result, view.company.response ?? "") ??
      readResourceField(read.request, view.company.request))
    : undefined;
  const companyId = typeof companyValue === "string" ? companyValue : undefined;
  const boundRequest =
    view.company && companyId
      ? writeResourceField(read.request, view.company.request, companyId)
      : read.request;
  const preference = useSenseView(viewId, { companyId, instanceId });
  const createAction = useCollectionCreateAction(
    endpoint,
    locale,
    !slots.buttons,
  );
  const actorScope = JSON.stringify([user.id, companyId, instanceId]);
  // Kanban columns that load themselves: which finished for the current
  // request, and the latest group totals they returned.
  const [columnState, setColumnState] = useState<{
    request: string;
    settled: readonly string[];
    counts?: ResourceRecord;
  }>();
  const [configuration, setConfiguration] = useState<{
    scope: string;
    mode?: ResourceViewMode;
    grouped?: boolean;
  }>({ scope: actorScope });
  if (configuration.scope !== actorScope) {
    setConfiguration({ scope: actorScope });
  }
  const [draft, setDraft] = useState<{ base: WidgetData; value: string }>();
  const [pendingAction, setPendingAction] = useState<PendingResourceAction>();
  const [cursorHistory, setCursorHistory] = useState<readonly WidgetData[]>([]);
  // Custom field filters staged in the filter panel, for the applied ones.
  const [customDraft, setCustomDraft] = useState<{
    base: string;
    values: Readonly<Record<string, string>>;
  }>();
  const bulkEditEndpoint = useBulkEditEndpoint(view.bulkEdit);
  const declaredFields = extractAllFields(endpoint.fields);
  const fieldAt = (path: string): ExtractedField<string> | undefined => {
    const [head = "", ...rest] = path.split(".");
    let current = declaredFields.find(([key]) => key === head)?.[1];
    for (const segment of rest) {
      current = current
        ? extractAllFields(current).find(([key]) => key === segment)?.[1]
        : undefined;
    }
    return current;
  };
  const rowFields = readResourceViewRowFields(fieldAt(view.rows));
  const visibleField = (field: ExtractedField<string> | undefined): boolean => {
    if (!field) {
      return false;
    }
    const { hidden, hiddenForPlatforms, visibleFor } =
      readFieldVisibility(field);
    return (
      !hidden &&
      !hiddenForPlatforms?.includes(Platform.NEXT_PAGE) &&
      (!visibleFor ||
        (!user.isPublic &&
          visibleFor.some((role) => user.roles.includes(role))))
    );
  };

  const groupField = view.group && rowFields?.get(view.group.field);
  const group = visibleField(groupField) ? view.group : undefined;
  const groupOptions = readOptions(groupField);
  const groupLabel = (value: WidgetData): string => {
    if (value === undefined || value === null || value === "") {
      return t("noGroup");
    }
    const groupOption = groupOptions.find((option) => option.value === value);
    if (groupOption) {
      return ownerT(groupOption.label);
    }
    if (typeof value === "number") {
      return number.format(value);
    }
    if (typeof value === "boolean") {
      return t(value ? "yes" : "no");
    }
    return typeof value === "string" ? ownerT(value) : t("noGroup");
  };
  const calendar =
    view.calendar && visibleField(rowFields?.get(view.calendar.field))
      ? view.calendar
      : undefined;
  const aggregate =
    group &&
    view.measures &&
    view.paging.kind === "complete" &&
    view.measures.every(
      (measure) =>
        measure.kind === "count" || visibleField(rowFields?.get(measure.field)),
    ) &&
    hasCompleteResourceViewPopulation(
      plan,
      readResourceField(result, view.rows),
    )
      ? completeResourceGroups(
          view.paging,
          records.map(({ row }) => row),
          group.field,
          view.measures,
        )
      : undefined;
  const modes = plan.modes.filter(
    (mode) =>
      (mode !== "group" || group) &&
      (mode !== "calendar" || calendar) &&
      ((mode !== "pivot" && mode !== "graph") || aggregate),
  );
  const mode =
    configuration.mode && modes.includes(configuration.mode)
      ? configuration.mode
      : view.defaultLayout && modes.includes(view.defaultLayout)
        ? view.defaultLayout
        : "list";
  const setMode = (next: ResourceViewMode): void => {
    setConfiguration((current) => ({ ...current, mode: next }));
    // Leaving kanban columns: fetch the page for the request staged there.
    if (next !== "group" && read.stale) {
      read.apply();
    }
  };
  // Kanban with view.group.filter: every column loads its own rows, so the
  // page query is not needed and filter changes only stage the request.
  const columnCapable = Boolean(
    view.group?.filter && view.paging.kind !== "cursor",
  );
  const columnMode = columnCapable && mode === "group";

  // Request controls: the definition's filter and sort fields, at any path.
  const controlField = (key: string): ExtractedField<string> | undefined => {
    const field = fieldAt(key);
    return field && visibleField(field) && isRequestField(field)
      ? field
      : undefined;
  };
  const formFields = new Map<string, ExtractedField<string>>();
  for (const key of collectionRequestKeys(view)) {
    const field = controlField(key);
    if (field) {
      formFields.set(key, field);
    }
  }
  const controlKeys = collectionRequestKeys(view).filter(
    (key) =>
      formFields.has(key) ||
      Boolean(slots.filterFields && Object.hasOwn(slots.filterFields, key)),
  );
  const searchKey = controlKeys.find(
    (key) => lastSegment(key) === "search" || lastSegment(key) === "query",
  );
  const filterKeys = controlKeys.filter((key) => key !== searchKey);
  const saveKeys = (view.savable ?? []).filter((key) => formFields.has(key));
  const apply = (patch?: ResourceRecord): void => {
    setCursorHistory([]);
    read.apply(patch, undefined, columnMode);
  };

  // Presets are the definition's named filters.
  const presets = (view.presets ?? []).filter((preset) =>
    Object.keys(preset.request).every((key) => formFields.has(key)),
  );
  const presetBase = Object.fromEntries(
    [...new Set(presets.flatMap((preset) => Object.keys(preset.request)))].map(
      (key) => [key, undefined],
    ),
  );
  const activePresets = presets.filter((preset) =>
    Object.entries(preset.request).every(
      ([key, value]) =>
        JSON.stringify(readResourceField(read.request, key)) ===
        JSON.stringify(value),
    ),
  );
  const presetKeys = new Set(
    activePresets.flatMap((preset) => Object.keys(preset.request)),
  );

  const summarize = (key: string, value: WidgetData): string => {
    const options = readOptions(formFields.get(key));
    const one = (item: WidgetData): string => {
      const option = options.find((candidate) => candidate.value === item);
      if (option) {
        return ownerT(option.label);
      }
      if (typeof item === "boolean") {
        return t(item ? "yes" : "no");
      }
      if (item instanceof Date) {
        return dateFormat.format(item);
      }
      if (typeof item === "number") {
        return number.format(item);
      }
      // An id filter (warehouseId) shows the name the loaded rows give it.
      return typeof item === "string"
        ? (resourceIdLabel(key, item, records) ?? item)
        : "";
    };
    const list = new Intl.ListFormat(toIntlLocale(locale), {
      type: "disjunction",
    });
    return Array.isArray(value)
      ? list.format(value.map(one).filter(Boolean))
      : one(value);
  };
  const fieldTitle = (key: string): string => {
    const label = readLabels(formFields.get(key));
    return label ? ownerT(label) : lastSegment(key);
  };
  const groupTitle = readLabels(groupField)
    ? ownerT(readLabels(groupField) ?? "")
    : t("groupView");
  const groupFacets: SearchFacet[] =
    configuration.grouped && group
      ? [
          {
            id: "group",
            kind: "group",
            label: groupTitle,
            onRemove: () =>
              setConfiguration((current) => ({ ...current, grouped: false })),
          },
        ]
      : [];
  // Company-defined custom fields (view.custom): columns, filters, chips.
  const customSpec = view.custom;
  const customColumns = readCustomColumns(customSpec, result);
  const appliedCustom = readCustomFilters(customSpec, read.request);
  const appliedCustomKey = JSON.stringify(appliedCustom);
  const customValues =
    customDraft && customDraft.base === appliedCustomKey
      ? customDraft.values
      : appliedCustom;
  const customFilterKey = customSpec?.filter;
  const customFilterColumns = customFilterKey ? customColumns : [];
  const customFacets: SearchFacet[] = customFilterKey
    ? Object.entries(appliedCustom).flatMap(([key, value]): SearchFacet[] => {
        const column = customColumns.find((candidate) => candidate.key === key);
        if (!column) {
          return [];
        }
        const rest = Object.fromEntries(
          Object.entries(appliedCustom).filter(([other]) => other !== key),
        );
        return [
          {
            id: `custom:${key}`,
            kind: "filter",
            label: customFilterLabel(column, value, locale),
            onRemove: () =>
              apply({ [customFilterKey]: toCustomFilterList(rest) }),
          },
        ];
      })
    : [];
  const facets: SearchFacet[] = [
    ...customFacets,
    ...activePresets.map((preset): SearchFacet => ({
      id: `preset:${preset.id}`,
      kind: "filter",
      label: ownerT(preset.title),
      onRemove: () => apply({ ...presetBase }),
    })),
    ...filterKeys.flatMap((key): SearchFacet[] => {
      const value = readResourceField(read.request, key);
      // A filter still at its schema default ("all roles", "active") is the
      // plain list, not a choice the user made: no chip for it.
      if (
        presetKeys.has(key) ||
        !hasValue(value) ||
        isDefaultRequestValue(endpoint, key, value)
      ) {
        return [];
      }
      return [
        {
          id: `filter:${key}`,
          kind: "filter",
          label: `${fieldTitle(key)}: ${summarize(key, value)}`,
          onRemove: () => apply({ [key]: undefined }),
        },
      ];
    }),
    ...groupFacets,
  ];
  const presetOptions: SearchOption[] = presets.map((preset) => {
    const active = activePresets.includes(preset);
    return {
      id: preset.id,
      label: ownerT(preset.title),
      active,
      onSelect: () =>
        apply(
          active ? { ...presetBase } : { ...presetBase, ...preset.request },
        ),
    };
  });
  const groupByOptions: SearchOption[] = group
    ? [
        {
          id: "group",
          label: groupTitle,
          active: configuration.grouped === true || mode === "group",
          onSelect: () => {
            setConfiguration((current) =>
              current.grouped || mode === "group"
                ? {
                    ...current,
                    grouped: false,
                    mode: mode === "group" ? "list" : current.mode,
                  }
                : { ...current, grouped: true, mode: "list" },
            );
            if (read.stale) {
              read.apply();
            }
          },
        },
      ]
    : [];
  const applyPersonal = (saved: SenseView): void => {
    const savedMode = modes.find((candidate) => candidate === saved.layout);
    setConfiguration({ scope: actorScope, mode: savedMode });
    setCursorHistory([]);
    read.apply(
      restoreResourceFilters(endpoint, saveKeys, saved.filters ?? {}),
      undefined,
      savedMode === "group" && columnCapable,
    );
  };
  const favoriteOptions: SearchOption[] = preference.saved
    ? [
        {
          id: "saved",
          label: panelT("savedSearch"),
          active: false,
          onSelect: () => {
            if (preference.saved) {
              applyPersonal(preference.saved);
            }
          },
        },
      ]
    : [];
  const canSave = !user.isPublic && (saveKeys.length > 0 || modes.length > 1);
  const requestSearch = searchKey
    ? readResourceField(read.request, searchKey)
    : undefined;
  const searchValue =
    draft && draft.base === requestSearch
      ? draft.value
      : typeof requestSearch === "string"
        ? requestSearch
        : "";
  const searchPlaceholder = ((): string | undefined => {
    const field = searchKey ? formFields.get(searchKey) : undefined;
    return field &&
      "placeholder" in field &&
      typeof field.placeholder === "string"
      ? ownerT(field.placeholder)
      : undefined;
  })();
  const search = (
    <ControlPanelSearch
      locale={locale}
      value={searchValue}
      onValueChange={(value) => setDraft({ base: requestSearch, value })}
      onSubmit={() => {
        if (searchKey) {
          apply({ [searchKey]: searchValue.trim() || undefined });
          setDraft(undefined);
        }
      }}
      searchable={Boolean(searchKey)}
      placeholder={searchPlaceholder}
      facets={facets}
      filters={presetOptions}
      filterFields={
        filterKeys.length > 0 || customFilterColumns.length > 0 ? (
          <FilterFields
            fields={formFields}
            keys={filterKeys}
            slots={slots.filterFields}
            extra={
              customFilterColumns.length > 0 ? (
                <CustomColumnFilters
                  columns={customFilterColumns}
                  draft={customValues}
                  locale={locale}
                  onChange={(key, value) =>
                    setCustomDraft({
                      base: appliedCustomKey,
                      values: { ...customValues, [key]: value },
                    })
                  }
                />
              ) : undefined
            }
            onApply={() =>
              apply(
                customFilterKey
                  ? { [customFilterKey]: toCustomFilterList(customValues) }
                  : undefined,
              )
            }
            translate={ownerT}
            applyLabel={panelT("applyFilters")}
            disabled={loading}
          />
        ) : undefined
      }
      groupBy={groupByOptions}
      favorites={favoriteOptions}
      onSaveFavorite={
        canSave
          ? (): void => {
              preference.save({
                layout: mode,
                filters: reusableFilters(endpoint, saveKeys, read.request),
              });
            }
          : undefined
      }
      disabled={loading}
    />
  );

  // Columns and cells. Summed columns: view.sums plus aggregate sum measures.
  const sumSpecs: { field: string; currency?: string; total?: string }[] = [
    ...(view.sums ?? []),
    ...(view.measures ?? []).flatMap((measure) =>
      measure.kind === "sum" &&
      !(view.sums ?? []).some(({ field }) => field === measure.field)
        ? [{ field: measure.field }]
        : [],
    ),
  ];
  const columns: ResourceColumnView[] = plan.columns.map(({ key, field }) => {
    const label = readLabels(field);
    const sum = sumSpecs.find((spec) => spec.field === key);
    const server = sum?.total
      ? z
          .array(collectionAmountSchema)
          .safeParse(readResourceField(result, sum.total)).data
      : undefined;
    const numeric =
      "schema" in field &&
      field.type === WidgetType.TEXT &&
      records.some(
        ({ row }) => typeof readResourceField(row, key) === "number",
      );
    const money = view.money?.some((spec) => spec.field === key);
    return {
      id: key,
      label: label ? ownerT(label) : key,
      align: numeric || sum || money ? "end" : "start",
      tag: field.type === WidgetType.BADGE,
      total: sum ? { server } : undefined,
    };
  });
  const customListColumns =
    customSpec && mode !== "group"
      ? customColumns.filter((column) => column.column)
      : [];
  for (const column of customListColumns) {
    if (customSpec) {
      columns.push({
        id: customColumnId(customSpec, column),
        label: column.label,
        align: column.kind === "number" ? "end" : "start",
        tag: false,
      });
    }
  }
  const rowSums = (row: ResourceRecord): Record<string, ResourceSumValue> =>
    Object.fromEntries(
      sumSpecs.flatMap(({ field, currency }) => {
        const amount = toResourceDecimal(readResourceField(row, field));
        if (amount === undefined) {
          return [];
        }
        const code = currency ? readResourceField(row, currency) : undefined;
        return [
          [
            field,
            typeof code === "string" && code
              ? { amount, currency: code }
              : { amount },
          ],
        ];
      }),
    );
  // Row actions run on a selection without a form: their bound data already
  // satisfies the target's request, and the normal mutation path runs them.
  const runBulk = async (link: ResourceLink): Promise<ResourceBulkResult> => {
    const response = await apiClient.mutate(
      link.endpoint,
      logger,
      user,
      link.args.data,
      link.args.urlPathParams,
      locale,
      link.endpoint.options?.mutationOptions,
    );
    return response.success
      ? { ok: true }
      : { ok: false, reason: response.message };
  };
  // One record's action: runs, shows the outcome and reloads the list.
  const runAction = async (
    link: ResourceLink,
    label: string,
    requestData: Record<string, WidgetData>,
  ): Promise<boolean> => {
    const response = await apiClient.mutate(
      link.endpoint,
      logger,
      user,
      requestData,
      link.args.urlPathParams,
      locale,
      link.endpoint.options?.mutationOptions,
    );
    if (!response.success) {
      toast({
        variant: "destructive",
        title: t("actionFailed", { action: label }),
        description: response.message,
      });
      return false;
    }
    toast({ title: t("actionDone", { action: label }) });
    void apiClient.refetchEndpointVariants(endpoint, logger);
    return true;
  };
  // Date-only values are calendar days stored at UTC midnight: format them in
  // UTC so no viewer sees the previous day or a stray "1:00 AM".
  const dayFormat = new Intl.DateTimeFormat(toIntlLocale(locale), {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  const dateTimeFormat = new Intl.DateTimeFormat(toIntlLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const renderValue = (
    key: string,
    field: ExtractedField<string> | undefined,
    row: ResourceRecord,
  ): ReactNode => {
    const value = readResourceField(row, key);
    const override = slots.renderCell?.(key, value, row);
    if (override !== undefined) {
      return override;
    }
    if (!field || value === undefined || value === null || value === "") {
      return (
        <Span className="text-muted-foreground/60">{panelT("empty")}</Span>
      );
    }
    // Summed money columns: the amount in its row's currency ("€71.40").
    const money = [...sumSpecs, ...(view.money ?? [])].find(
      (spec) => spec.field === key,
    )?.currency;
    const code = money ? readResourceField(row, money) : undefined;
    if (
      typeof code === "string" &&
      code &&
      toResourceDecimal(value) !== undefined &&
      (typeof value === "number" || typeof value === "string")
    ) {
      return (
        <Span className="tabular-nums whitespace-nowrap">
          {formatMoney(value, code, toIntlLocale(locale))}
        </Span>
      );
    }
    if (field.type === WidgetType.TEXT) {
      const dateKind = "fieldType" in field ? field.fieldType : undefined;
      // A plain text field holding a calendar day (UTC midnight) is a date.
      if (dateKind === undefined && isCalendarDay(value)) {
        return (
          <Span className="tabular-nums whitespace-nowrap">
            {dayFormat.format(new Date(value))}
          </Span>
        );
      }
      if (
        (dateKind === FieldDataType.DATE ||
          dateKind === FieldDataType.DATETIME) &&
        (typeof value === "string" || value instanceof Date)
      ) {
        const date = new Date(value);
        if (!Number.isNaN(date.getTime())) {
          return (
            <Span className="tabular-nums whitespace-nowrap">
              {(dateKind === FieldDataType.DATE
                ? dayFormat
                : dateTimeFormat
              ).format(date)}
            </Span>
          );
        }
      }
      if (typeof value === "boolean") {
        return t(value ? "yes" : "no");
      }
      if (typeof value === "number") {
        return number.format(value);
      }
    }
    return (
      <LazyWidgetRenderer
        fieldName={key}
        loadingFallback={<Skeleton className="h-4 w-16 max-w-full" />}
        field={withValueNonStrict(
          field.type === WidgetType.TEXT
            ? { ...field, label: undefined }
            : field,
          value,
          row,
        )}
      />
    );
  };
  const titleField = visibleField(rowFields?.get(view.title))
    ? view.title
    : columns[0]?.id;
  // Fallback titles come from plain text columns only: an enum value is a
  // translation key, never a name.
  const stringColumns = plan.columns.filter(
    ({ key, field }) =>
      key !== titleField &&
      field.type === WidgetType.TEXT &&
      readOptions(field).length === 0 &&
      !(
        "fieldType" in field &&
        (field.fieldType === FieldDataType.DATE ||
          field.fieldType === FieldDataType.DATETIME)
      ),
  );
  const toRowView = ({
    id,
    row,
  }: {
    id: string;
    row: ResourceRecord;
  }): ResourceRowView => {
    const first = titleField
      ? scalarCell(readResourceField(row, titleField))
      : undefined;
    const fallback = stringColumns
      .map(({ key }) => readResourceField(row, key))
      .find(
        (value): value is string => typeof value === "string" && value !== "",
      );
    const name =
      slots.rowTitle?.(row) ??
      (typeof first === "string" && first
        ? first
        : typeof first === "number"
          ? number.format(first)
          : fallback);
    const open = view.open && resolveLink(view.open, row, boundRequest);
    const actionApplies = (ref: ResourceActionRef): boolean =>
      resourceActionApplies(
        ref.when,
        ref.when ? readResourceField(row, ref.when.field) : null,
      );
    const references = [
      ...(view.related ?? []),
      ...(view.activity ? [view.activity] : []),
    ];
    const links = references.flatMap((ref, index) => {
      const link = resolveLink(ref, row, boundRequest);
      return link
        ? [
            {
              id: `${resourceReferenceKey(ref)}-${index}`,
              label: link.title,
              run: link.open,
            },
          ]
        : [];
    });
    const groupValue = group
      ? scalarCell(readResourceField(row, group.field))
      : undefined;
    return {
      key: id,
      title: name ?? panelT("untitled"),
      untitled: name === undefined,
      groupKey: group ? JSON.stringify(groupValue) : undefined,
      badge: group ? renderValue(group.field, groupField, row) : undefined,
      cells: Object.fromEntries([
        ...plan.columns.map(({ key, field }): [string, ReactNode] => [
          key,
          renderValue(key, field, row),
        ]),
        ...customListColumns.flatMap((column): [string, ReactNode][] =>
          customSpec
            ? [
                [
                  customColumnId(customSpec, column),
                  <CustomColumnCell
                    key={column.key}
                    column={column}
                    value={readCustomValue(customSpec, row, column.key)}
                    locale={locale}
                    emptyLabel={panelT("empty")}
                  />,
                ],
              ]
            : [],
        ),
      ]),
      cellText: Object.fromEntries(
        stringColumns.flatMap(({ key }): [string, string][] => {
          const value = readResourceField(row, key);
          return typeof value === "string" && value !== ""
            ? [[key, value]]
            : [];
        }),
      ),
      empty: plan.columns
        .filter(({ key }) => {
          const value = readResourceField(row, key);
          return value === undefined || value === null || value === "";
        })
        .map(({ key }) => key),
      open: open?.open,
      links,
      sums: sumSpecs.length > 0 ? rowSums(row) : undefined,
      actions: (view.actions ?? []).flatMap(
        (ref, index): ResourceRowAction[] => {
          if (!actionApplies(ref)) {
            return [];
          }
          const link = resolveLink(ref, row, boundRequest);
          if (!link) {
            return [];
          }
          const actionMode = resourceActionMode(ref.method, ref.ask);
          const record = name ?? panelT("untitled");
          return [
            {
              id: `${resourceReferenceKey(ref)}-${index}`,
              label: link.title,
              placement: ref.placement ?? "menu",
              destructive: ref.method === "DELETE",
              run: (): void => {
                if (actionMode === "open") {
                  link.open();
                } else if (actionMode === "run") {
                  void runAction(link, link.title, link.args.data);
                } else {
                  setPendingAction({
                    label: link.title,
                    record,
                    link,
                    ask: actionMode === "ask" ? ref.ask : undefined,
                  });
                }
              },
            },
          ];
        },
      ),
      // Only actions that need no input run on a whole selection.
      bulk: (view.actions ?? []).flatMap((ref, index) => {
        const actionMode = resourceActionMode(ref.method, ref.ask);
        if (
          (actionMode !== "run" && actionMode !== "confirm") ||
          !actionApplies(ref)
        ) {
          return [];
        }
        const link = resolveLink(ref, row, boundRequest);
        return link
          ? [
              {
                id: `${resourceReferenceKey(ref)}-${index}`,
                label: link.title,
                run: (): Promise<ResourceBulkResult> => runBulk(link),
              },
            ]
          : [];
      }),
    };
  };
  const rows: ResourceRowView[] = records.map(toRowView);
  // Real per-group totals: exact key first, then the value's last dot
  // segment ("enums.leadStatus.new" -> "new"), see ResourceView group.counts.
  const columnRequestKey = JSON.stringify(boundRequest);
  const liveColumns =
    columnMode && columnState?.request === columnRequestKey
      ? columnState
      : undefined;
  const groupCounts = group?.counts
    ? (liveColumns?.counts ??
      readResourceRecord(readResourceField(result, group.counts)))
    : undefined;
  const groupCount = (value: WidgetData): number | undefined => {
    if (
      !groupCounts ||
      (typeof value !== "string" && typeof value !== "number")
    ) {
      return undefined;
    }
    const key = String(value);
    const count = [key, lastSegment(key)]
      .filter((candidate) => Object.hasOwn(groupCounts, candidate))
      .map((candidate) => groupCounts[candidate])
      .find((candidate) => typeof candidate === "number");
    return typeof count === "number" ? count : 0;
  };
  const groups: ResourceGroupView[] | undefined = group
    ? [
        ...groupOptions.map((option) => ({
          key: JSON.stringify(option.value),
          label: ownerT(option.label),
          count: groupCount(option.value),
        })),
        ...[
          ...new Set(
            records.map(({ row }) =>
              JSON.stringify(scalarCell(readResourceField(row, group.field))),
            ),
          ),
        ]
          .filter(
            (key) =>
              !groupOptions.some(
                (option) => JSON.stringify(option.value) === key,
              ),
          )
          .map((key) => {
            const sample = records.find(
              ({ row }) =>
                JSON.stringify(
                  scalarCell(readResourceField(row, group.field)),
                ) === key,
            );
            return {
              key,
              label: groupLabel(
                sample ? readResourceField(sample.row, group.field) : undefined,
              ),
              count: groupCount(
                sample ? readResourceField(sample.row, group.field) : undefined,
              ),
            };
          }),
      ]
    : undefined;
  // Tabs per group filter option with real counts (view.group.tabs), in
  // list and cards: the kanban already shows every group as a column.
  const tabsFilter = group?.tabs && mode !== "group" ? group.filter : undefined;
  const tabValue = tabsFilter
    ? JSON.stringify(readResourceField(read.request, tabsFilter))
    : undefined;
  const tabs = tabsFilter ? (
    <Div
      role="tablist"
      className="flex gap-1 overflow-x-auto border-b px-3 @3xl:px-4"
    >
      {readOptions(fieldAt(tabsFilter)).map((option) => {
        const active = JSON.stringify(option.value) === tabValue;
        const count = groupCount(option.value);
        return (
          <Button
            key={String(option.value)}
            type="button"
            role="tab"
            variant="ghost"
            size="unset"
            aria-selected={active}
            disabled={loading}
            className={cn(
              "-mb-px h-10 shrink-0 gap-1.5 rounded-none border-b-2 px-3 text-sm",
              active
                ? "border-primary font-semibold text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            onClick={() => apply({ [tabsFilter]: option.value })}
          >
            {ownerT(option.label)}
            {count === undefined ? null : (
              <Span className="tabular-nums text-muted-foreground">
                {number.format(count)}
              </Span>
            )}
          </Button>
        );
      })}
    </Div>
  ) : undefined;
  // Kanban columns that load their own rows (view.group.filter), like Odoo.
  const groupFilter = columnMode ? group?.filter : undefined;
  const groupValues = new Map<string, WidgetData>([
    ...groupOptions.map((option): [string, WidgetData] => [
      JSON.stringify(option.value),
      option.value,
    ]),
    ...records.map(({ row }): [string, WidgetData] => {
      const value = scalarCell(readResourceField(row, group?.field ?? ""));
      return [JSON.stringify(value), value];
    }),
  ]);
  const filterOptions = groupFilter ? readOptions(fieldAt(groupFilter)) : [];
  const columnFilter = (key: string): WidgetData | undefined =>
    groupFilter
      ? groupFilterValue(
          endpoint,
          groupFilter,
          filterOptions,
          groupValues.get(key),
        )
      : undefined;
  // An active filter on the group field keeps only the columns it selects.
  const activeGroupFilter = groupFilter
    ? readResourceField(read.request, groupFilter)
    : undefined;
  const selectedByFilter = (key: string): boolean => {
    if (!hasValue(activeGroupFilter)) {
      return true;
    }
    const value = columnFilter(key);
    const wanted = Array.isArray(value) ? value : [value];
    const active = Array.isArray(activeGroupFilter)
      ? activeGroupFilter
      : [activeGroupFilter];
    return wanted.some((entry) =>
      active.some((item) => JSON.stringify(item) === JSON.stringify(entry)),
    );
  };
  // A filter value that names no group (an "all" option) keeps every column.
  const filteredGroups =
    groupFilter && groups
      ? groups.filter((entry) => selectedByFilter(entry.key))
      : groups;
  const columnGroups =
    filteredGroups && filteredGroups.length === 0 ? groups : filteredGroups;
  // At most two columns load at once, in enum order: a column starts once
  // the column two places before it has settled. Nothing starts while the
  // page query itself is still running (single-connection databases).
  const queue = (columnGroups ?? [])
    .filter((entry) => (entry.count ?? 0) > 0)
    .map(({ key }) => key);
  const settled = liveColumns?.settled ?? [];
  const columnEnabled = (key: string): boolean => {
    const index = queue.indexOf(key);
    const gate = queue[index - 2];
    return (
      !loading && index >= 0 && (gate === undefined || settled.includes(gate))
    );
  };
  const onColumnSettled = (key: string, response: WidgetData): void => {
    const counts = group?.counts
      ? readResourceRecord(
          readResourceField(readResourceRecord(response), group.counts),
        )
      : undefined;
    setColumnState((current) => {
      const base =
        current?.request === columnRequestKey
          ? current
          : { request: columnRequestKey, settled: [] };
      const nextCounts = counts ?? base.counts;
      if (
        current === base &&
        base.settled.includes(key) &&
        JSON.stringify(nextCounts) === JSON.stringify(base.counts)
      ) {
        return current;
      }
      return {
        request: columnRequestKey,
        settled: base.settled.includes(key)
          ? base.settled
          : [...base.settled, key],
        counts: nextCounts,
      };
    });
  };
  const columnBody = groupFilter
    ? (entry: ResourceGroupView): ReactNode => {
        const value = columnFilter(entry.key);
        if (value === undefined) {
          return undefined;
        }
        return (
          <KanbanColumnRows
            key={entry.key}
            endpoint={endpoint}
            view={view}
            request={writeResourceField(boundRequest, groupFilter, value)}
            total={entry.count ?? 0}
            locale={locale}
            enabled={columnEnabled(entry.key)}
            onSettled={(response) => onColumnSettled(entry.key, response)}
            renderRow={(record) => {
              const row = toRowView(record);
              return (
                <ResourceRecordCard
                  key={row.key}
                  row={{ ...row, badge: undefined }}
                  columns={columns}
                  titleColumn={titleField}
                  groupColumn={group?.field}
                  locale={locale}
                />
              );
            }}
          />
        );
      }
    : undefined;

  // Kanban drag and drop (view.group.move): the move binds a row made of
  // the card's identity and the target column's group value.
  const move = view.group?.move;
  const onMove =
    move && group
      ? (rowKey: string, groupKey: string): void => {
          const label = groupLabel(groupValues.get(groupKey));
          const link = resolveLink(
            move,
            {
              [view.identity]: rowKey,
              [group.field]: groupValues.get(groupKey) ?? null,
            },
            boundRequest,
          );
          if (!link) {
            toast({
              variant: "destructive",
              title: t("actionFailed", { action: label }),
            });
            return;
          }
          void runAction(link, label, link.args.data);
        }
      : undefined;

  // Alternative bodies.
  const rowsByKey = new Map(rows.map((row) => [row.key, row]));
  const recordsByKey = new Map(records.map(({ id, row }) => [id, row]));
  const body =
    mode === "calendar" && calendar ? (
      <ResourceCalendar
        rows={records.map(({ id }) => ({ key: id, cells: {} }))}
        day={(key) =>
          resourceCalendarDay(
            readResourceField(recordsByKey.get(key), calendar.field),
            calendar,
          )
        }
        render={(items) => (
          <Div className="flex min-w-0 flex-col gap-2">
            {items.flatMap(({ key }) => {
              const row = rowsByKey.get(key);
              return row
                ? [
                    <ResourceRecordCard
                      key={key}
                      row={row}
                      columns={columns}
                      titleColumn={titleField}
                      locale={locale}
                    />,
                  ]
                : [];
            })}
          </Div>
        )}
        locale={locale}
        partial={plan.population === "page"}
      />
    ) : (mode === "pivot" || mode === "graph") && aggregate && group ? (
      <ResourceAggregate
        groups={aggregate}
        mode={mode}
        label={groupTitle}
        locale={locale}
        groupLabel={groupLabel}
        measures={(view.measures ?? []).map((measure) => {
          const key =
            measure.kind === "sum"
              ? readLabels(rowFields?.get(measure.field))
              : undefined;
          return {
            id: measure.kind === "count" ? "count" : `sum:${measure.field}`,
            label: key ? ownerT(key) : t("recordCount"),
          };
        })}
      />
    ) : undefined;

  // Pager.
  const total = page.total;
  const from =
    total === undefined || total === 0
      ? 0
      : (page.page - 1) * page.pageSize + 1;
  const to =
    total === undefined ? 0 : Math.min(page.page * page.pageSize, total);
  const pager =
    total !== undefined && total > 0
      ? {
          from,
          to,
          total,
          onPrevious:
            plan.population === "page" && page.page > 1
              ? (): void =>
                  read.apply(
                    resourcePagePatch(
                      view.paging,
                      page.page - 1,
                      page.pageSize,
                    ),
                    true,
                  )
              : undefined,
          onNext:
            plan.population === "page" && to < total
              ? (): void =>
                  read.apply(
                    resourcePagePatch(
                      view.paging,
                      page.page + 1,
                      page.pageSize,
                    ),
                    true,
                  )
              : undefined,
        }
      : undefined;
  const cursorField =
    view.paging.kind === "cursor" ? view.paging.cursor : undefined;
  const footer =
    cursorField && (page.next || cursorHistory.length > 0) ? (
      <Div className="flex flex-row justify-end gap-2 border-t px-4 py-2">
        <Button
          type="button"
          size="unset"
          variant="outline"
          className="h-8 px-3 text-sm"
          disabled={loading || !cursorHistory.length}
          onClick={() => {
            read.apply({ [cursorField]: cursorHistory.at(-1) }, true);
            setCursorHistory((previous) => previous.slice(0, -1));
          }}
        >
          {t("previous")}
        </Button>
        <Button
          type="button"
          size="unset"
          variant="outline"
          className="h-8 px-3 text-sm"
          disabled={loading || !page.next}
          onClick={() => {
            read.apply({ [cursorField]: page.next }, true);
            setCursorHistory((previous) => [
              ...previous,
              readResourceField(read.request, cursorField),
            ]);
          }}
        >
          {t("next")}
        </Button>
      </Div>
    ) : undefined;

  const totals = view.totals
    ? z
        .array(collectionAmountSchema)
        .safeParse(readResourceField(result, view.totals))
    : undefined;
  // The list footer already shows these totals under their column.
  const totalsInFooter =
    mode === "list" &&
    sumSpecs.some((spec) => spec.total && spec.total === view.totals);
  const totalsNode =
    !totalsInFooter && totals?.success && totals.data.length > 0 ? (
      <>
        <Span>{t("filteredTotal")}</Span>
        {totals.data.map((amount) => (
          <Span
            key={amount.currency}
            className="font-semibold tabular-nums text-foreground"
          >
            {formatCollectionAmount(amount, locale)}
          </Span>
        ))}
      </>
    ) : undefined;

  // Export of selected rows: the visible columns as plain values, enum
  // labels in the viewer's language.
  const exportCell = (
    field: ExtractedField<string>,
    value: WidgetData,
  ): string | number | boolean | null => {
    const option = readOptions(field).find(
      (candidate) => candidate.value === value,
    );
    if (option) {
      return ownerT(option.label);
    }
    const dateOnly =
      "fieldType" in field && field.fieldType === FieldDataType.DATE;
    if (value instanceof Date) {
      return dateOnly ? value.toISOString().slice(0, 10) : value.toISOString();
    }
    if (
      dateOnly &&
      typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T/u.test(value)
    ) {
      return value.slice(0, 10);
    }
    return typeof value === "string" ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
      ? value
      : null;
  };
  const exportRows = (
    keys: readonly string[],
    columnIds: readonly string[],
  ): void => {
    const chosen = columnIds.flatMap(
      (id) => plan.columns.find(({ key }) => key === id) ?? [],
    );
    const labels = chosen.map(({ key, field }) => {
      const label = readLabels(field);
      return label ? ownerT(label) : key;
    });
    const headers = chosen.map(({ key }, index) =>
      labels.indexOf(labels[index] ?? key) === index
        ? (labels[index] ?? key)
        : `${labels[index] ?? key} (${key})`,
    );
    // Custom field columns: the company's label, values as shown.
    const customChosen = customSpec
      ? customListColumns.filter((column) =>
          columnIds.includes(customColumnId(customSpec, column)),
        )
      : [];
    const customHeaders = customChosen.map((column) =>
      [...headers, ...labels].includes(column.label)
        ? `${column.label} (${column.key})`
        : column.label,
    );
    const csvRows = records
      .filter(({ id }) => keys.includes(id))
      .map(({ id, row }) => ({
        key: id,
        cells: Object.fromEntries<string | number | boolean | null>([
          ...chosen.map(
            (
              { key, field },
              index,
            ): [string, string | number | boolean | null] => [
              headers[index] ?? key,
              exportCell(field, readResourceField(row, key)),
            ],
          ),
          ...customChosen.map(
            (column, index): [string, string | number | boolean | null] => [
              customHeaders[index] ?? column.label,
              customSpec
                ? (formatCustomValue(
                    column,
                    readCustomValue(customSpec, row, column.key),
                    locale,
                  ) ?? null)
                : null,
            ],
          ),
        ]),
      }));
    downloadFile(
      `${endpoint.path.join("-")}.csv`,
      senseTableCsv([...headers, ...customHeaders], csvRows, {
        source: viewId,
        rows: String(csvRows.length),
      }),
      "text/csv;charset=utf-8",
    );
  };

  const primary =
    slots.buttons ??
    (createAction && view.create !== false ? (
      <ControlPanelNewButton
        locale={locale}
        onClick={createAction.open}
        disabled={loading}
      />
    ) : undefined);
  // "Nothing yet" unless the user narrowed the list: a search, or a filter
  // or preset value other than the request's default. Default values and
  // the company scope are where every list starts, not a user's filter.
  const filtered =
    filterKeys.some((key) => {
      // Sorting orders the list; it never hides a record.
      if (!(view.filters ?? []).includes(key)) {
        return false;
      }
      const value = readResourceField(read.request, key);
      return hasValue(value) && !isDefaultRequestValue(endpoint, key, value);
    }) ||
    (typeof requestSearch === "string" && requestSearch.trim() !== "");

  return (
    <ResourceWorkspace
      locale={locale}
      title={title}
      primary={primary}
      empty={{
        filtered,
        title: view.empty ? ownerT(view.empty.title) : undefined,
        hint: view.empty?.hint ? ownerT(view.empty.hint) : undefined,
        action: primary,
      }}
      actions={slots.toolbarLeading}
      search={search}
      pager={groupFilter ? undefined : pager}
      modes={modes}
      mode={mode}
      onModeChange={setMode}
      columns={columns}
      titleColumn={titleField}
      groupColumn={group?.field}
      rows={rows}
      groups={columnGroups}
      groupedList={configuration.grouped === true && mode === "list"}
      body={body}
      columnBody={columnBody}
      onMove={onMove}
      header={
        tabs && slots.header ? (
          <>
            {tabs}
            {slots.header}
          </>
        ) : (
          (tabs ?? slots.header)
        )
      }
      totals={totalsNode}
      footer={
        footer || slots.footer ? (
          <>
            {footer}
            {slots.footer}
          </>
        ) : undefined
      }
      loading={loading}
      disabled={loading}
      completeTotals={
        hasCompleteResourceViewPopulation(
          plan,
          readResourceField(result, view.rows),
        ) ||
        // One page that holds every matching record.
        ((view.paging.kind === "page" || view.paging.kind === "offset") &&
          page.total === records.length)
      }
      onExport={exportRows}
      onBulkSettled={() => {
        void apiClient.refetchEndpointVariants(endpoint, logger);
      }}
      bulkEdit={
        view.bulkEdit && bulkEditEndpoint
          ? {
              label: t("bulkEdit"),
              render: (keys, close) =>
                view.bulkEdit ? (
                  <ResourceBulkEditDialog
                    spec={view.bulkEdit}
                    endpoint={bulkEditEndpoint}
                    keys={keys}
                    titles={new Map(rows.map((row) => [row.key, row.title]))}
                    locale={locale}
                    onClose={close}
                    onSettled={() => {
                      void apiClient.refetchEndpointVariants(endpoint, logger);
                    }}
                  />
                ) : null,
            }
          : undefined
      }
      dialog={
        pendingAction && (
          <ResourceActionDialog
            pending={pendingAction}
            locale={locale}
            onRun={(requestData) =>
              runAction(pendingAction.link, pendingAction.label, requestData)
            }
            onClose={() => setPendingAction(undefined)}
          />
        )
      }
    />
  );
}
