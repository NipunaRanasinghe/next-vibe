/**
 * Field Utilities
 *
 * Utility functions for creating and working with unified fields.
 * These utilities were moved from individual definition files for better organization.
 */

import { z } from "zod";

import type {
  InferFormSchema,
  InferSchemaFromField,
} from "../../core/definition/endpoint";
import type { CreateApiEndpointAny } from "../../core/definition/endpoint-base";
import {
  FieldUsage,
  type SpacingSize,
  WidgetType,
} from "../../core/definition/enums";
import type { ServerDefaultContext } from "../../core/route/server-default";
import type { WidgetData } from "../../core/utils/json";
import type { UserPermissionRoleValue } from "../../identity/roles/enum";
import type { EndpointLogger } from "../../logger/types";
import type { Platform } from "../../platforms/platforms";
import type { CustomWidgetObjectConfig } from "../widgets/containers/custom/types";
import type { IconKey } from "../widgets/form-fields/icon-field/icons";
import type { NavigateButtonWidgetConfig } from "../widgets/interactive/navigate-button/types";
import type { SearchBarWidgetConfig } from "../widgets/interactive/search-bar/types";
import type { SubmitButtonWidgetConfig } from "../widgets/interactive/submit-button/types";
import type {
  ArrayWidgetConfig,
  DisplayOnlyWidgetConfig,
  FormFieldWidgetConfig,
  ObjectUnionWidgetConfig,
  ObjectWidgetConfig,
  RequestResponseWidgetConfig,
  UnifiedField,
} from "./configs";
import type {
  AnyChildrenConstrain,
  ArrayChildConstraint,
  ConstrainedChildUsage,
  FieldUsageConfig,
  ObjectChildrenConstraint,
  SchemaTypes,
  UnionObjectWidgetConfigConstrain,
} from "./types";

// ============================================================================
// TYPE GUARDS
// ============================================================================

interface SchemaGeneratableField {
  schemaType?: SchemaTypes;
  type?: WidgetType;
  usage?: FieldUsageConfig;
  schema?: z.ZodTypeAny;
  children?: Record<string, SchemaGeneratableField>;
  child?: SchemaGeneratableField | z.ZodTypeAny;
  discriminator?: string;
  variants?: readonly SchemaGeneratableField[];
  optional?: boolean;
  visibleFor?: readonly (typeof UserPermissionRoleValue)[];
  hiddenForPlatforms?: readonly Platform[];
  serverDefault?: (
    ctx: ServerDefaultContext,
  ) => WidgetData | undefined | Promise<WidgetData | undefined>;
}

type GeneratableFieldInput =
  | SchemaGeneratableField
  | CreateApiEndpointAny["fields"]
  | AnyChildrenConstrain<string, FieldUsageConfig>;

const schemaGeneratableFieldSchema = z.custom<SchemaGeneratableField>(
  (value) => typeof value === "object" && value !== null,
);

/**
 * Type guard to check if a value is a Zod schema
 */
function isZodSchema(
  value: SchemaGeneratableField | z.ZodTypeAny | undefined,
): value is z.ZodTypeAny {
  return typeof value === "object" && value !== null && "_def" in value;
}

// ============================================================================
// SCHEMA DEFAULT VALUE EXTRACTION
// ============================================================================

interface ZodDefRecord {
  typeName?: string;
  type?: string;
  defaultValue?: WidgetData | (() => WidgetData);
  innerType?: z.ZodTypeAny;
  shape?: (() => Record<string, z.ZodTypeAny>) | Record<string, z.ZodTypeAny>;
  schema?: z.ZodTypeAny;
  in?: z.ZodTypeAny;
  getter?: () => z.ZodTypeAny;
}

interface ZodDefShape {
  _def: ZodDefRecord;
}

/**
 * Type guard to check if a value is a Zod schema (has _def property)
 */
function hasZodDef(
  value: z.ZodTypeAny | undefined,
): value is z.ZodTypeAny & ZodDefShape {
  return typeof value === "object" && value !== null && "_def" in value;
}

function isPlainRecord(
  value: WidgetData | undefined,
): value is Record<string, WidgetData> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

/**
 * Recursively extracts default values from a Zod schema.
 * This traverses the entire schema tree and builds an object with all default values.
 *
 * Key behavior for nested objects:
 * - If a nested object has ANY child with defaults, the object itself is included
 * - This ensures required nested objects get populated with their children's defaults
 *
 * Handles:
 * - ZodDefault: Extracts the default value
 * - ZodOptional: Recursively checks inner schema for defaults
 * - ZodObject: Recursively extracts defaults from all properties
 * - ZodEffects (refinements/transforms): Unwraps to inner schema
 * - ZodNullable: Recursively checks inner schema
 *
 * @param schema - The Zod schema to extract defaults from
 * @param logger - Optional logger for error reporting
 * @param path - Current path in schema (for debugging)
 * @param forFormInit - When true, returns empty values for primitives (empty string, 0, false, [])
 *                      to properly initialize form fields and avoid "expected X, received undefined" errors
 * @returns An object containing all extracted default values, or undefined if no defaults
 */
export function extractSchemaDefaults<T>(
  schema: z.ZodTypeAny,
  logger: EndpointLogger,
  path?: string,
  forFormInit?: boolean,
): T | Partial<T> | undefined;
export function extractSchemaDefaults(
  schema: z.ZodTypeAny,
  logger: EndpointLogger,
  path = "",
  forFormInit = false,
): WidgetData | undefined {
  return extractSchemaDefaultsInternal(schema, logger, path, forFormInit);
}

