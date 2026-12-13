import type { ComponentType, ReactNode } from "react";
import { z } from "zod";

import { senseTimezoneSchema } from "../../dataflow/views/contracts/schema";
import type { CollectionAmount } from "../../unified-ui/templates/collection/model";
import type { WidgetData } from "../utils/json";
import type {
  InferRequestInput,
  InferRequestOutput,
  InferResponseOutput,
} from "./create";
import type {
  BulkEditResult,
  CustomColumn,
  CustomColumnValues,
} from "./custom-columns";
import type { CreateApiEndpointAny } from "./endpoint-base";
import { Methods } from "./enums";
import { uiEndpointRefSchema, uiIdSchema, uiReadRefSchema } from "./ui-binding";

const fieldKey = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/u)
  .refine(
    (value) => !["__proto__", "constructor", "prototype"].includes(value),
  );
const fieldList = z.array(fieldKey).min(1).max(64);
/**
 * Request and response fields may sit one container deep, as the framework's
 * pagination widget and grouped filter containers do: "paginationInfo.page".
 */
const fieldPath = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?$/u)
  .refine((value) =>
    value
      .split(".")
      .every(
        (segment) =>
          !["__proto__", "constructor", "prototype"].includes(segment),
      ),
  );
const fieldPathList = z.array(fieldPath).min(1).max(64);

const bindingValue = z.union([
  fieldKey,
  z.strictObject({ row: fieldKey }),
  z.strictObject({
    request: fieldPath,
    whenPresent: z.literal(true).optional(),
  }),
]);
const bindingMap = z.record(fieldKey, bindingValue);
const bindSchema = z.strictObject({
  data: bindingMap.optional(),
  urlPathParams: bindingMap.optional(),
});

export const resourceViewRefSchema = uiEndpointRefSchema.extend({
  bind: bindSchema,
});
const resourceReadRefSchema = uiReadRefSchema.extend({ bind: bindSchema });
/**
 * A row action. `ask` names target request fields the row cannot supply
 * (a quantity, a reason): the list asks for them in a small dialog rendered
 * from the target definition. `placement: "button"` shows the action as a
 * button on the row; the default puts it in the row's overflow menu.
 * DELETE actions always confirm first; PATCH/PUT without `ask` open the
 * target's form instead of running in place.
 */
const presetValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);
/**
 * Row condition of an action: it shows only on rows whose `field` holds one
 * of `in` (Dispose only on active assets, Won/Lost only on open deals).
 * A missing value counts as null.
 */
const actionWhenSchema = z.strictObject({
  field: fieldKey,
  in: z.array(presetValue).min(1).max(32),
});
export const resourceActionRefSchema = resourceViewRefSchema.extend({
  ask: z.array(fieldKey).min(1).max(16).optional(),
  placement: z.enum(["button", "menu"]).optional(),
  when: actionWhenSchema.optional(),
});
export type ResourceActionWhen = z.infer<typeof actionWhenSchema>;

/**
 * Bulk editing on a list selection (Odoo's mass edit): the user picks one of
 * `fields`, sets its value once, and the target applies it to every selected
 * record. The target receives the selected identities in `ids` and answers
 * one entry per record in `results` (see `bulkEditResultSchema`); it checks
 * permissions per record, so one forbidden record never blocks the others.
 */
export const resourceBulkEditSchema = uiEndpointRefSchema.extend({
  method: z.enum(["POST", "PATCH", "PUT"]),
  ids: fieldKey,
  fields: z.array(fieldKey).min(1).max(32),
  results: fieldKey,
});
export type ResourceBulkEdit = z.infer<typeof resourceBulkEditSchema>;

/**
 * Company-defined extra fields (custom fields) on the listed records: the
 * response field `fields` holds their definitions (`customColumnSchema`),
 * each row's `values` field their values by key, and the request field
 * `filter` takes "key=value" filters. Labels are the company's own words:
 * shown as typed, never translated.
 */
export const resourceCustomColumnsSchema = z.strictObject({
  fields: fieldKey,
  values: fieldKey,
  filter: fieldPath.optional(),
});
export type ResourceCustomColumns = z.infer<typeof resourceCustomColumnsSchema>;

