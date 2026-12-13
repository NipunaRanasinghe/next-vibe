import { z } from "zod";

import type { UserPermissionRoleValue } from "../../identity/roles/enum";
import { Platform } from "../../platforms/platforms";
import {
  extractAllFields,
  readFieldVisibility,
} from "../../unified-ui/_shared/field-helpers";
import { hasChild, hasChildren } from "../../unified-ui/_shared/type-guards";
import type { WidgetData } from "../utils/json";
import { dateSchema } from "./common.schema";
import type { CreateApiEndpointAny } from "./endpoint-base";
import { FieldDataType, Methods, WidgetType } from "./enums";
import {
  type LocalResourceView,
  type ResourceActionRef,
  resourceActionRefSchema,
  type ResourceView,
  type ResourceViewControls,
  type ResourceViewRef,
  resourceViewSchema,
} from "./resource-view";

export type ResourceViewField = CreateApiEndpointAny["fields"];
type Fields = Record<string, ResourceViewField>;
type PrimitiveField = Extract<ResourceViewField, { schemaType: "primitive" }>;
type Schema = z.core.$ZodType;
type Binding = ResourceViewRef["bind"];
type BindingMap = NonNullable<Binding["data"]>;
type ResourceViewEndpoint = Pick<
  CreateApiEndpointAny,
  | "method"
  | "path"
  | "requestSchema"
  | "requestUrlPathParamsSchema"
  | "responseSchema"
  | "fields"
>;
type RefEndpoint = Pick<
  ResourceViewEndpoint,
  "method" | "path" | "requestSchema" | "requestUrlPathParamsSchema"
>;

export type FindResourceViewEndpoint = (
  ref: ResourceViewRef,
) => RefEndpoint | null | undefined;
export type ResourceViewMode =
  | "list"
  | "cards"
  | "group"
  | "calendar"
  | "pivot"
  | "graph";
export type ResourceViewPlan = {
  view: ResourceView;
  controls?: ResourceViewControls;
  columns: { key: string; field: PrimitiveField }[];
  population: "page" | "complete";
  modes: ResourceViewMode[];
};
export type ResourceViewIssue = { path: string; message: string };
export type ResourceViewResolution =
  | { ok: true; plan: ResourceViewPlan }
  | { ok: false; issues: ResourceViewIssue[] };

function own<T>(
  record: Record<string, T> | undefined,
  key: string,
): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

function shape(schema: Schema | undefined): Record<string, Schema> | undefined {
  return schema instanceof z.ZodObject ? schema.shape : undefined;
}

function unwrap(schema: Schema | undefined): Schema | undefined {
  let current = schema;
  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault ||
    current instanceof z.ZodPrefault ||
    current instanceof z.ZodReadonly
  ) {
    current = current.unwrap();
  }
  return current;
}

type ScalarKind =
  | "string"
  | "number"
  | "boolean"
  | "date"
  | "null"
  | "undefined";
type ScalarValue = string | number | boolean | null | undefined;
type Scalar = { kind: ScalarKind; value?: ScalarValue };

function literalDomain(value: z.core.util.Primitive): Scalar[] {
  if (value === null || value === undefined) {
    return [{ kind: value === null ? "null" : "undefined", value }];
  }
  switch (typeof value) {
    case "string":
      return [{ kind: "string", value }];
    case "number":
      return [{ kind: "number", value }];
    case "boolean":
      return [{ kind: "boolean", value }];
    default:
      return [];
  }
}

