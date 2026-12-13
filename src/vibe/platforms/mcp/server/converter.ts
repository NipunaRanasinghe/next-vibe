import "server-only";

import { z } from "zod";

import { getPreferredToolName } from "../../../core/core-utils/path";
import type { CreateApiEndpointAny } from "../../../core/definition/endpoint-base";
import {
  enrichJsonSchemaFromFields,
  zodSchemaToJsonSchema,
} from "../../../core/definition/endpoint-to-metadata";
import { FieldUsage } from "../../../core/definition/enums";
import type { CountryLanguage } from "../../../core/i18n/core/config";
import type { UserPermissionRoleValue } from "../../../identity/roles/enum";
import { generateSchemaForUsage } from "../../../unified-ui/_shared/utils";
import { dropEnumValues } from "../../ai/tool-json-schema";
import { Platform } from "../../platforms";
import type { MCPTool } from "../types";

interface FieldMeta {
  schemaType?: string;
  description?: string;
  fieldType?: string;
  children?: Record<string, FieldMeta>;
  child?: FieldMeta;
}

const FieldMetaSchema: z.ZodType<FieldMeta> = z.lazy(() =>
  z.object({
    schemaType: z.string().optional(),
    description: z.string().optional(),
    fieldType: z.string().optional(),
    children: z.record(z.string(), FieldMetaSchema).optional(),
    child: FieldMetaSchema.optional(),
  }),
);

const McpInputSchemaValidator = z.custom<MCPTool["inputSchema"]>(
  (v) => v !== null && typeof v === "object" && !Array.isArray(v),
);

/**
 * Generate input schema from endpoint fields with descriptions
 * Combines RequestData and RequestUrlParams for MCP tools
 */
function generateInputSchema(
  endpoint: CreateApiEndpointAny,
  locale: CountryLanguage,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
): z.ZodObject<Record<string, z.ZodTypeAny>> {
  if (!endpoint.fields) {
    return z.object({});
  }

  try {
    // Combine request data and URL params
    // Pass Platform.MCP so fields with hiddenForPlatforms including MCP are excluded
    const requestDataSchema = generateSchemaForUsage(
      endpoint.fields,
      FieldUsage.RequestData,
      userRoles,
      Platform.MCP,
    ) as z.ZodObject<Record<string, z.ZodTypeAny>> | z.ZodNever;

    const urlPathParamsSchema = generateSchemaForUsage(
      endpoint.fields,
      FieldUsage.RequestUrlParams,
      userRoles,
      Platform.MCP,
    ) as z.ZodObject<Record<string, z.ZodTypeAny>> | z.ZodNever;

    const combinedShape: { [key: string]: z.ZodTypeAny } = {};

    if (requestDataSchema instanceof z.ZodObject) {
      Object.assign(combinedShape, requestDataSchema.shape);
    }

    if (urlPathParamsSchema instanceof z.ZodObject) {
      Object.assign(combinedShape, urlPathParamsSchema.shape);
    }

    if (Object.keys(combinedShape).length === 0) {
      return z.object({});
    }
    // Add descriptions from field metadata
    const parsedFields = FieldMetaSchema.safeParse(endpoint.fields);
    const shapeWithDescriptions = parsedFields.success
      ? addFieldDescriptions(combinedShape, parsedFields.data, locale, endpoint)
      : combinedShape;

    return z.object(shapeWithDescriptions);
  } catch {
    return z.object({});
  }
}

/**
 * Add descriptions to schema fields from endpoint field metadata
 * Recursively processes nested objects and arrays
 */
function addFieldDescriptions(
  shape: Record<string, z.ZodTypeAny>,
  fields: FieldMeta,
  locale: CountryLanguage,
  endpoint: CreateApiEndpointAny,
): Record<string, z.ZodTypeAny> {
  if (!fields.children) {
    return shape;
  }

  const enhancedShape: Record<string, z.ZodTypeAny> = {};

  for (const [key, schema] of Object.entries(shape)) {
    const fieldDef = fields.children[key];
    if (!fieldDef) {
      enhancedShape[key] = schema;
      continue;
    }

    // Get description from field config if available
    let description: string | undefined;
    if (fieldDef.description) {
      const scoped = endpoint.scopedTranslation.scopedT(locale);
      description = scoped.t(fieldDef.description);
    }

    // Recursively process nested schemas
    let enhancedSchema = schema;

    // Handle ZodObject - recursively add descriptions to nested fields
    if (schema instanceof z.ZodObject) {
      enhancedSchema = addDescriptionsToZodObject(
        schema,
        fieldDef,
        locale,
        endpoint,
      );
    }
    // Handle ZodArray - recursively add descriptions to array items
    else if (
      schema instanceof z.ZodArray &&
      (fieldDef.schemaType === "array" ||
        fieldDef.schemaType === "array-optional")
    ) {
      enhancedSchema = addDescriptionsToZodArray(
        schema,
        fieldDef,
        locale,
        endpoint,
      );
    }
    // Handle ZodOptional/ZodNullable - unwrap and process inner schema
    else if (
      schema instanceof z.ZodOptional ||
      schema instanceof z.ZodNullable
    ) {
      enhancedSchema = addDescriptionsToWrappedSchema(
        schema,
        fieldDef,
        locale,
        endpoint,
      );
    }

    // Add description to schema
    enhancedShape[key] = description
      ? enhancedSchema.describe(description)
      : enhancedSchema;
  }

  return enhancedShape;
}