/** Whether a row action applies to this row (see `when`). */
export function resourceActionApplies(
  when: ResourceActionWhen | undefined,
  value: WidgetData,
): boolean {
  if (!when) {
    return true;
  }
  const current = value instanceof Date ? value.toISOString() : (value ?? null);
  return when.in.some((candidate) => candidate === current);
}
const presetSchema = z.strictObject({
  id: uiIdSchema,
  title: z
    .string()
    .regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/u)
    .max(240),
  request: z.record(fieldPath, z.union([presetValue, z.array(presetValue)])),
  /** A visit without request arguments opens with this preset applied. */
  default: z.literal(true).optional(),
});

const pagingSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("page"),
    page: fieldPath,
    pageSize: fieldPath,
    total: fieldPath,
    appliedPage: fieldPath.optional(),
    appliedPageSize: fieldPath.optional(),
  }),
  z.strictObject({
    kind: z.literal("offset"),
    limit: fieldPath,
    offset: fieldPath,
    total: fieldPath,
    appliedOffset: fieldPath.optional(),
    appliedLimit: fieldPath.optional(),
  }),
  z.strictObject({
    kind: z.literal("cursor"),
    cursor: fieldPath,
    next: fieldPath,
  }),
  z.strictObject({
    kind: z.literal("complete"),
    max: z.number().int().positive(),
  }),
]);

export const resourceViewSchema = z.strictObject({
  rows: fieldPath,
  identity: fieldKey,
  title: fieldKey,
  columns: fieldList.optional(),
  filters: fieldPathList.optional(),
  sort: fieldPathList.optional(),
  paging: pagingSchema,
  /**
   * The layout a first visit opens in (e.g. "group" for a pipeline's kanban).
   * Ignored when that layout is not available; a saved layout wins.
   */
  defaultLayout: z
    .enum(["list", "cards", "group", "calendar", "pivot", "graph"])
    .optional(),
  /**
   * False hides the automatic New button (lists filled by another flow, such
   * as point-of-sale receipts).
   */
  create: z.literal(false).optional(),
  group: z
    .strictObject({
      field: fieldKey,
      counts: fieldPath.optional(),
      filter: fieldPath.optional(),
      /**
       * Kanban drag and drop: the mutation that moves a card to another
       * column. Its bindings read the row with the target column's value in
       * place of the group field (like a record statusbar's `update`).
       */
      move: resourceViewRefSchema.optional(),
      /**
       * List and cards show the group filter's options as tabs with their
       * counts (needs `filter` and `counts`).
       */
      tabs: z.literal(true).optional(),
    })
    .optional(),
  calendar: z
    .discriminatedUnion("basis", [
      z.strictObject({ basis: z.literal("date"), field: fieldKey }),
      z.strictObject({
        basis: z.literal("instant"),
        field: fieldKey,
        timezone: senseTimezoneSchema,
      }),
    ])
    .optional(),
  totals: fieldKey.optional(),
  /**
   * List footer totals per column, like Odoo's list sums. `currency` names
   * the row field holding each row's currency; sums never mix currencies.
   * `total` names a response field with the full-filter amounts of this
   * column; it wins over the sum of the loaded page.
   */
  sums: z
    .array(
      z.strictObject({
        field: fieldKey,
        currency: fieldKey.optional(),
        total: fieldKey.optional(),
      }),
    )
    .min(1)
    .max(16)
    .optional(),
  /**
   * Money columns without a footer total (a unit price, a unit cost): shown
   * as an amount in the row's currency, like summed columns.
   */
  money: z
    .array(z.strictObject({ field: fieldKey, currency: fieldKey }))
    .min(1)
    .max(16)
    .optional(),
  company: z
    .strictObject({ request: fieldPath, response: fieldKey.optional() })
    .optional(),
  measures: z
    .array(
      z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("count") }),
        z.strictObject({
          kind: z.literal("sum"),
          field: fieldKey,
          unit: z.literal("count"),
        }),
      ]),
    )
    .min(1)
    .max(16)
    .optional(),
  savable: fieldPathList.optional(),
  /**
   * Named filters in the control panel. A list link selects one with
   * `?preset=<id>`; single fields with `?arg.<field>=<value>` (see
   * `deserializeNavigationData` for booleans, arrays and nested fields).
   */
  presets: z.array(presetSchema).max(64).optional(),
  /**
   * Empty state when nothing exists yet (no search, no filter): translation
   * keys of the owning endpoint, e.g. "No invoices yet". A filtered empty
   * list always says that nothing matches.
   */
  empty: z
    .strictObject({
      title: presetSchema.shape.title,
      hint: presetSchema.shape.title.optional(),
    })
    .optional(),
  open: resourceReadRefSchema.optional(),
  related: z.array(resourceReadRefSchema).max(32).optional(),
  actions: z.array(resourceActionRefSchema).max(32).optional(),
  bulkEdit: resourceBulkEditSchema.optional(),
  custom: resourceCustomColumnsSchema.optional(),
  activity: resourceReadRefSchema.optional(),
});