function scalarDomain(schema: Schema | undefined, input: boolean): Scalar[] {
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodDefault ||
    schema instanceof z.ZodPrefault
  ) {
    const values = scalarDomain(schema.unwrap(), input);
    return values.length > 0 && (schema instanceof z.ZodOptional || input)
      ? [...values, { kind: "undefined", value: undefined }]
      : values;
  }
  if (schema instanceof z.ZodNullable) {
    const values = scalarDomain(schema.unwrap(), input);
    return values.length ? [...values, { kind: "null", value: null }] : [];
  }
  if (schema instanceof z.ZodReadonly) {
    return scalarDomain(schema.unwrap(), input);
  }
  if (schema === dateSchema && !input) {
    return [{ kind: "date" }];
  }
  if (schema instanceof z.ZodPipe) {
    return scalarDomain(input ? schema.in : schema.out, input);
  }
  if (schema instanceof z.ZodEnum) {
    return schema.options.flatMap(literalDomain);
  }
  if (schema instanceof z.ZodLiteral) {
    return [...schema.values].flatMap(literalDomain);
  }
  if (schema instanceof z.ZodUnion) {
    const options: readonly Schema[] = schema.options;
    const values = options.map((option) => scalarDomain(option, input));
    return values.some((domain) => domain.length === 0) ? [] : values.flat();
  }
  if (schema?._zod.def.type === "string") {
    return [{ kind: "string" }];
  }
  if (schema instanceof z.ZodNumber) {
    return [{ kind: "number" }];
  }
  if (schema instanceof z.ZodBoolean) {
    return [{ kind: "boolean" }];
  }
  if (schema instanceof z.ZodDate) {
    return [{ kind: "date" }];
  }
  if (schema instanceof z.ZodNull) {
    return [{ kind: "null", value: null }];
  }
  if (schema instanceof z.ZodUndefined) {
    return [{ kind: "undefined", value: undefined }];
  }
  return [];
}

function scalarMatches(
  schema: Schema | undefined,
  kinds: readonly ScalarKind[],
  nullable = false,
  input = false,
): boolean {
  const values = scalarDomain(schema, input);
  return (
    values.some(({ kind }) => kinds.includes(kind)) &&
    values.every(
      ({ kind }) =>
        kinds.includes(kind) ||
        (nullable && (kind === "null" || kind === "undefined")),
    )
  );
}

function isRequired(schema: Schema): boolean {
  // Zod's input optionality includes defaults, prefaults, unions and transforms.
  return schema._zod.optin === undefined;
}

function sameEndpoint(ref: ResourceViewRef, endpoint: RefEndpoint): boolean {
  const endpointMethod: string = endpoint.method;
  return (
    ref.method === endpointMethod &&
    ref.path.length === endpoint.path.length &&
    ref.path.every((segment, index) => segment === endpoint.path[index])
  );
}

function satisfiesBindings(
  request: Schema | undefined,
  bindings: BindingMap | undefined,
  validSource: (source: BindingMap[string], target: Schema) => boolean,
  asked: readonly string[] = [],
): boolean {
  const targetShape = shape(request);
  if (!targetShape && request && !(request instanceof z.ZodNever)) {
    return false;
  }
  return (
    // Fields the user is asked for at run time need no binding.
    asked.every((key) => own(targetShape, key) !== undefined) &&
    Object.entries(targetShape ?? {}).every(
      ([key, schema]) =>
        asked.includes(key) ||
        !isRequired(schema) ||
        own(bindings, key) !== undefined,
    ) &&
    Object.entries(bindings ?? {}).every(([key, value]) => {
      const target = own(targetShape, key);
      return target !== undefined && validSource(value, target);
    })
  );
}

function bindingField(
  source: BindingMap[string],
  row: Record<string, Schema>,
  request: Record<string, Schema> | undefined,
): { schema: Schema | undefined; guard: boolean } {
  if (typeof source === "string") {
    return { schema: own(row, source), guard: false };
  }
  if ("row" in source) {
    return { schema: own(row, source.row), guard: true };
  }
  return {
    schema: schemaAt(request, source.request),
    guard: source.whenPresent === true,
  };
}

function bindingCompatible(
  source: Schema | undefined,
  target: Schema,
  guard: boolean,
): boolean {
  const sourceValues = scalarDomain(source, false).filter(
    ({ kind }) => !guard || (kind !== "null" && kind !== "undefined"),
  );
  const targetValues = scalarDomain(target, true);
  return (
    sourceValues.length > 0 &&
    sourceValues.every((value) =>
      targetValues.some(
        (option) =>
          option.kind === value.kind &&
          (!Object.hasOwn(option, "value") ||
            (Object.hasOwn(value, "value") && option.value === value.value)),
      ),
    )
  );
}

