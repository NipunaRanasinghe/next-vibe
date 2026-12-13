import { z } from "zod";

import type { WidgetData } from "../utils/json";
import type { InferResponseOutput } from "./create";
import type { CreateApiEndpointAny } from "./endpoint-base";
import { type ResourceViewRef, resourceViewRefSchema } from "./resource-view";

const segment = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/u)
  .refine(
    (value) => !["__proto__", "constructor", "prototype"].includes(value),
  );
/** A response field, top level or one container deep: "status", "entry.status". */
const statusPath = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)?$/u)
  .refine((value) =>
    value.split(".").every((part) => segment.safeParse(part).success),
  );

type BindValue = NonNullable<ResourceViewRef["bind"]["data"]>[string];

function readsStatus(bind: ResourceViewRef["bind"], field: string): boolean {
  const leaf = field.split(".").at(-1);
  const reads = (value: BindValue): boolean =>
    typeof value === "string"
      ? value === leaf
      : "row" in value && value.row === leaf;
  return [
    ...Object.values(bind.data ?? {}),
    ...Object.values(bind.urlPathParams ?? {}),
  ].some(reads);
}

/**
 * Odoo statusbar of a record page. Stages are the status field's enum
 * options in declared order; `stages` limits the main path, other values
 * show only while the record is in them. `update` makes the stages
 * clickable: its bindings read the record (the object that holds the status
 * field) with the chosen stage in place of the current one.
 */
export const recordStatusSchema = z
  .strictObject({
    field: statusPath,
    stages: z.array(z.string().min(1).max(240)).min(1).max(32).optional(),
    update: resourceViewRefSchema.optional(),
  })
  .refine(({ update }) => !update || update.method !== "GET", {
    path: ["update", "method"],
    message: "A status update must be a mutation",
  })
  .refine(({ field, update }) => !update || readsStatus(update.bind, field), {
    path: ["update", "bind"],
    message: "The update must bind the chosen stage from the status field",
  });

export type RecordStatus = z.infer<typeof recordStatusSchema>;

type StringKey<T> = [T] extends [never] ? never : Extract<keyof T, string>;
type Children<TField> = TField extends { children: infer TChildren }
  ? TChildren
  : never;
type OptionValue<TField> = TField extends {
  enumOptions: readonly { value: infer TValue }[];
}
  ? TValue
  : TField extends { options: readonly { value: infer TValue }[] }
    ? TValue
    : never;
type SharedKey<TChildren, TResponse> = Extract<
  StringKey<TChildren>,
  StringKey<TResponse>
>;
type DirectStatusKey<TChildren, TResponse> = {
  [K in SharedKey<TChildren, TResponse>]-?: [
    OptionValue<TChildren[K]>,
  ] extends [never]
    ? never
    : [NonNullable<TResponse[K]>] extends [string]
      ? K
      : never;
}[SharedKey<TChildren, TResponse>];
type NestedObject<T> =
  NonNullable<T> extends readonly WidgetData[] | Date
    ? never
    : NonNullable<T> extends Record<string, WidgetData>
      ? NonNullable<T>
      : never;

/** Enum response fields with options, top level or one container deep. */
export type RecordStatusPath<
  TFields,
  TResponse = InferResponseOutput<TFields>,
> =
  | DirectStatusKey<Children<TFields>, TResponse>
  | {
      [K in SharedKey<Children<TFields>, TResponse>]-?: `${K}.${DirectStatusKey<
        Children<Children<TFields>[K]>,
        NestedObject<TResponse[K]>
      >}`;
    }[SharedKey<Children<TFields>, TResponse>];

/** A stage is a value of the response field (its enum when the schema has one). */
type StatusValue<
  TPath extends string,
  TResponse,
> = TPath extends `${infer THead}.${infer TTail}`
  ? THead extends StringKey<TResponse>
    ? TTail extends StringKey<NestedObject<TResponse[THead]>>
      ? NonNullable<NestedObject<TResponse[THead]>[TTail]>
      : never
    : never
  : TPath extends StringKey<TResponse>
    ? NonNullable<TResponse[TPath]>
    : never;

/** The object that holds the status field: the response, or its container. */
export type RecordStatusRow<
  TFields,
  TPath extends string,
  TResponse = InferResponseOutput<TFields>,
> = TPath extends `${infer THead}.${string}`
  ? THead extends StringKey<TResponse>
    ? NestedObject<TResponse[THead]>
    : never
  : TResponse;

/** Checked where the definition is written; consumers see {@link RecordStatus}. */
export type RecordStatusConfig<TFields> = {
  [P in RecordStatusPath<TFields>]: {
    field: P;
    stages?: StatusValue<P, InferResponseOutput<TFields>>[];
    update?: ResourceViewRef;
  };
}[RecordStatusPath<TFields>];

type RequiredKey<T> = {
  [K in StringKey<T>]-?: undefined extends T[K] ? never : K;
}[StringKey<T>];
type ScalarKey<TRow> = {
  [K in StringKey<TRow>]-?: TRow[K] extends
    | string
    | number
    | boolean
    | null
    | undefined
    ? K
    : never;
}[StringKey<TRow>];
type CompatibleKey<TRow, TValue> = {
  [K in ScalarKey<TRow>]-?: [NonNullable<TRow[K]>] extends [never]
    ? never
    : [Exclude<TRow[K], undefined>] extends [TValue]
      ? undefined extends TRow[K]
        ? undefined extends TValue
          ? K
          : never
        : K
      : never;
}[ScalarKey<TRow>];
type BindSource<TRow, TValue> =
  | CompatibleKey<TRow, TValue>
  | {
      row: CompatibleKey<{ [K in keyof TRow]-?: NonNullable<TRow[K]> }, TValue>;
    };
type BindFields<TTarget, TRow> = {
  [K in RequiredKey<TTarget>]: BindSource<TRow, TTarget[K]>;
} & {
  [K in Exclude<StringKey<TTarget>, RequiredKey<TTarget>>]?: BindSource<
    TRow,
    TTarget[K]
  >;
};
type BindSlot<TName extends string, TTarget, TRow> = [
  StringKey<TTarget>,
] extends [never]
  ? { [K in TName]?: Record<string, never> }
  : [RequiredKey<TTarget>] extends [never]
    ? { [K in TName]?: BindFields<TTarget, TRow> }
    : { [K in TName]: BindFields<TTarget, TRow> };
type StatusBind = {
  data?: Record<string, string | { row: string }>;
  urlPathParams?: Record<string, string | { row: string }>;
};

/**
 * The update that a stage click runs. Bindings read the object holding the
 * status field (with the chosen stage in place), never the page request,
 * and must cover every required input of the target.
 */
export function recordStatusRef<
  const TFields,
  const TPath extends RecordStatusPath<NoInfer<TFields>>,
  const TTarget extends CreateApiEndpointAny,
  const TBind extends StatusBind,
>(
  fields: TFields,
  field: TPath,
  endpoint: TTarget,
  bind: TBind &
    BindSlot<
      "data",
      TTarget["types"]["RequestInput"],
      RecordStatusRow<NoInfer<TFields>, TPath>
    > &
    BindSlot<
      "urlPathParams",
      TTarget["types"]["UrlVariablesOutput"],
      RecordStatusRow<NoInfer<TFields>, TPath>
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
): ResourceViewRef {
  // The field tree and the path supply the binding types.
  const result: ResourceViewRef = {
    method: endpoint.method,
    path: [...endpoint.path],
    bind,
  };
  if (fields && field) {
    return result;
  }
  return result;
}