export type ResourceView = z.infer<typeof resourceViewSchema>;
export type ResourceViewControls = ComponentType<{ children: ReactNode }>;
export type LocalResourceView = ResourceView & {
  controls?: ResourceViewControls;
};
export type ResourceViewRef = z.infer<typeof resourceViewRefSchema>;
export type ResourceReadRef = z.infer<typeof resourceReadRefSchema>;
export type ResourceActionRef = z.infer<typeof resourceActionRefSchema>;
export type ResourceActionPlacement = NonNullable<
  ResourceActionRef["placement"]
>;
type Bind = ResourceViewRef["bind"];
type PresetValue = z.infer<typeof presetValue>;

type StringKey<T> = [T] extends [never] ? never : Extract<keyof T, string>;
type MatchingKey<T, TValue> = {
  [K in StringKey<T>]-?: [NonNullable<T[K]>] extends [never]
    ? never
    : [T[K]] extends [TValue]
      ? K
      : never;
}[StringKey<T>];

/** A container value that can hold one more level of named fields. */
type NestedRecord<T> =
  NonNullable<T> extends readonly WidgetData[] | Date
    ? never
    : NonNullable<T> extends Record<string, WidgetData>
      ? NonNullable<T>
      : never;
/** Top-level keys plus keys one container deep, e.g. "paginationInfo.page". */
type StringPath<T> =
  | StringKey<T>
  | {
      [K in StringKey<T>]-?: `${K}.${StringKey<NestedRecord<T[K]>>}`;
    }[StringKey<T>];
type PathValue<
  T,
  TPath extends string,
> = TPath extends `${infer THead}.${infer TTail}`
  ? THead extends StringKey<T>
    ? TTail extends StringKey<NestedRecord<T[THead]>>
      ?
          | NestedRecord<T[THead]>[TTail]
          | (undefined extends T[THead] ? undefined : never)
      : never
    : never
  : TPath extends StringKey<T>
    ? T[TPath]
    : never;
type MatchingPath<T, TValue> = {
  [P in StringPath<T>]-?: [NonNullable<PathValue<T, P>>] extends [never]
    ? never
    : [PathValue<T, P>] extends [TValue]
      ? P
      : never;
}[StringPath<T>];

type RowListKey<T> = {
  [P in StringPath<T>]-?: NonNullable<
    PathValue<T, P>
  > extends readonly (infer TRow)[]
    ? TRow extends Record<string, WidgetData>
      ? P
      : never
    : never;
}[StringPath<T>];

type FieldChild<TFields, TKey> = TFields extends {
  children: infer TChildren;
}
  ? TKey extends keyof TChildren
    ? TChildren[TKey]
    : never
  : never;

type RowFieldChildren<TFields, TRows> =
  TRows extends `${infer THead}.${infer TTail}`
    ? RowFieldChildren<FieldChild<TFields, THead>, TTail>
    : FieldChild<TFields, TRows> extends {
          child: { children: infer TRowFields };
        }
      ? TRowFields
      : never;

type ResourceRowsKey<TFields, TResponse> = {
  [K in RowListKey<TResponse>]: [RowFieldChildren<TFields, K>] extends [never]
    ? never
    : K;
}[RowListKey<TResponse>];

type VisibleColumnKey<
  TFields,
  TRows,
  TRow,
  TWidgets = RowFieldChildren<TFields, TRows>,
> = {
  [
    K in Extract<MatchingKey<TRow, ViewScalar>, StringKey<TWidgets>>
  ]-?: TWidgets[K] extends
    | { hidden: true | ((data: WidgetData) => boolean) }
    | { visibleFor: readonly [] }
    ? never
    : TWidgets[K] extends
          | { label: string }
          | { text: string }
          | { content: string }
      ? K
      : never;
}[Extract<MatchingKey<TRow, ViewScalar>, StringKey<TWidgets>>];