/** Determine whether the widget can be used as a table cell. Role filtering happens separately. */
function isVisibleField(
  field: Parameters<typeof readFieldVisibility>[0],
): boolean {
  const { hidden, hiddenForPlatforms, visibleFor } = readFieldVisibility(field);
  return (
    !hidden &&
    field.type !== WidgetType.FORM_FIELD &&
    !hiddenForPlatforms?.includes(Platform.NEXT_PAGE) &&
    visibleFor?.length !== 0
  );
}

function isPrimitiveField(field: ResourceViewField): field is PrimitiveField {
  return "schemaType" in field && field.schemaType === "primitive";
}

function hasColumnLabel(field: PrimitiveField): boolean {
  return (
    ("label" in field && typeof field.label === "string") ||
    ("text" in field && typeof field.text === "string") ||
    ("content" in field && typeof field.content === "string")
  );
}

export function readResourceViewRowFields(
  array: ResourceViewField | undefined,
): Map<string, ResourceViewField> | undefined {
  if (
    !array ||
    !("schemaType" in array) ||
    !hasChild(array) ||
    !isVisibleField(array)
  ) {
    return undefined;
  }
  const { child } = array;
  return hasChildren(child) && isVisibleField(child)
    ? new Map(extractAllFields(child))
    : undefined;
}

function requestFields(root: ResourceViewField): Fields {
  return Object.fromEntries(extractAllFields(root));
}

/** Request and response paths may name a field one container deep. */
function schemaAt(
  record: Record<string, Schema> | undefined,
  path: string,
): Schema | undefined {
  const [head = "", ...rest] = path.split(".");
  let current = own(record, head);
  for (const segment of rest) {
    current = own(shape(unwrap(current)), segment);
  }
  return current;
}

function fieldAt(fields: Fields, path: string): ResourceViewField | undefined {
  const [head = "", ...rest] = path.split(".");
  let current = own(fields, head);
  for (const segment of rest) {
    current = current ? own(requestFields(current), segment) : undefined;
  }
  return current;
}

function validPresetField(
  field: ResourceViewField | undefined,
  schema: Schema | undefined,
): boolean {
  const unwrapped = unwrap(schema);
  return (
    unwrapped instanceof z.ZodEnum ||
    unwrapped instanceof z.ZodBoolean ||
    unwrapped instanceof z.ZodUUID ||
    (unwrapped instanceof z.ZodString && unwrapped.format === "uuid") ||
    unwrapped instanceof z.ZodISODate ||
    unwrapped instanceof z.ZodISODateTime ||
    (unwrapped instanceof z.ZodArray &&
      validPresetField(field, unwrapped.element)) ||
    Boolean(
      field &&
      "fieldType" in field &&
      (field.fieldType === FieldDataType.DATE ||
        field.fieldType === FieldDataType.DATETIME),
    )
  );
}

function parseWithSchema(
  schema: Schema | undefined,
  value: WidgetData,
): boolean {
  // Runtime endpoint fields are Zod instances. A missing or async field cannot be bound here.
  try {
    return schema instanceof z.ZodType && schema.safeParse(value).success;
  } catch {
    return false;
  }
}

function exactKeys(values: readonly string[]): boolean {
  return values.length === new Set(values).size;
}

function pagingKeys(paging: ResourceView["paging"]): string[] {
  switch (paging.kind) {
    case "page":
      return [paging.page, paging.pageSize];
    case "offset":
      return [paging.offset, paging.limit];
    case "cursor":
      return [paging.cursor];
    case "complete":
    default:
      return [];
  }
}