function extractSchemaDefaultsInternal(
  schema: z.ZodTypeAny,
  logger: EndpointLogger,
  path = "",
  forFormInit = false,
): WidgetData | undefined {
  try {
    if (!hasZodDef(schema)) {
      return undefined;
    }
    const def = schema._def;
    const typeName = def.typeName;
    // In Zod v4, typeName is undefined but def.type exists
    const defType: string | undefined = def.type;

    // Handle ZodDefault - has a defaultValue (can be value or function depending on Zod version)
    if (schema instanceof z.ZodDefault) {
      const defaultValueOrFn = def.defaultValue;
      // In Zod v4, defaultValue is the actual value; in older versions it may be a function
      const defaultValue =
        typeof defaultValueOrFn === "function"
          ? defaultValueOrFn()
          : defaultValueOrFn;

      // If the inner type is an object, merge with extracted defaults from children
      const innerType = def.innerType;
      if (innerType && hasZodDef(innerType)) {
        const innerDefaults = extractSchemaDefaultsInternal(
          innerType,
          logger,
          `${path}.inner`,
          forFormInit,
        );
        if (isPlainRecord(defaultValue) && isPlainRecord(innerDefaults)) {
          return { ...innerDefaults, ...defaultValue };
        }
      }
      return defaultValue;
    }

    if (schema instanceof z.ZodPrefault) {
      const inner = schema.unwrap();
      return inner instanceof z.ZodType
        ? extractSchemaDefaultsInternal(inner, logger, path, forFormInit)
        : undefined;
    }

    // Handle ZodObject - recursively extract from all shape properties
    if (schema instanceof z.ZodObject) {
      const shapeFnOrObj = def.shape;
      if (!shapeFnOrObj) {
        return {};
      }
      const shapeObj =
        typeof shapeFnOrObj === "function" ? shapeFnOrObj() : shapeFnOrObj;
      if (typeof shapeObj !== "object" || shapeObj === null) {
        return {};
      }

      const result: Record<string, WidgetData> = {};
      for (const [key, fieldSchema] of Object.entries(shapeObj)) {
        if (hasZodDef(fieldSchema)) {
          const fieldDefaults = extractSchemaDefaultsInternal(
            fieldSchema,
            logger,
            `${path}.${key}`,
            forFormInit,
          );
          if (fieldDefaults !== undefined) {
            result[key] = fieldDefaults;
          }
        }
      }
      // Always return the result object for ZodObject (even if empty)
      return result;
    }

    // Handle ZodOptional - check inner schema for defaults
    if (schema instanceof z.ZodOptional) {
      // When initializing form fields, optional fields should stay undefined —
      // they are not required, so we should not populate them with empty values
      // (e.g. z.string().uuid().optional() should give undefined, not "" which fails uuid validation)
      if (forFormInit) {
        return undefined;
      }
      const innerType = def.innerType;
      if (innerType && hasZodDef(innerType)) {
        return extractSchemaDefaultsInternal(
          innerType,
          logger,
          `${path}.optional`,
          forFormInit,
        );
      }
    }

    // Handle ZodNullable - check inner schema for defaults
    if (schema instanceof z.ZodNullable) {
      const innerType = def.innerType;
      if (innerType && hasZodDef(innerType)) {
        return extractSchemaDefaultsInternal(
          innerType,
          logger,
          `${path}.nullable`,
          forFormInit,
        );
      }
    }

    // Handle ZodEffects (refinements, transforms)
    // In Zod v4, check typeName or use "effect" in traits
    const isZodEffects = typeName === "ZodEffects" || defType === "effect";
    if (isZodEffects) {
      const innerSchema = def.schema;
      if (innerSchema && hasZodDef(innerSchema)) {
        return extractSchemaDefaultsInternal(
          innerSchema,
          logger,
          `${path}.effects`,
          forFormInit,
        );
      }
    }

    // Handle ZodPipeline (Zod v4 uses this for transforms)
    // In Zod v4, check def.type === "pipe"
    const isZodPipeline = typeName === "ZodPipeline" || defType === "pipe";
    if (isZodPipeline) {
      const inSchema = def.in;
      if (inSchema && hasZodDef(inSchema)) {
        return extractSchemaDefaultsInternal(
          inSchema,
          logger,
          `${path}.pipeline`,
          forFormInit,
        );
      }
    }

    // Handle ZodLazy - evaluate and extract
    if (schema instanceof z.ZodLazy) {
      const getter = def.getter;
      if (typeof getter === "function") {
        const lazySchema = getter();
        if (hasZodDef(lazySchema)) {
          return extractSchemaDefaultsInternal(
            lazySchema,
            logger,
            `${path}.lazy`,
            forFormInit,
          );
        }
      }
    }

    // For form initialization, return appropriate empty defaults for primitives
    // This ensures form fields start with valid values instead of undefined,
    // which prevents "expected string, received undefined" validation errors
    if (forFormInit) {
      // Use both instanceof and def.type for Zod v4 compatibility
      if (
        schema instanceof z.ZodArray ||
        typeName === "ZodArray" ||
        defType === "array"
      ) {
        return [];
      }
      if (
        schema instanceof z.ZodString ||
        typeName === "ZodString" ||
        defType === "string"
      ) {
        return "";
      }
      if (
        schema instanceof z.ZodNumber ||
        typeName === "ZodNumber" ||
        defType === "number"
      ) {
        return 0;
      }
      if (
        schema instanceof z.ZodBoolean ||
        typeName === "ZodBoolean" ||
        defType === "boolean"
      ) {
        return false;
      }
    }

    // For other types without defaults, return undefined
    return undefined;
  } catch (error) {
    if (logger) {
      logger.error("Error extracting schema defaults", {
        path,
        error: String(error),
      });
    }
    return undefined;
  }
}

// ============================================================================
// FIELD TYPE INFERENCE UTILITIES
// ============================================================================

/**
 * Check if a field usage has response capability
 */
export type HasResponseUsage<U> = U extends { response: true } ? true : false;

/**
 * Check if a field usage has request data capability
 */
export type HasRequestDataUsage<U> = U extends { request: "data" }
  ? true
  : U extends { request: "data&urlPathParams" }
    ? true
    : false;

/**
 * Check if a field usage has request URL params capability
 */
export type HasRequestUrlParamsUsage<U> = U extends { request: "urlPathParams" }
  ? true
  : U extends { request: "data&urlPathParams" }
    ? true
    : false;

/**
 * Extract the core properties of a field
 */
export type FieldCore<F> = F extends {
  type: infer T;
  usage: infer U;
  schema: infer S;
}
  ? { type: T; usage: U; schema: S }
  : F extends {
        type: infer T;
        usage: infer U;
      }
    ? { type: T; usage: U }
    : F extends {
          type: infer T;
          schema: infer S;
        }
      ? { type: T; schema: S }
      : F extends {
            type: infer T;
          }
        ? { type: T }
        : never;
/**
 * Check if a field has optional flag in UI config
 * This type checks at the VALUE level, not just the type level
 * It preserves literal types when the UI config is passed with proper inference
 */