type RowAt<T, TPath extends string> =
  NonNullable<PathValue<T, TPath>> extends readonly (infer TRow)[]
    ? TRow
    : never;
type ViewScalar = string | number | boolean | Date | null | undefined;
type OptionalNumber = number | undefined;
type PresetInput = PresetValue | PresetValue[] | undefined;
type AllBindings<TFields, TRow> =
  | StringKey<TRow>
  | { row: StringKey<TRow> }
  | { request: StringKey<InferRequestOutput<TFields>>; whenPresent?: true };
type BindingsFrom<TFields, TRow> = {
  data?: Record<string, AllBindings<TFields, TRow>>;
  urlPathParams?: Record<string, AllBindings<TFields, TRow>>;
};

const sourceRows = Symbol("resourceViewSourceRows");
type AuthoredRef<TMethod extends ResourceViewRef["method"], TRows, TBind> = {
  method: TMethod;
  path: string[];
  bind: TBind;
  ask?: string[];
  placement?: ResourceActionPlacement;
  when?: ResourceActionWhen;
  [sourceRows]: TRows;
};

type Paging<TRequest, TResponse> =
  | {
      kind: "page";
      page: MatchingPath<TRequest, OptionalNumber>;
      pageSize: MatchingPath<TRequest, OptionalNumber>;
      total: MatchingPath<TResponse, number>;
      appliedPage?: MatchingPath<TResponse, number>;
      appliedPageSize?: MatchingPath<TResponse, number>;
    }
  | {
      kind: "offset";
      limit: MatchingPath<TRequest, OptionalNumber>;
      offset: MatchingPath<TRequest, OptionalNumber>;
      total: MatchingPath<TResponse, number>;
      appliedOffset?: MatchingPath<TResponse, number>;
      appliedLimit?: MatchingPath<TResponse, number>;
    }
  | {
      kind: "cursor";
      cursor: MatchingPath<TRequest, string | null | undefined>;
      next: MatchingPath<TResponse, string | null | undefined>;
    }
  | { kind: "complete"; max: number };

type AuthoredView<
  TKey extends string,
  TFields,
  TRequest,
  TResponse,
  TRows extends string,
  TRow = RowAt<TResponse, TRows>,
  TRead = AuthoredRef<"GET", TRows, BindingsFrom<TFields, TRow>>,
  TAction = AuthoredRef<
    ResourceViewRef["method"],
    TRows,
    BindingsFrom<TFields, TRow>
  >,