function validatePaging(
  paging: ResourceView["paging"],
  request: Record<string, Schema> | undefined,
  response: Record<string, Schema> | undefined,
): boolean {
  switch (paging.kind) {
    case "complete":
      return true;
    case "cursor":
      return (
        scalarMatches(schemaAt(request, paging.cursor), ["string"], true) &&
        scalarMatches(schemaAt(response, paging.next), ["string"], true)
      );
    case "page":
      return (
        paging.page !== paging.pageSize &&
        scalarMatches(schemaAt(request, paging.page), ["number"], true) &&
        scalarMatches(schemaAt(request, paging.pageSize), ["number"], true) &&
        scalarMatches(schemaAt(response, paging.total), ["number"]) &&
        (!paging.appliedPage ||
          scalarMatches(schemaAt(response, paging.appliedPage), ["number"])) &&
        (!paging.appliedPageSize ||
          scalarMatches(schemaAt(response, paging.appliedPageSize), ["number"]))
      );
    case "offset":
      return (
        paging.offset !== paging.limit &&
        scalarMatches(schemaAt(request, paging.offset), ["number"], true) &&
        scalarMatches(schemaAt(request, paging.limit), ["number"], true) &&
        scalarMatches(schemaAt(response, paging.total), ["number"]) &&
        (!paging.appliedOffset ||
          scalarMatches(schemaAt(response, paging.appliedOffset), [
            "number",
          ])) &&
        (!paging.appliedLimit ||
          scalarMatches(schemaAt(response, paging.appliedLimit), ["number"]))
      );
    default:
      return false;
  }
}

function validTotals(schema: Schema | undefined): boolean {
  const array = unwrap(schema);
  if (!(array instanceof z.ZodArray)) {
    return false;
  }
  const entry = shape(array.element);
  return (
    scalarMatches(own(entry, "currency"), ["string"]) &&
    scalarMatches(own(entry, "amount"), ["string"])
  );
}

/** A record of numbers: z.record(…, z.number()) or an object of number fields. */
function validCounts(schema: Schema | undefined): boolean {
  const record = unwrap(schema);
  if (record instanceof z.ZodRecord) {
    return scalarMatches(record.valueType, ["number"]);
  }
  const fields = shape(record);
  return (
    fields !== undefined &&
    Object.values(fields).length > 0 &&
    Object.values(fields).every((field) => scalarMatches(field, ["number"]))
  );
}

function referenceEntries(view: ResourceView): [string, ResourceActionRef][] {
  const entries: [string, ResourceActionRef][] = [];
  if (view.open) {
    entries.push(["open", view.open]);
  }
  if (view.activity) {
    entries.push(["activity", view.activity]);
  }
  if (view.group?.move) {
    entries.push(["group.move", view.group.move]);
  }
  view.related?.forEach((ref, index) =>
    entries.push([`related.${index}`, ref]),
  );
  view.actions?.forEach((ref, index) =>
    entries.push([`actions.${index}`, ref]),
  );
  return entries;
}