type IsOptionalField<F> =
  // Check if field type is explicitly optional (array-optional, object-optional)
  F extends { type: "array-optional" | "object-optional" }
    ? true
    : // Otherwise check ui.optional flag
      F extends {
          ui: infer UI;
        }
      ? UI extends { optional?: infer O }
        ? [O] extends [true]
          ? true
          : [O] extends [false]
            ? false
            : false
        : false
      : false;

/**
 * Make type optional with nullable support (T | null | undefined)
 */
type MakeOptional<T, IsOptional extends boolean> = IsOptional extends true
  ? T | null | undefined
  : T;

/**
 * Infer union type from ObjectUnionField variants
 */
export type InferUnionType<
  TTranslatedKey extends string,
  TVariants extends readonly ObjectWidgetConfig<
    string,
    FieldUsageConfig,
    "object",
    ObjectChildrenConstraint<string, FieldUsageConfig>
  >[],
  Usage extends FieldUsage,
> = TVariants extends readonly [infer Head, ...infer Tail]
  ? Head extends ObjectWidgetConfig<
      string,
      FieldUsageConfig,
      "object",
      ObjectChildrenConstraint<string, FieldUsageConfig>
    >
    ? Tail extends ObjectWidgetConfig<
        string,
        FieldUsageConfig,
        "object",
        ObjectChildrenConstraint<string, FieldUsageConfig>
      >[]
      ?
          | InferFieldType<Head, Usage>
          | InferUnionType<TTranslatedKey, Tail, Usage>
      : InferFieldType<Head, Usage>
    : never
  : never;

/**
 * Infer field type based on usage
 */
export type InferFieldType<F, Usage extends FieldUsage> =
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Type parameters used for narrowing
  F extends UnifiedField<string, infer TSchema, infer _TUsage, infer _TChildren>
    ? F extends {
        type: "primitive";
        usage: infer U;
      }
      ? Usage extends FieldUsage.ResponseData
        ? HasResponseUsage<U> extends true
          ? z.output<TSchema>
          : never
        : Usage extends FieldUsage.RequestData
          ? HasRequestDataUsage<U> extends true
            ? z.output<TSchema>
            : never
          : Usage extends FieldUsage.RequestUrlParams
            ? HasRequestUrlParamsUsage<U> extends true
              ? z.output<TSchema>
              : never
            : never
      : F extends {
            type: "array" | "array-optional";
            child: infer Child;
            usage: infer U;
          }
        ? Usage extends FieldUsage.ResponseData
          ? HasResponseUsage<U> extends true
            ? MakeOptional<
                Array<InferFieldType<Child, Usage>>,
                IsOptionalField<F>
              >
            : never
          : Usage extends FieldUsage.RequestData
            ? HasRequestDataUsage<U> extends true
              ? MakeOptional<
                  Array<InferFieldType<Child, Usage>>,
                  IsOptionalField<F>
                >
              : never
            : Usage extends FieldUsage.RequestUrlParams
              ? HasRequestUrlParamsUsage<U> extends true
                ? MakeOptional<
                    Array<InferFieldType<Child, Usage>>,
                    IsOptionalField<F>
                  >
                : never
              : never
        : F extends {
              type: "object-union";
              variants: infer TVariants;
              usage: infer U extends FieldUsageConfig;
            }
          ? U extends FieldUsageConfig
            ? TVariants extends UnionObjectWidgetConfigConstrain<
                string,
                ConstrainedChildUsage<U>
              >
              ? Usage extends FieldUsage.ResponseData
                ? HasResponseUsage<U> extends true
                  ? InferUnionType<string, TVariants, Usage>
                  : never
                : Usage extends FieldUsage.RequestData
                  ? HasRequestDataUsage<U> extends true
                    ? InferUnionType<string, TVariants, Usage>
                    : never
                  : Usage extends FieldUsage.RequestUrlParams
                    ? HasRequestUrlParamsUsage<U> extends true
                      ? InferUnionType<string, TVariants, Usage>
                      : never
                    : never
              : never
            : never
          : F extends {
                type: "object" | "object-optional";
                children: infer C;
                usage: infer U;
              }
            ? Usage extends FieldUsage.ResponseData
              ? HasResponseUsage<U> extends true
                ? MakeOptional<InferObjectType<C, Usage>, IsOptionalField<F>>
                : never
              : Usage extends FieldUsage.RequestData
                ? HasRequestDataUsage<U> extends true
                  ? MakeOptional<InferObjectType<C, Usage>, IsOptionalField<F>>
                  : never
                : Usage extends FieldUsage.RequestUrlParams
                  ? HasRequestUrlParamsUsage<U> extends true
                    ? MakeOptional<
                        InferObjectType<C, Usage>,
                        IsOptionalField<F>
                      >
                    : never
                  : never
            : F extends {
                  type: "object" | "object-optional";
                  children: infer C;
                }
              ? MakeOptional<InferObjectType<C, Usage>, IsOptionalField<F>>
              : never
    : never;

/**
 * Infer object type from children fields
 * Uses flexible constraint that accepts both readonly and mutable properties
 * Checks each field's optional flag to make properties optional in the resulting type
 */
export type InferObjectType<C, Usage extends FieldUsage> =
  C extends Record<
    string,
    UnifiedField<string, z.ZodTypeAny, FieldUsageConfig, any> // oxlint-disable-line typescript/no-explicit-any
  >
    ? {
        -readonly [
          K in keyof C as InferFieldType<C[K], Usage> extends never
            ? never
            : IsOptionalField<C[K]> extends true
              ? never
              : K
        ]: InferFieldType<C[K], Usage>;
      } & {
        -readonly [
          K in keyof C as InferFieldType<C[K], Usage> extends never
            ? never
            : IsOptionalField<C[K]> extends true
              ? K
              : never
        ]?: InferFieldType<C[K], Usage>;
      }
    : never;

// ============================================================================
// SCHEMA GENERATION UTILITIES
// ============================================================================

/**
 * Generate schema for a specific usage from unified fields
 * CRITICAL: This function must preserve the actual Zod schema types to enable
 * proper input/output type differentiation using z.ZodType<Output, ZodTypeDef, Input>.
 *
 * We return the actual inferred schema type to preserve input/output differentiation.
 *
 * @param userRoles - Optional caller roles for field-level visibility enforcement.
 *   When provided, fields with `visibleFor` set are excluded from the schema unless
 *   the caller has at least one matching role. This is the schema-level security
 *   guarantee - excluded fields are stripped by Zod's default `.strip()` behaviour
 *   and never reach the handler, regardless of what the client sends.
 * @param platform - Optional calling platform. When provided, fields with
 *   `hiddenForPlatforms` set are excluded from the schema for matching platforms.
 */