> = {
  rows: TRows;
  identity: MatchingKey<TRow, string | number>;
  title: MatchingKey<TRow, string | number | null | undefined>;
  columns?: VisibleColumnKey<TFields, TRows, TRow>[];
  filters?: StringPath<TRequest>[];
  sort?: StringPath<TRequest>[];
  paging: Paging<InferRequestOutput<TFields>, TResponse>;
  /** Layout of a first visit; a saved layout wins. */
  defaultLayout?: "list" | "cards" | "group" | "calendar" | "pivot" | "graph";
  /** False hides the automatic New button. */
  create?: false;
  group?: {
    field: MatchingKey<TRow, string | number | boolean | null | undefined>;
    /**
     * Response record with the real total per group across every page, so
     * kanban shows every stage with its full count. A group value matches a
     * count by its exact key first, then by the value's last dot segment
     * ("enums.leadStatus.campaignRunning" -> "campaignRunning").
     */
    counts?: MatchingPath<TResponse, Record<string, number> | undefined>;
    /**
     * Request filter that narrows the list to one group. Kanban then loads
     * every column on its own (first rows plus "load more") instead of
     * splitting one page. The group value maps to the filter's option with
     * the same value, then the same last dot segment; array filters get the
     * value wrapped in an array.
     */
    filter?: StringPath<TRequest>;
    /**
     * Kanban drag and drop: the mutation that moves a card to the column it
     * is dropped on. Bindings read the row with the target column's value in
     * place of the group field.
     */
    move?: TAction;
    /** Tabs per group filter option with counts, above list and cards. */
    tabs?: true;
  };
  calendar?:
    | {
        basis: "date";
        field: MatchingKey<TRow, string | Date | null | undefined>;
      }
    | {
        basis: "instant";
        field: MatchingKey<TRow, string | Date | null | undefined>;
        timezone: string;
      };
  totals?: MatchingKey<TResponse, readonly CollectionAmount[] | undefined>;
  sums?: {
    /** A number or decimal string column. */
    field: MatchingKey<TRow, number | string | null | undefined>;
    currency?: MatchingKey<TRow, string | null | undefined>;
    total?: MatchingKey<TResponse, readonly CollectionAmount[] | undefined>;
  }[];
  money?: {
    /** A number or decimal string column. */
    field: MatchingKey<TRow, number | string | null | undefined>;
    currency: MatchingKey<TRow, string | null | undefined>;
  }[];
  company?: {
    /** May sit one container deep, e.g. "filters.companyId". */
    request: MatchingPath<
      InferRequestOutput<TFields>,
      string | null | undefined
    >;
    response?: MatchingKey<TResponse, string | null | undefined>;
  };
  measures?: (
    | { kind: "count" }
    | { kind: "sum"; field: MatchingKey<TRow, number>; unit: "count" }
  )[];
  controls?: ResourceViewControls;
  savable?: MatchingPath<TRequest, PresetInput>[];
  presets?: {
    id: string;
    title: TKey;
    request: {
      [P in MatchingPath<TRequest, PresetInput>]?: PathValue<TRequest, P>;
    };
    /** A visit without request arguments opens with this preset applied. */
    default?: true;
  }[];
  /** Empty state before the first record exists: "No invoices yet". */
  empty?: { title: TKey; hint?: TKey };
  open?: TRead;
  related?: TRead[];
  actions?: TAction[];
  /** Mass edit of a selection, see `resourceBulkEdit`. */
  bulkEdit?: ResourceBulkEdit;
  custom?: {
    fields: MatchingKey<TResponse, readonly CustomColumn[] | undefined>;
    values: MatchingKey<TRow, CustomColumnValues | undefined>;
    filter?: MatchingPath<TRequest, readonly string[] | undefined>;
  };
  activity?: TRead;
};

/** Checked only at the two authoring entry points. Consumers see the serializable shape. */
export type ResourceViewConfig<
  TKey extends string,
  TFields,
  TResponse = InferResponseOutput<TFields>,
> = {
  [K in ResourceRowsKey<TFields, TResponse>]: AuthoredView<
    TKey,
    TFields,
    InferRequestInput<TFields>,
    TResponse,
    K
  >;
}[ResourceRowsKey<TFields, TResponse>];

type RequiredKey<T> = {
  [K in StringKey<T>]-?: undefined extends T[K] ? never : K;
}[StringKey<T>];

type CompatibleKey<TSource, TValue> = {
  [K in MatchingKey<TSource, ViewScalar>]-?: [NonNullable<TSource[K]>] extends [
    never,
  ]
    ? never
    : [Exclude<TSource[K], undefined>] extends [TValue]
      ? undefined extends TSource[K]
        ? undefined extends TValue
          ? K
          : never
        : K
      : never;
}[MatchingKey<TSource, ViewScalar>];
type BindingSource<TRow, TRequest, TValue> =
  | CompatibleKey<TRow, TValue>
  | {
      row: CompatibleKey<{ [K in keyof TRow]-?: NonNullable<TRow[K]> }, TValue>;
    }
  | { request: CompatibleKey<TRequest, TValue>; whenPresent?: never }
  | {
      request: CompatibleKey<
        { [K in keyof TRequest]-?: NonNullable<TRequest[K]> },
        TValue
      >;
      whenPresent: true;
    };

type BindingFields<TTarget, TRow, TRequest> = [StringKey<TTarget>] extends [
  never,
]
  ? Record<string, never>
  : {
      [K in RequiredKey<TTarget>]: BindingSource<TRow, TRequest, TTarget[K]>;
    } & {
      [K in Exclude<StringKey<TTarget>, RequiredKey<TTarget>>]?: BindingSource<
        TRow,
        TRequest,
        TTarget[K]
      >;
    };