/** Runtime and generation use the same local field plan. The supplied registry must resolve exact methods and paths. */
export function resolveResourceView(
  source: ResourceViewEndpoint,
  declaration: LocalResourceView | WidgetData,
  findEndpoint?: FindResourceViewEndpoint,
  roles?: readonly (typeof UserPermissionRoleValue)[],
): ResourceViewResolution {
  if (
    !declaration ||
    typeof declaration !== "object" ||
    Array.isArray(declaration) ||
    declaration instanceof Date
  ) {
    return {
      ok: false,
      issues: [
        { path: "view", message: "Expected a resource view declaration" },
      ],
    };
  }
  const { controls, ...metadata } = declaration;
  if (controls !== undefined && typeof controls !== "function") {
    return {
      ok: false,
      issues: [
        { path: "controls", message: "Expected a local controls component" },
      ],
    };
  }
  const parsed = resourceViewSchema.safeParse(metadata);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(({ path, message }) => ({
        path: path.join("."),
        message,
      })),
    };
  }
  const view = parsed.data;
  const response = shape(source.responseSchema);
  const request = shape(source.requestSchema);
  const inputs = requestFields(source.fields);
  const array = unwrap(schemaAt(response, view.rows));
  const row = array instanceof z.ZodArray ? shape(array.element) : undefined;
  const widgets = readResourceViewRowFields(fieldAt(inputs, view.rows));
  if (!row || !widgets || source.method !== Methods.GET) {
    return {
      ok: false,
      issues: [
        {
          path: "rows",
          message: "Expected a GET response array with a row field tree",
        },
      ],
    };
  }

  const issues: ResourceViewIssue[] = [];
  const check = (condition: boolean, path: string, message: string): void => {
    if (!condition) {
      issues.push({ path, message });
    }
  };
  check(
    scalarMatches(own(row, view.identity), ["string", "number"]),
    "identity",
    "Expected a required row identity",
  );
  check(
    scalarMatches(own(row, view.title), ["string", "number"], true),
    "title",
    "Expected a string or number title",
  );
  check(
    validatePaging(view.paging, request, response),
    "paging",
    "Paging fields must match the request and response schemas",
  );

  const columns = [...widgets].flatMap(([key, field]) =>
    isPrimitiveField(field) &&
    isVisibleField(field) &&
    hasColumnLabel(field) &&
    scalarMatches(own(row, key), ["string", "number", "boolean", "date"], true)
      ? [{ key, field }]
      : [],
  );
  const columnMap = new Map(columns.map((column) => [column.key, column]));
  const columnKeys = view.columns ?? columns.map(({ key }) => key);
  check(
    columnKeys.length > 0 &&
      exactKeys(columnKeys) &&
      columnKeys.every((key) => columnMap.has(key)),
    "columns",
    "Expected unique, labeled, visible scalar row fields",
  );

  const controlKeys = [...(view.filters ?? []), ...(view.sort ?? [])];
  const pageKeys = pagingKeys(view.paging);
  const scopeKeys = ["companyId", view.company?.request, ...pageKeys];
  check(
    exactKeys(controlKeys) &&
      controlKeys.every(
        (key) =>
          schemaAt(request, key) &&
          fieldAt(inputs, key) &&
          !pageKeys.includes(key),
      ),
    "filters",
    "Filter and sort controls must be distinct request fields outside paging",
  );

  if (view.company) {
    check(
      scalarMatches(
        schemaAt(request, view.company.request),
        ["string"],
        true,
      ) &&
        (!view.company.response ||
          scalarMatches(
            schemaAt(response, view.company.response),
            ["string"],
            true,
          )),
      "company",
      "Expected string company scope fields",
    );
  }
  view.actions?.forEach(({ when }, index) => {
    if (when) {
      check(
        scalarMatches(
          own(row, when.field),
          ["string", "number", "boolean"],
          true,
        ),
        `actions.${index}.when`,
        "Expected a scalar row field",
      );
    }
  });
  if (view.group) {
    check(
      scalarMatches(
        own(row, view.group.field),
        ["string", "number", "boolean"],
        true,
      ),
      "group",
      "Expected a scalar group field",
    );
    if (view.group.counts) {
      check(
        validCounts(schemaAt(response, view.group.counts)),
        "group.counts",
        "Expected a response record of numbers",
      );
    }
    if (view.group.tabs) {
      check(
        Boolean(view.group.filter && view.group.counts),
        "group.tabs",
        "Tabs need the group's filter and counts",
      );
    }
    if (view.group.filter) {
      check(
        schemaAt(request, view.group.filter) !== undefined &&
          (view.filters ?? []).includes(view.group.filter),
        "group.filter",
        "Expected one of the view's request filters",
      );
    }
  }
  if (view.calendar) {
    check(
      scalarMatches(own(row, view.calendar.field), ["string", "date"], true),
      "calendar",
      "Expected a date-compatible row field",
    );
  }
  if (view.totals) {
    check(
      validTotals(schemaAt(response, view.totals)),
      "totals",
      "Expected an array of currency and decimal amount strings",
    );
  }
  if (view.sums) {
    check(
      exactKeys(view.sums.map(({ field }) => field)) &&
        view.sums.every(
          (sum) =>
            columnMap.has(sum.field) &&
            scalarMatches(own(row, sum.field), ["number", "string"], true) &&
            (!sum.currency ||
              scalarMatches(own(row, sum.currency), ["string"], true)) &&
            (!sum.total || validTotals(schemaAt(response, sum.total))),
        ),
      "sums",
      "Sums need distinct visible number or decimal columns, a string currency field and currency totals",
    );
  }
  if (view.money) {
    check(
      view.money.every(
        (money) =>
          columnMap.has(money.field) &&
          !view.sums?.some(({ field }) => field === money.field) &&
          scalarMatches(own(row, money.field), ["number", "string"], true) &&
          scalarMatches(own(row, money.currency), ["string"], true),
      ),
      "money",
      "Money columns need a visible number or decimal column outside sums and a string currency field",
    );
  }
  if (view.custom) {
    check(
      unwrap(schemaAt(response, view.custom.fields)) instanceof z.ZodArray &&
        unwrap(own(row, view.custom.values)) instanceof z.ZodRecord &&
        (!view.custom.filter ||
          (unwrap(schemaAt(request, view.custom.filter)) instanceof
            z.ZodArray &&
            !controlKeys.includes(view.custom.filter))),
      "custom",
      "Custom fields need a response definitions array, a row values record and an optional request filter array outside the filter controls",
    );
  }
  if (view.bulkEdit && findEndpoint) {
    const { ids, fields, results, ...ref } = view.bulkEdit;
    const target = findEndpoint({ ...ref, bind: {} });
    const targetRequest = target ? shape(target.requestSchema) : undefined;
    check(
      Boolean(
        target &&
        sameEndpoint({ ...ref, bind: {} }, target) &&
        unwrap(schemaAt(targetRequest, ids)) instanceof z.ZodArray &&
        exactKeys([ids, ...fields]) &&
        fields.every((key) => schemaAt(targetRequest, key)),
      ) && results.length > 0,
      "bulkEdit",
      `Bulk edit needs a registered ${ref.method} ${ref.path.join("/")} with an ids array and the listed request fields`,
    );
  }
  if (view.measures) {
    const measureKeys = view.measures.map((measure) =>
      measure.kind === "count" ? "count" : `sum:${measure.field}`,
    );
    check(
      view.paging.kind === "complete" &&
        Boolean(view.group) &&
        exactKeys(measureKeys) &&
        view.measures.every(
          (measure) =>
            measure.kind === "count" ||
            scalarMatches(own(row, measure.field), ["number"]),
        ),
      "measures",
      "Measures require a complete grouped dataset and numeric count fields",
    );
  }

  check(
    exactKeys(view.savable ?? []) &&
      (view.savable ?? []).every(
        (key) =>
          controlKeys.includes(key) &&
          !scopeKeys.includes(key) &&
          validPresetField(fieldAt(inputs, key), schemaAt(request, key)),
      ),
    "savable",
    "Expected declared enum, boolean, date or non-sensitive ID controls",
  );
  const presetIds = view.presets?.map(({ id }) => id) ?? [];
  check(exactKeys(presetIds), "presets", "Preset identifiers must be unique");
  check(
    (view.presets ?? []).filter((preset) => preset.default).length <= 1,
    "presets",
    "At most one preset is the default",
  );
  view.presets?.forEach((preset, index) => {
    check(
      Object.entries(preset.request).every(
        ([key, value]) =>
          controlKeys.includes(key) &&
          !scopeKeys.includes(key) &&
          parseWithSchema(schemaAt(request, key), value),
      ),
      `presets.${index}.request`,
      "Preset values must match the declared filter or sort schema",
    );
  });

  for (const [path, ref] of referenceEntries(view)) {
    const sourceExists = (from: BindingMap[string]): boolean =>
      Boolean(bindingField(from, row, request).schema);
    const bindingsExist = [
      ...Object.values(ref.bind.data ?? {}),
      ...Object.values(ref.bind.urlPathParams ?? {}),
    ].every(sourceExists);
    check(bindingsExist, path, "Bindings must name a row or request field");
    if (findEndpoint) {
      const target = findEndpoint(ref);
      if (!target || !sameEndpoint(ref, target)) {
        issues.push({
          path,
          message: `Missing registered ${ref.method} ${ref.path.join("/")}`,
        });
        continue;
      }
      const compatible = (from: BindingMap[string], to: Schema): boolean => {
        const { schema, guard } = bindingField(from, row, request);
        return bindingCompatible(schema, to, guard);
      };
      check(
        satisfiesBindings(
          target.requestSchema,
          ref.bind.data,
          compatible,
          ref.ask,
        ) &&
          satisfiesBindings(
            target.requestUrlPathParamsSchema,
            ref.bind.urlPathParams,
            compatible,
          ),
        path,
        `Incompatible or missing bindings for ${ref.method} ${ref.path.join("/")}`,
      );
    }
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const modes: ResourceViewMode[] = ["list", "cards"];
  if (view.group) {
    modes.push("group");
  }
  if (view.calendar) {
    modes.push("calendar");
  }
  if (view.measures) {
    modes.push("pivot", "graph");
  }

  return {
    ok: true,
    plan: {
      view,
      ...(typeof controls === "function" && { controls }),
      columns: columnKeys.flatMap((key) => {
        const column = columnMap.get(key);
        if (!column) {
          return [];
        }
        const { visibleFor } = readFieldVisibility(column.field);
        return !visibleFor || visibleFor.some((role) => roles?.includes(role))
          ? [column]
          : [];
      }),
      population: view.paging.kind === "complete" ? "complete" : "page",
      modes,
    },
  };
}

