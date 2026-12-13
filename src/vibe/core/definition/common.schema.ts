import { z } from "zod";

import type { IconKey } from "../../unified-ui/widgets/form-fields/icon-field/icons";
import type { TranslatedKeyType } from "../i18n/core/scoped-translation";

// Common reusable schemas

function unwrapQueryField(
  schema: z.ZodType | undefined,
): z.ZodType | undefined {
  let current = schema;
  while (
    current instanceof z.ZodOptional ||
    current instanceof z.ZodNullable ||
    current instanceof z.ZodDefault
  ) {
    const inner = current.unwrap();
    current = inner instanceof z.ZodType ? inner : undefined;
  }
  return current;
}

/**
 * True when the field path ends in a string schema. A union (including a
 * discriminated union) is a string field when every option that declares the
 * path declares it as a string: `review.name` of the api-keys review union
 * must keep a key named "2026" as text (prod `DD4rp3wT6dmB9Myd`: the query
 * parser turned it into a number and the review refused the request).
 */
function isStringAtPath(
  schema: z.ZodType | undefined,
  parts: readonly string[],
): boolean {
  const current = unwrapQueryField(schema);
  if (current instanceof z.ZodUnion) {
    const options: readonly z.ZodType[] = current.options.filter(
      (option): option is z.ZodType => option instanceof z.ZodType,
    );
    const declaring = options.filter((option) => hasPath(option, parts));
    return (
      declaring.length > 0 &&
      declaring.every((option) => isStringAtPath(option, parts))
    );
  }
  const [part, ...rest] = parts;
  if (part === undefined) {
    return current instanceof z.ZodString;
  }
  if (current instanceof z.ZodObject && Object.hasOwn(current.shape, part)) {
    return isStringAtPath(current.shape[part], rest);
  }
  if (current instanceof z.ZodArray && /^\d+$/.test(part)) {
    return isStringAtPath(
      current.element instanceof z.ZodType ? current.element : undefined,
      rest,
    );
  }
  return false;
}

function hasPath(
  schema: z.ZodType | undefined,
  parts: readonly string[],
): boolean {
  const current = unwrapQueryField(schema);
  if (current instanceof z.ZodUnion) {
    return current.options.some(
      (option) => option instanceof z.ZodType && hasPath(option, parts),
    );
  }
  const [part, ...rest] = parts;
  if (part === undefined) {
    return current !== undefined;
  }
  if (current instanceof z.ZodObject && Object.hasOwn(current.shape, part)) {
    return hasPath(current.shape[part], rest);
  }
  if (current instanceof z.ZodArray && /^\d+$/.test(part)) {
    return hasPath(
      current.element instanceof z.ZodType ? current.element : undefined,
      rest,
    );
  }
  return false;
}

/** Query fields declared as strings retain their literal values, including inside typed options. */
export function isStringQueryField(
  schema: z.ZodType | undefined,
  field: string,
): boolean {
  return isStringAtPath(schema, field.replace(/\[(\d+)\]/g, ".$1").split("."));
}

export const dateSchema = z
  .union([z.string(), z.date(), z.coerce.number()])
  .transform((val): Date => {
    if (val instanceof Date) {
      return val;
    }
    // Tolerate a JSON-quoted ISO string ("\"2026-01-05T00:00:00.000Z\"") from
    // older clients that JSON.stringify'd Dates into GET query params.
    if (typeof val === "string" && val.length > 1 && val.startsWith('"')) {
      return new Date(val.replaceAll('"', ""));
    }
    return new Date(val);
  });

// Runtime: accepts any string (emoji, IconKey), Type: IconKey
export const iconSchema: z.ZodType<IconKey> = z
  .string()
  .refine((val): val is IconKey => typeof val === "string");
const iconOptionalSchema: z.ZodType<IconKey | undefined> =
  iconSchema.optional();
export const iconNullishSchema: z.ZodType<IconKey | null> =
  iconSchema.nullable();

export type IconSchemaType = typeof iconSchema;
export type IconSchemaOptionalType = typeof iconOptionalSchema;
export type IconSchemaNullishType = typeof iconNullishSchema;
export type IconSchemaGenericType = z.ZodType<IconKey>;

// Runtime: accepts any string, Type: TranslatedKeyType (already-translated value)
export const translatedValueSchema: z.ZodType<TranslatedKeyType> = z
  .string()
  .refine((val): val is TranslatedKeyType => typeof val === "string");

export const undefinedSchema = z.undefined();
export type UndefinedType = z.input<typeof undefinedSchema>;