export function generateSchemaForUsage<F, Usage extends FieldUsage>(
  field: F,
  targetUsage: Usage,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): InferSchemaFromField<F, Usage>;
export function generateSchemaForUsage<F>(
  rawField: F,
  targetUsage: FieldUsage,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): z.ZodTypeAny {
  // Defensive check: ensure field is defined
  const parsedField = schemaGeneratableFieldSchema.safeParse(rawField);
  if (!parsedField.success) {
    return z.never();
  }
  const field = parsedField.data;

  const hasUsage = (usage: FieldUsageConfig | undefined): boolean => {
    if (!usage) {
      return false;
    }

    switch (targetUsage) {
      case FieldUsage.ResponseData:
        return "response" in usage && usage.response === true;
      case FieldUsage.RequestData:
        return (
          "request" in usage &&
          (usage.request === "data" || usage.request === "data&urlPathParams")
        );
      case FieldUsage.RequestUrlParams:
        return (
          "request" in usage &&
          (usage.request === "urlPathParams" ||
            usage.request === "data&urlPathParams")
        );
      default:
        return false;
    }
  };

  /**
   * Check if a field is visible for the current caller's roles.
   * If `visibleFor` is absent the field is visible to all.
   * If `visibleFor` is present and `userRoles` is provided, the caller must
   * have at least one matching role - otherwise the field is excluded.
   * When `userRoles` is undefined (static schema build at startup) the
   * visibility constraint is ignored so the static schema stays permissive.
   */
  const isVisibleForRoles = (childField: SchemaGeneratableField): boolean => {
    if (childField.visibleFor === undefined) {
      return true; // no constraint - always visible
    }
    if (!userRoles) {
      return true; // no caller context - static build, skip enforcement
    }
    if (childField.visibleFor.length === 0 || !Array.isArray(userRoles)) {
      return false; // explicitly empty (or malformed roles) → no one sees it
    }
    return childField.visibleFor.some((role) => userRoles.includes(role));
  };

  const isHiddenForPlatform = (childField: SchemaGeneratableField): boolean => {
    if (!platform || !childField.hiddenForPlatforms) {
      return false; // no platform context or no constraint - always visible
    }
    return childField.hiddenForPlatforms.includes(platform);
  };

  // Widget-only fields have no schema and are skipped during schema generation
  if (field.schemaType === "widget") {
    return z.never();
  }

  if (field.schemaType === "primitive") {
    if (hasUsage(field.usage) && field.schema) {
      return field.schema;
    }
    return z.never();
  }

  if (field.schemaType === "object") {
    // Check if the object itself has the required usage
    // If it has explicit usage that doesn't match, skip processing children
    const objectHasUsage = field.usage ? hasUsage(field.usage) : true;

    if (field.usage && !objectHasUsage) {
      // For request data, return empty object (endpoints with no parameters)
      // This is critical for OpenAI function calling which requires type: "object"
      if (targetUsage === FieldUsage.RequestData) {
        return z.object({});
      }
      return z.never();
    }

    // Build shape object with proper typing to preserve schema types
    const shape: Record<string, z.ZodTypeAny> = {};

    if (field.children) {
      for (const [key, childField] of Object.entries(field.children)) {
        // CRITICAL: Skip widget fields completely - they should NEVER be in validation schemas
        // Widget fields (formAlert, submitButton, etc.) are UI-only and don't send/receive data
        const isWidgetField = childField.schemaType === "widget";
        if (isWidgetField) {
          continue;
        }

        // Skip fields that are not visible for the current caller's roles
        if (!isVisibleForRoles(childField)) {
          continue;
        }

        // Skip fields hidden for the current platform
        if (isHiddenForPlatform(childField)) {
          continue;
        }

        // CRITICAL: Skip objectFields that only contain widget children - they're UI-only containers
        // Examples: footerLinks container with only widget links inside
        const isObjectFieldWithOnlyWidgets =
          childField.schemaType === "object" &&
          Boolean(childField.children) &&
          Object.values(childField.children ?? {}).every(
            (grandchild) => grandchild.schemaType === "widget",
          );
        if (isObjectFieldWithOnlyWidgets) {
          continue;
        }

        // Check if the child field has the required usage BEFORE generating the schema
        // This is more efficient and avoids issues with z.never() detection
        if (
          childField.usage &&
          typeof childField.usage === "object" &&
          childField.usage !== null
        ) {
          const childHasUsage =
            targetUsage === FieldUsage.ResponseData
              ? "response" in childField.usage &&
                childField.usage.response === true
              : targetUsage === FieldUsage.RequestData
                ? "request" in childField.usage &&
                  (childField.usage.request === "data" ||
                    childField.usage.request === "data&urlPathParams")
                : targetUsage === FieldUsage.RequestUrlParams
                  ? "request" in childField.usage &&
                    (childField.usage.request === "urlPathParams" ||
                      childField.usage.request === "data&urlPathParams")
                  : false;

          // Skip fields that don't have the required usage
          if (!childHasUsage) {
            continue;
          }
        }

        const childSchema: z.ZodTypeAny = generateSchemaForUsage(
          childField,
          targetUsage,
          userRoles,
          platform,
        );
        if (childSchema._def.type !== "never") {
          shape[key] = childSchema;
        }
      }
    }

    // If no children matched the usage, check if the container itself has matching usage
    // A container with request usage but only urlPathParams/response children is valid (e.g. DELETE endpoints)
    if (Object.keys(shape).length === 0) {
      // If the container itself has request data usage, return empty object (valid empty form)
      if (
        targetUsage === FieldUsage.RequestData &&
        field.usage &&
        "request" in field.usage &&
        (field.usage.request === "data" ||
          field.usage.request === "data&urlPathParams")
      ) {
        return z.object({});
      }
      return z.never();
    }

    // Create the object schema and let TypeScript infer the exact type
    const objectSchema = z.object(shape);

    if (
      targetUsage === FieldUsage.RequestData &&
      field.type === WidgetType.PAGINATION
    ) {
      // Let the page and limit field defaults run when callers omit the group.
      return objectSchema.prefault({});
    }

    // Apply optional modifier if specified in widget config
    if (field.optional) {
      return objectSchema.nullable().optional();
    }

    return objectSchema;
  }

  if (field.schemaType === "object-optional") {
    // Check if the object itself has the required usage
    const objectHasUsage = field.usage ? hasUsage(field.usage) : true;

    if (field.usage && !objectHasUsage) {
      return z.never();
    }

    // Build shape object with proper typing to preserve schema types
    const shape: Record<string, z.ZodTypeAny> = {};

    if (field.children) {
      for (const [key, childField] of Object.entries(field.children)) {
        // Skip widget fields - they're UI-only
        const isWidgetField = childField.schemaType === "widget";
        if (isWidgetField) {
          continue;
        }

        // Skip fields that are not visible for the current caller's roles
        if (!isVisibleForRoles(childField)) {
          continue;
        }

        // Skip fields hidden for the current platform
        if (isHiddenForPlatform(childField)) {
          continue;
        }

        const childSchema: z.ZodTypeAny = generateSchemaForUsage(
          childField,
          targetUsage,
          userRoles,
          platform,
        );
        if (childSchema._def.type !== "never") {
          shape[key] = childSchema;
        }
      }
    }

    // If no children matched the usage, return z.never()
    if (Object.keys(shape).length === 0) {
      return z.never();
    }

    // Create the object schema and wrap in nullable().optional() for object-optional
    return z.object(shape).nullable().optional();
  }

  if (field.schemaType === "object-union") {
    // Check if the union itself has the required usage
    const unionHasUsage = field.usage ? hasUsage(field.usage) : true;

    if (field.usage && !unionHasUsage) {
      return z.never();
    }

    // Validate discriminator and variants exist
    if (!field.discriminator || !field.variants) {
      return z.never();
    }

    // Generate schemas for each variant
    const variantSchemas: z.ZodObject<z.ZodRawShape>[] = [];

    for (const variant of field.variants) {
      // Generate schema for this variant using the same target usage
      const variantSchema: z.ZodTypeAny = generateSchemaForUsage(
        variant,
        targetUsage,
        userRoles,
        platform,
      );

      // Skip variants that don't match the usage
      if (variantSchema._def.type === "never") {
        continue;
      }

      // Ensure the variant schema is a ZodObject (required for discriminated unions)
      if (variantSchema instanceof z.ZodObject) {
        variantSchemas.push(variantSchema);
      }
    }

    // If no variants matched the usage, return z.never()
    if (variantSchemas.length === 0) {
      return z.never();
    }

    // If only one variant, just return it (no need for union)
    if (variantSchemas.length === 1) {
      return variantSchemas[0];
    }

    // Create discriminated union with at least 2 variants
    const [firstVariant, secondVariant, ...restVariants] = variantSchemas;
    return z.discriminatedUnion(field.discriminator, [
      firstVariant,
      secondVariant,
      ...restVariants,
    ]);
  }

  if (field.schemaType === "array") {
    if (hasUsage(field.usage)) {
      // Check if child exists
      if (!field.child) {
        return z.never();
      }

      let childSchema: z.ZodTypeAny;
      if (isZodSchema(field.child)) {
        // Child is already a Zod schema, use it directly
        childSchema = field.child;
      } else {
        // Child is a UnifiedField, generate schema from it
        childSchema = generateSchemaForUsage(
          field.child,
          targetUsage,
          userRoles,
          platform,
        );
        if (childSchema._def.type === "never") {
          return z.never();
        }
      }

      const arraySchema = z.array(childSchema);

      // Apply optional modifier if specified in config
      if (field.optional) {
        return arraySchema.nullable().optional();
      }

      return arraySchema;
    }
    return z.never();
  }

  if (field.schemaType === "array-optional") {
    if (hasUsage(field.usage)) {
      // Check if child exists
      if (!field.child) {
        return z.never();
      }

      let childSchema: z.ZodTypeAny;
      if (isZodSchema(field.child)) {
        // Child is already a Zod schema, use it directly
        childSchema = field.child;
      } else {
        // Child is a UnifiedField, generate schema from it
        childSchema = generateSchemaForUsage(
          field.child,
          targetUsage,
          userRoles,
          platform,
        );
        if (childSchema._def.type === "never") {
          return z.never();
        }
      }

      // For array-optional, always apply nullable and optional
      return z.array(childSchema).nullable().optional();
    }
    return z.never();
  }

  return z.never();
}