/**
 * Add descriptions to ZodObject fields recursively
 */
function addDescriptionsToZodObject(
  schema: z.ZodTypeAny,
  fieldDef: FieldMeta,
  locale: CountryLanguage,
  endpoint: CreateApiEndpointAny,
): z.ZodTypeAny {
  if (!(schema instanceof z.ZodObject) || !fieldDef.children) {
    return schema;
  }

  const shape: Record<string, z.ZodTypeAny> = { ...schema.shape };
  const enhancedShape = addFieldDescriptions(shape, fieldDef, locale, endpoint);

  return z.object(enhancedShape);
}

/**
 * Add descriptions to ZodArray item schema recursively
 */
function addDescriptionsToZodArray(
  schema: z.ZodTypeAny,
  fieldDef: FieldMeta,
  locale: CountryLanguage,
  endpoint: CreateApiEndpointAny,
): z.ZodTypeAny {
  if (!(schema instanceof z.ZodArray) || !fieldDef.child) {
    return schema;
  }

  const itemSchema = schema.element;

  // If array items are objects, recursively add descriptions
  if (itemSchema instanceof z.ZodObject) {
    const enhancedItemSchema = addDescriptionsToZodObject(
      itemSchema,
      fieldDef.child,
      locale,
      endpoint,
    );
    return z.array(enhancedItemSchema);
  }

  return schema;
}

/**
 * Add descriptions to wrapped schemas (ZodOptional, ZodNullable)
 */
function addDescriptionsToWrappedSchema(
  schema: z.ZodTypeAny,
  fieldDef: FieldMeta,
  locale: CountryLanguage,
  endpoint: CreateApiEndpointAny,
): z.ZodTypeAny {
  if (
    !(schema instanceof z.ZodOptional) &&
    !(schema instanceof z.ZodNullable)
  ) {
    return schema;
  }

  const innerSchema = schema.unwrap();

  // Recursively process inner schema
  if (innerSchema instanceof z.ZodObject) {
    const enhancedInner = addDescriptionsToZodObject(
      innerSchema,
      fieldDef,
      locale,
      endpoint,
    );
    if (schema instanceof z.ZodOptional) {
      return enhancedInner.optional();
    }
    return enhancedInner.nullable();
  } else if (
    innerSchema instanceof z.ZodArray &&
    (fieldDef.schemaType === "array" ||
      fieldDef.schemaType === "array-optional")
  ) {
    const enhancedInner = addDescriptionsToZodArray(
      innerSchema,
      fieldDef,
      locale,
      endpoint,
    );
    if (schema instanceof z.ZodOptional) {
      return enhancedInner.optional();
    }
    return enhancedInner.nullable();
  }

  return schema;
}

/**
 * Convert endpoint to MCP tool format
 * Uses shared zodSchemaToJsonSchema for consistent schema conversion
 */
export function endpointToMCPTool(
  endpoint: CreateApiEndpointAny,
  locale: CountryLanguage,
  userRoles: readonly (typeof UserPermissionRoleValue)[],
  /** Model / voice ids no configured provider can serve: left out of enums. */
  unavailableModelIds: ReadonlySet<string>,
): MCPTool {
  const toolName = getPreferredToolName(endpoint);

  // Translate description - use description or title
  const scoped = endpoint.scopedTranslation.scopedT(locale);
  const descriptionKey = endpoint.description || endpoint.title;
  const translatedDescription = descriptionKey ? scoped.t(descriptionKey) : "";

  // Append credit cost if > 0
  const creditSuffix =
    endpoint.credits && endpoint.credits > 0
      ? ` [Cost: ${endpoint.credits} credits]`
      : "";

  // Compact description - just the translated text, no verbose paths
  const description = (translatedDescription || toolName) + creditSuffix;

  // Generate Zod schema from endpoint fields with translated descriptions
  const zodSchema = generateInputSchema(endpoint, locale, userRoles);

  // Convert to JSON Schema using shared utility
  // z.toJSONSchema automatically handles transforms and includes descriptions
  const parsedSchema = McpInputSchemaValidator.safeParse(
    zodSchemaToJsonSchema(zodSchema),
  );
  const jsonSchema: MCPTool["inputSchema"] = parsedSchema.success
    ? parsedSchema.data
    : { type: "object", properties: {} };
  dropEnumValues(jsonSchema, unavailableModelIds);

  // Enrich with fieldType metadata for accurate types (int vs number, uuid format, etc.)
  const topLevelFields: Record<string, { fieldType?: string }> = {};
  const parsedRootFields = FieldMetaSchema.safeParse(endpoint.fields);
  if (parsedRootFields.success && parsedRootFields.data.children) {
    for (const [key, field] of Object.entries(parsedRootFields.data.children)) {
      if (field.fieldType) {
        topLevelFields[key] = { fieldType: field.fieldType };
      }
    }
  }
  enrichJsonSchemaFromFields(jsonSchema, topLevelFields);

  return {
    name: toolName,
    description,
    inputSchema: jsonSchema,
  };
}