type BindingSlot<TName extends string, TTarget, TRow, TRequest> = [
  RequiredKey<TTarget>,
] extends [never]
  ? { [K in TName]?: BindingFields<TTarget, TRow, TRequest> }
  : { [K in TName]: BindingFields<TTarget, TRow, TRequest> };
type TargetBind<
  TTarget extends CreateApiEndpointAny,
  TRow,
  TRequest,
  TAsk extends string = never,
> = BindingSlot<
  "data",
  [TAsk] extends [never]
    ? TTarget["types"]["RequestInput"]
    : Omit<TTarget["types"]["RequestInput"], TAsk>,
  TRow,
  TRequest
> &
  BindingSlot<
    "urlPathParams",
    TTarget["types"]["UrlVariablesOutput"],
    TRow,
    TRequest
  >;

/**
 * Values are read from the selected row or the active request. No endpoint is
 * executed here. Row actions (`view.actions`) may pass `options`: `ask` lists
 * target request fields the user fills in when running the action (they need
 * no binding), `placement` puts the action on the row as a button, `when`
 * limits it to rows whose field holds one of the listed values.
 */
export function resourceViewRef<
  const TFields,
  const TRows extends ResourceRowsKey<
    NoInfer<TFields>,
    InferResponseOutput<NoInfer<TFields>>
  >,
  const TTarget extends CreateApiEndpointAny,
  const TBind extends Bind,
  const TAsk extends StringKey<TTarget["types"]["RequestInput"]> = never,
  const TWhen extends MatchingKey<
    RowAt<InferResponseOutput<NoInfer<TFields>>, TRows>,
    string | number | boolean | null | undefined
  > = never,
>(
  fields: TFields,
  rows: TRows,
  endpoint: TTarget,
  bind: TBind &
    TargetBind<
      NoInfer<TTarget>,
      RowAt<InferResponseOutput<NoInfer<TFields>>, TRows>,
      InferRequestOutput<NoInfer<TFields>>,
      NoInfer<TAsk>
    > & {
      data?: Record<
        Exclude<
          keyof NonNullable<TBind["data"]>,
          StringKey<TTarget["types"]["RequestInput"]>
        >,
        never
      >;
      urlPathParams?: Record<
        Exclude<
          keyof NonNullable<TBind["urlPathParams"]>,
          StringKey<TTarget["types"]["UrlVariablesOutput"]>
        >,
        never
      >;
    },
  options?: {
    ask?: readonly TAsk[];
    placement?: ResourceActionPlacement;
    /** Show the action only on rows whose field holds one of these values. */
    when?: {
      field: TWhen;
      in: readonly (Extract<
        RowAt<InferResponseOutput<NoInfer<TFields>>, TRows>[TWhen],
        string | number | boolean
      > | null)[];
    };
  },
): AuthoredRef<TTarget["method"], TRows, TBind> {
  // The field tree supplies the source binding types.
  const ref: AuthoredRef<TTarget["method"], TRows, TBind> = {
    method: endpoint.method,
    path: [...endpoint.path],
    bind,
    ...(options?.ask?.length && { ask: [...options.ask] }),
    ...(options?.placement && { placement: options.placement }),
    ...(options?.when && {
      when: { field: options.when.field, in: [...options.when.in] },
    }),
    [sourceRows]: rows,
  };
  if (fields) {
    return ref;
  }
  return ref;
}

/**
 * Declares a list's bulk edit (`view.bulkEdit`): `endpoint` receives the
 * selected identities in `ids` plus one of `fields`, and answers per record
 * in `results`.
 */
export function resourceBulkEdit<
  const TTarget extends CreateApiEndpointAny,
  const TIds extends MatchingKey<
    TTarget["types"]["RequestInput"],
    readonly string[]
  >,
>(
  endpoint: TTarget,
  options: {
    ids: TIds;
    fields: readonly Exclude<
      StringKey<TTarget["types"]["RequestInput"]>,
      TIds
    >[];
    results: MatchingKey<
      TTarget["types"]["ResponseOutput"],
      readonly BulkEditResult[]
    >;
  },
): ResourceBulkEdit {
  return {
    method:
      endpoint.method === Methods.PATCH
        ? "PATCH"
        : endpoint.method === Methods.PUT
          ? "PUT"
          : "POST",
    path: [...endpoint.path],
    ids: options.ids,
    fields: [...options.fields],
    results: options.results,
  };
}