/**
 * Generate request data schema with proper input/output type differentiation
 */
export function generateRequestDataSchema<F>(
  field: F,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): InferSchemaFromField<F, FieldUsage.RequestData> {
  return generateSchemaForUsage<F, FieldUsage.RequestData>(
    field,
    FieldUsage.RequestData,
    userRoles,
    platform,
  );
}

/**
 * Generate a role- and platform-filtered request data schema.
 * Fields with `visibleFor` set are excluded unless the caller holds a matching role.
 * Fields with `hiddenForPlatforms` set are excluded for matching platforms.
 * Use this at request time (after auth) instead of the static `endpoint.requestSchema`.
 */
export function generateRoleFilteredRequestSchema(
  field: GeneratableFieldInput,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
  definitionSchema: z.ZodType,
): z.ZodType {
  const schema: z.ZodType = generateSchemaForUsage(
    field,
    FieldUsage.RequestData,
    userRoles,
    platform,
  );
  // Definition-level cross-field checks run on the filtered values, so a
  // hidden field cannot satisfy an endpoint's requirement.
  const checks = definitionSchema.def.checks;
  return checks?.length
    ? schema.clone({
        ...schema.def,
        checks: [...new Set([...(schema.def.checks ?? []), ...checks])],
      })
    : schema;
}

/**
 * Collect `serverDefault` callbacks from fields that are hidden by
 * `hiddenForPlatforms` or `visibleFor` for the current request context.
 *
 * Returns a flat `Record<fieldKey, callback>` for top-level request data fields.
 * The route handler calls each callback with `ServerDefaultContext` and merges
 * the results into validated request data after schema validation.
 */
export function collectServerDefaults(
  rawFields: GeneratableFieldInput,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): Record<
  string,
  (
    ctx: ServerDefaultContext,
  ) => WidgetData | undefined | Promise<WidgetData | undefined>