export function hasCompleteResourceViewPopulation(
  plan: ResourceViewPlan,
  rows: WidgetData,
): rows is WidgetData[] {
  const { paging, identity } = plan.view;
  if (
    paging.kind !== "complete" ||
    !Array.isArray(rows) ||
    rows.length > paging.max
  ) {
    return false;
  }
  const ids = rows.map((row) => rowValue(row, identity));
  return (
    ids.every(
      (id) =>
        typeof id === "string" ||
        (typeof id === "number" && Number.isFinite(id)),
    ) && new Set(ids.map(String)).size === ids.length
  );
}

function rowValue(row: WidgetData, key: string): WidgetData {
  return row &&
    typeof row === "object" &&
    !Array.isArray(row) &&
    !(row instanceof Date)
    ? own(row, key)
    : undefined;
}

type RefArguments = {
  data: Record<string, WidgetData>;
  urlPathParams: Record<string, WidgetData>;
};
export type ResourceViewBindingResult =
  | { ok: true; args: RefArguments }
  | { ok: false; issue: ResourceViewIssue };

/** Check the selected values against the destination contract before normal endpoint navigation. */
export function bindResourceViewRef(
  ref: ResourceViewRef | ResourceActionRef,
  endpoint: RefEndpoint,
  row: WidgetData,
  request: WidgetData,
): ResourceViewBindingResult {
  const parsed = resourceActionRefSchema.safeParse(ref);
  const issue = {
    path: "bind",
    message: "The active record cannot be bound to this endpoint",
  };
  if (!parsed.success || !sameEndpoint(parsed.data, endpoint)) {
    return { ok: false, issue };
  }
  const value = (source: BindingMap[string]): WidgetData => {
    if (typeof source === "string") {
      return rowValue(row, source);
    }
    const selected =
      "row" in source
        ? rowValue(row, source.row)
        : rowValue(request, source.request);
    return ("row" in source || source.whenPresent) && selected === null
      ? undefined
      : selected;
  };
  const makeArgs = (
    bindings: BindingMap | undefined,
  ): Record<string, WidgetData> =>
    Object.fromEntries(
      Object.entries(bindings ?? {}).map(([key, from]) => [key, value(from)]),
    );
  const { bind, ask } = parsed.data;
  const valid = (from: BindingMap[string], schema: Schema): boolean => {
    const selected = value(from);
    return selected !== undefined && parseWithSchema(schema, selected);
  };
  if (
    !satisfiesBindings(endpoint.requestSchema, bind.data, valid, ask) ||
    !satisfiesBindings(
      endpoint.requestUrlPathParamsSchema,
      bind.urlPathParams,
      valid,
    )
  ) {
    return { ok: false, issue };
  }
  const data = makeArgs(bind.data);
  const urlPathParams = makeArgs(bind.urlPathParams);
  // With asked fields the request is complete only after the dialog; each
  // bound field still has to fit its own schema.
  const requestShape = shape(endpoint.requestSchema);
  const requestReady = ask
    ? Object.entries(data).every(([key, item]) =>
        parseWithSchema(own(requestShape, key), item),
      )
    : !requestShape || parseWithSchema(endpoint.requestSchema, data);
  if (
    !requestReady ||
    (shape(endpoint.requestUrlPathParamsSchema) &&
      !parseWithSchema(endpoint.requestUrlPathParamsSchema, urlPathParams))
  ) {
    return { ok: false, issue };
  }
  return { ok: true, args: { data, urlPathParams } };
}