> {
  const result: Record<
    string,
    (
      ctx: ServerDefaultContext,
    ) => WidgetData | undefined | Promise<WidgetData | undefined>
  > = {};

  const parsedFields = schemaGeneratableFieldSchema.safeParse(rawFields);
  if (!parsedFields.success) {
    return result;
  }
  const fields = parsedFields.data;

  // Walk into object/widget-object containers to reach leaf fields
  if (
    (fields.schemaType === "object" || fields.schemaType === "widget-object") &&
    fields.children
  ) {
    for (const [key, child] of Object.entries(fields.children)) {
      const isHidden = isFieldHidden(child, userRoles, platform);
      if (isHidden && child.serverDefault) {
        result[key] = child.serverDefault;
      }
    }
  }

  return result;
}

/**
 * Check whether a field is hidden for the given roles/platform combination.
 * Reuses the same logic as `generateSchemaForUsage` visibility checks.
 */
function isFieldHidden(
  field: {
    visibleFor?: readonly (typeof UserPermissionRoleValue)[];
    hiddenForPlatforms?: readonly Platform[];
  },
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): boolean {
  // visibleFor check
  if (field.visibleFor !== undefined) {
    if (userRoles) {
      if (field.visibleFor.length === 0 || !Array.isArray(userRoles)) {
        return true;
      }
      if (!field.visibleFor.some((role) => userRoles.includes(role))) {
        return true;
      }
    }
  }

  // hiddenForPlatforms check
  if (platform && field.hiddenForPlatforms) {
    if (field.hiddenForPlatforms.includes(platform)) {
      return true;
    }
  }

  return false;
}

/**
 * Generate request URL params schema with proper input/output type differentiation
 */
export function generateRequestUrlSchema<F>(
  field: F,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): InferSchemaFromField<F, FieldUsage.RequestUrlParams> {
  return generateSchemaForUsage<F, FieldUsage.RequestUrlParams>(
    field,
    FieldUsage.RequestUrlParams,
    userRoles,
    platform,
  );
}

/**
 * Generate response schema with proper input/output type differentiation
 */
export function generateResponseSchema<F>(
  field: F,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): InferSchemaFromField<F, FieldUsage.ResponseData> {
  return generateSchemaForUsage<F, FieldUsage.ResponseData>(
    field,
    FieldUsage.ResponseData,
    userRoles,
    platform,
  );
}

/**
 * Generate the combined form schema: request-data fields merged with
 * url-path-param fields into a single z.ZodObject. Forms validate and collect
 * BOTH sets — a pure url-path-param field (e.g. a `[rootFolderId]` SELECT) still
 * has a real form widget — then split the flat values into { data, urlPathParams }
 * on submit.
 *
 * The request-data schema is always a z.ZodObject (empty endpoints yield
 * `z.object({})`). The url-params schema is a z.ZodObject when the endpoint has
 * url-path-param fields, or `z.never()` when it has none — in which case the form
 * is just the request-data schema. Merging two z.ZodObjects yields a z.ZodObject,
 * which is exactly the concrete schema type @hookform/resolvers' zodResolver
 * accepts (a bare z.ZodTypeAny does not).
 */
export function generateFormSchema<F>(
  field: F,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): InferFormSchema<F>;
export function generateFormSchema<F>(
  field: F,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  platform: Platform,
): z.ZodObject<z.ZodRawShape> {
  const requestSchema: z.ZodTypeAny = generateRequestDataSchema(
    field,
    userRoles,
    platform,
  );
  const urlSchema: z.ZodTypeAny = generateRequestUrlSchema(
    field,
    userRoles,
    platform,
  );

  // Always build a fresh z.object so the runtime value is a plain z.ZodObject
  // (matching InferFormSchema<F>, which is always a z.ZodObject). request-data is
  // normally an object (empty endpoints yield z.object({})); url-params is an
  // object only when the endpoint has url-path-param fields, else z.never().
  const requestShape =
    requestSchema instanceof z.ZodObject ? requestSchema.shape : {};
  const urlShape = urlSchema instanceof z.ZodObject ? urlSchema.shape : {};
  return z.object({ ...requestShape, ...urlShape });
}

// ============================================================================
// FIELD CREATORS (literal-string labels)
// ============================================================================
//
// These take their labels/descriptions as plain strings. The scoped-translation
// counterparts — same runtime shape, but with labels constrained to a scope's
// translation keys — live in `./utils-i18n`.

/**
 * Distributive Omit — distributes over union members rather than collapsing the union.
 * Required for preserving label-type constraints through Omit<FormFieldWidgetConfig, ...>.
 * Regular Omit<UnionType, Keys> merges all union members into an intersection, losing
 * the per-member NoInfer<TKey> constraints on label/placeholder/description/helpText.
 *
 * Exported for `./utils-i18n`, which builds the scoped-translation creators on it.
 */
export type DistributiveOmit<T, K extends PropertyKey> = T extends T
  ? Omit<T, K>
  : never;

/**
 * Create a widget-only field
 */
export function widgetField<
  TUsage extends FieldUsageConfig,
  const TUIConfig extends DistributiveOmit<
    DisplayOnlyWidgetConfig<string, TUsage, "widget">,
    "schemaType" | "schema"
  >,
>(ui: TUIConfig): TUIConfig & { schemaType: "widget"; schema: never } {
  const emptyNever: never[] = [];
  return {
    schemaType: "widget" as const,
    schema: emptyNever[0],
    ...ui,
  };
}

/**
 * Create an array field
 */
export function arrayField<
  TChild extends AnyChildrenConstrain<string, ConstrainedChildUsage<TUsage>>,
  TUsage extends FieldUsageConfig,
  const TUIConfig extends ArrayWidgetConfig<string, TUsage, "array", TChild>,
>(
  usage: TUsage,
  ui: TUIConfig,
  child: TChild,
): TUIConfig & {
  schemaType: "array";
  child: TChild;
  usage: TUsage;
} {
  return {
    ...ui,
    schemaType: "array" as const,
    child,
    usage,
  };
}

/**
 * Create an optional object field
 */
export function objectOptionalField<
  TFieldUsageConfig extends FieldUsageConfig,
  TChildren extends ObjectChildrenConstraint<
    string,
    ConstrainedChildUsage<TFieldUsageConfig>
  >,
  const TUIConfig extends DistributiveOmit<
    ObjectWidgetConfig<string, TFieldUsageConfig, "object-optional", TChildren>,
    "schemaType"
  >,
>(
  config: TUIConfig,
): TUIConfig & {
  schemaType: "object-optional";
} {
  return {
    schemaType: "object-optional" as const,
    ...config,
  };
}

/**
 * Create a discriminated union object field
 */
export function objectUnionField<
  TUsage extends FieldUsageConfig,
  TDiscriminator extends string,
  const TVariants extends UnionObjectWidgetConfigConstrain<
    string,
    ConstrainedChildUsage<TUsage>
  >,
  const TUIConfig extends DistributiveOmit<
    ObjectUnionWidgetConfig<string, TUsage, TVariants>,
    "usage" | "discriminator" | "variants" | "schemaType"
  >,
>(
  ui: TUIConfig,
  usage: TUsage,
  discriminator: TDiscriminator,
  variants: TVariants,
): TUIConfig & {
  schemaType: "object-union";
  discriminator: TDiscriminator;
  variants: TVariants;
  usage: TUsage;
} {
  return {
    schemaType: "object-union" as const,
    discriminator,
    variants,
    usage,
    ...ui,
  };
}

/**
 * Create an optional request array field
 */
export function requestDataArrayOptionalField<
  TChild extends ArrayChildConstraint<
    string,
    ConstrainedChildUsage<{ request: "data"; response?: never }>
  >,
  const TUIConfig extends DistributiveOmit<
    ArrayWidgetConfig<
      string,
      { request: "data"; response?: never },
      "array-optional",
      TChild
    >,
    "child" | "schemaType" | "usage"
  >,
>(
  ui: TUIConfig,
  child: TChild,
): TUIConfig & {
  schemaType: "array-optional";
  child: TChild;
  usage: { request: "data"; response?: never };
} {
  return {
    ...ui,
    schemaType: "array-optional" as const,
    child,
    usage: { request: "data" },
  };
}

/**
 * Request field creator
 * Accepts all form field widgets - type safety is enforced by individual widget configs
 */
export function requestField<
  TSchema extends z.ZodTypeAny,
  const TConfig extends DistributiveOmit<
    FormFieldWidgetConfig<
      string,
      TSchema,
      { request: "data"; response?: never }
    >,
    "usage" | "schemaType"
  >,
>(
  config: TConfig,
): TConfig & {
  usage: { request: "data"; response?: never };
  schemaType: "primitive";
} {
  return {
    ...config,
    usage: { request: "data" },
    schemaType: "primitive" as const,
  };
}

/**
 * Search bar field creator
 * Creates a SEARCH_BAR widget field with schema validation.
 * Use size "xl" for hero/start-page search, "default" for results-page compact bar.
 */
export function searchBarField<
  TSchema extends z.ZodTypeAny,
  const TConfig extends DistributiveOmit<
    SearchBarWidgetConfig<
      string,
      TSchema,
      { request: "data"; response?: never }
    >,
    "usage" | "schemaType"
  >,
>(
  config: TConfig,
): TConfig & {
  usage: { request: "data"; response?: never };
  schemaType: "primitive";
} {
  return {
    ...config,
    usage: { request: "data" },
    schemaType: "primitive" as const,
  };
}

/**
 * Response field creator
 * Accepts all widgets - type safety is enforced by individual widget configs
 */
export function responseField<
  TSchema extends z.ZodTypeAny,
  const TConfig extends DistributiveOmit<
    RequestResponseWidgetConfig<
      string,
      TSchema,
      { request?: never; response: true },
      "primitive"
    >,
    "usage" | "schemaType"
  >,
>(
  config: TConfig,
): TConfig & {
  usage: { request?: never; response: true };
  schemaType: "primitive";
} {
  return {
    ...config,
    usage: { response: true },
    schemaType: "primitive" as const,
  };
}

/**
 * Request+response field creator
 */
export function requestResponseField<
  TSchema extends z.ZodTypeAny,
  const TConfig extends DistributiveOmit<
    FormFieldWidgetConfig<string, TSchema, { request: "data" }>,
    "usage" | "schemaType"
  >,
>(
  config: TConfig,
): TConfig & {
  usage: { request: "data"; response: true };
  schemaType: "primitive";
} {
  return {
    ...config,
    usage: { request: "data", response: true },
    schemaType: "primitive" as const,
  };
}

/**
 * Request URL path params field creator
 */
export function requestUrlPathParamsField<
  TSchema extends z.ZodTypeAny,
  const TConfig extends DistributiveOmit<
    FormFieldWidgetConfig<
      string,
      TSchema,
      { request: "urlPathParams"; response?: never }
    >,
    "usage" | "schemaType"
  >,
>(
  config: TConfig,
): TConfig & {
  usage: { request: "urlPathParams"; response?: never };
  schemaType: "primitive";
} {
  return {
    ...config,
    usage: { request: "urlPathParams" },
    schemaType: "primitive" as const,
  };
}

/**
 * Request URL path params + response field creator
 */
export function requestUrlPathParamsResponseField<
  TSchema extends z.ZodTypeAny,
  const TConfig extends DistributiveOmit<
    FormFieldWidgetConfig<string, TSchema, { request: "urlPathParams" }>,
    "usage" | "schemaType"
  >,
>(
  config: TConfig,
): TConfig & {
  usage: { request: "urlPathParams"; response: true };
  schemaType: "primitive";
} {
  return {
    ...config,
    usage: { request: "urlPathParams", response: true },
    schemaType: "primitive" as const,
  };
}

/**
 * Response array optional field creator (NEW FLAT API)
 * Config includes usage and child directly
 */
export function responseArrayOptionalField<
  TChild extends ArrayChildConstraint<
    string,
    ConstrainedChildUsage<{ request?: never; response: true }>
  >,
  const TConfig extends DistributiveOmit<
    ArrayWidgetConfig<
      string,
      { request?: never; response: true },
      "array-optional",
      TChild
    >,
    "schemaType" | "usage"
  >,
>(
  config: TConfig,
): TConfig & {
  usage: { request?: never; response: true };
  schemaType: "array-optional";
} {
  return {
    ...config,
    usage: { response: true },
    schemaType: "array-optional" as const,
  };
}

// ============================================================================
// OBJECT FIELD FUNCTIONS (NEW SYSTEM - Fully Typed)
// ============================================================================

/**
 * Object field creator (NEW FLAT API)
 * Single config param includes usage + children.
 */
export function objectField<
  TUsage extends FieldUsageConfig,
  const TConfig extends DistributiveOmit<
    ObjectWidgetConfig<
      string,
      TUsage,
      "object",
      ObjectChildrenConstraint<string, FieldUsageConfig>
    >,
    "schemaType"
  >,
>(config: TConfig): TConfig & { schemaType: "object" } {
  return {
    ...config,
    schemaType: "object" as const,
  };
}

/**
 * Response array field (NEW FLAT API)
 */
export function responseArrayField<
  TChild extends ArrayChildConstraint<
    string,
    ConstrainedChildUsage<{ request?: never; response: true }>
  >,
  const TConfig extends DistributiveOmit<
    ArrayWidgetConfig<
      string,
      { request?: never; response: true },
      "array",
      TChild
    >,
    "schemaType" | "usage"
  >,
>(
  config: TConfig,
): TConfig & {
  schemaType: "array";
  usage: { request?: never; response: true };
} {
  return {
    ...config,
    schemaType: "array" as const,
    usage: { response: true },
  };
}

/**
 * Request data array field (NEW FLAT API)
 */
export function requestDataArrayField<
  TChild extends ArrayChildConstraint<
    string,
    ConstrainedChildUsage<{ request: "data"; response?: never }>
  >,
  const TConfig extends DistributiveOmit<
    ArrayWidgetConfig<
      string,
      { request: "data"; response?: never },
      "array",
      TChild
    >,
    "schemaType" | "usage"
  >,
>(
  config: TConfig,
): TConfig & {
  schemaType: "array";
  usage: { request: "data"; response?: never };
} {
  return {
    ...config,
    schemaType: "array" as const,
    usage: { request: "data" },
  };
}

/**
 * Custom widget field creator - wraps children with custom render component
 *
 * Infers its key type from the config, so it serves both literal-string callers
 * and the scoped-translation creators in `./utils-i18n` (which re-exports it).
 */
export function customWidgetObject<
  TKey extends string,
  TUsage extends FieldUsageConfig,
  const TConfig extends Omit<
    CustomWidgetObjectConfig<
      TKey,
      TUsage,
      "object",
      ObjectChildrenConstraint<TKey, ConstrainedChildUsage<TUsage>>
    >,
    "schemaType" | "type"
  >,
>(
  config: TConfig,
): TConfig & {
  type: WidgetType.CUSTOM_WIDGET;
  schemaType: "object";
} {
  return {
    ...config,
    type: WidgetType.CUSTOM_WIDGET,
    schemaType: "object" as const,
  };
}

// ============================================================================
// NAVIGATION BUTTON FIELD HELPERS
// ============================================================================

/**
 * Navigate button field for cross-definition navigation
 */
export function navigateButtonField<
  TUsage extends FieldUsageConfig,
  TTargetEndpoint extends CreateApiEndpointAny,
  TGetEndpoint extends CreateApiEndpointAny | undefined = undefined,
>(
  config: Omit<
    NavigateButtonWidgetConfig<
      string,
      TUsage,
      "widget",
      TTargetEndpoint,
      TGetEndpoint
    >,
    "schemaType" | "type"
  >,
): NavigateButtonWidgetConfig<
  string,
  TUsage,
  "widget",
  TTargetEndpoint,
  TGetEndpoint
> {
  return {
    schemaType: "widget" as const,
    usage: config.usage,
    type: WidgetType.NAVIGATE_BUTTON,
    label: config.label,
    icon: config.icon,
    variant: config.variant ?? "outline",
    size: config.size,
    className: config.className,
    inline: config.inline,
    hidden: config.hidden,
    order: config.order,
    columns: config.columns,
    targetEndpoint: config.targetEndpoint,
    extractParams: config.extractParams,
    prefillFromGet: config.prefillFromGet,
    getEndpoint: config.getEndpoint,
    renderInModal: config.renderInModal,
    popNavigationOnSuccess: config.popNavigationOnSuccess,
  };
}

/**
 * Delete button
 */
export function deleteButton<
  TTargetEndpoint extends CreateApiEndpointAny,
  TUsage extends FieldUsageConfig,
>(
  config: Omit<
    NavigateButtonWidgetConfig<
      string,
      TUsage,
      "widget",
      TTargetEndpoint,
      undefined
    >,
    "schemaType" | "type" | "getEndpoint" | "prefillFromGet"
  >,
): NavigateButtonWidgetConfig<
  string,
  TUsage,
  "widget",
  TTargetEndpoint,
  undefined
> {
  return navigateButtonField<TUsage, TTargetEndpoint>({
    ...config,
    renderInModal: true,
    icon: config.icon ?? "trash",
    variant: config.variant ?? "destructive",
    popNavigationOnSuccess: config.popNavigationOnSuccess,
  });
}

/**
 * Back button
 */
export function backButton<
  TUsage extends FieldUsageConfig,
  const TConfig extends Omit<
    NavigateButtonWidgetConfig<string, TUsage, "widget", undefined, undefined>,
    "schemaType" | "type" | "targetEndpoint" | "getEndpoint" | "prefillFromGet"
  >,
>(
  config: TConfig,
): TConfig & {
  schemaType: "widget";
  type: WidgetType.NAVIGATE_BUTTON;
  targetEndpoint: undefined;
  getEndpoint: undefined;
  prefillFromGet: false;
} {
  return {
    ...config,
    schemaType: "widget" as const,
    type: WidgetType.NAVIGATE_BUTTON,
    icon: config?.icon ?? ("arrow-left" as const),
    variant: config?.variant ?? ("outline" as const),
    targetEndpoint: undefined,
    extractParams: undefined,
    prefillFromGet: false as const,
    getEndpoint: undefined,
    renderInModal: false,
    popNavigationOnSuccess: undefined,
  };
}

/**
 * Submit button
 */
export function submitButton<TUsage extends FieldUsageConfig>(config: {
  label?: string;
  loadingText?: string;
  icon?: IconKey;
  variant?:
    | "default"
    | "primary"
    | "secondary"
    | "destructive"
    | "ghost"
    | "outline"
    | "link";
  size?: "default" | "sm" | "lg" | "icon";
  iconSize?: "xs" | "sm" | "base" | "lg";
  iconSpacing?: SpacingSize;
  usage: TUsage;
  className?: string;
  inline?: boolean;
}): SubmitButtonWidgetConfig<string, TUsage, "widget"> {
  return {
    schemaType: "widget" as const,
    usage: config.usage,
    type: WidgetType.SUBMIT_BUTTON,
    text: config.label,
    loadingText: config.loadingText,
    icon: config.icon,
    variant: config.variant ?? "default",
    size: config.size ?? "default",
    iconSize: config.iconSize,
    iconSpacing: config.iconSpacing,
    className: config.className,
    inline: config.inline,
  };
}
