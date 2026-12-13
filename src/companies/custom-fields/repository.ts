/**
 * Custom fields: shared server logic for the definition and value endpoints
 * and for the lists that show custom fields as columns and filters.
 */

import "server-only";

import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  type CustomColumn,
  type CustomColumnValue,
  type CustomColumnValues,
  parseCustomColumnFilter,
} from "next-vibe/core/definition/custom-columns";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import type { CompanyMember } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { contactPartners } from "@/contacts/db";
import { catalogProducts } from "@/products/db";
import { projects } from "@/projects/db";

import {
  type CustomFieldDefinitionRow,
  customFieldDefinitions,
  customFieldValues,
} from "./db";
import {
  CUSTOM_FIELD_KIND,
  CustomFieldEntity,
  type CustomFieldEntityValue,
  CustomFieldType,
} from "./enum";
import { scopedTranslation } from "./i18n";

type Reader = Pick<typeof db, "select">;

/** Who may do what: owners and admins define fields, members fill them in. */
export const CUSTOM_FIELD_MANAGE_ROLE = CompanyMemberRole.ADMIN;
export const CUSTOM_FIELD_EDIT_ROLE = CompanyMemberRole.MEMBER;

/** The company role check every custom field endpoint runs first. */
export async function requireCustomFieldRole(
  userId: string,
  companyId: string,
  minimumRole: CompanyMember["role"] | null,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<ResponseType<CompanyMember>> {
  return await CompanyAuthRepository.requireMember(
    userId,
    companyId,
    minimumRole,
    logger,
    locale,
  );
}

/** Whether the member's role reaches `minimumRole`. */
export async function hasCustomFieldRole(
  userId: string,
  companyId: string,
  minimumRole: CompanyMember["role"],
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<boolean> {
  return (
    await CompanyAuthRepository.requireMember(
      userId,
      companyId,
      minimumRole,
      logger,
      locale,
    )
  ).success;
}

/** True when the record exists and belongs to the company. */
export async function recordInCompany(
  entity: typeof CustomFieldEntityValue,
  recordId: string,
  companyId: string,
  reader: Reader = db,
): Promise<boolean> {
  switch (entity) {
    case CustomFieldEntity.CONTACT_PARTNER: {
      const [row] = await reader
        .select({ id: contactPartners.id })
        .from(contactPartners)
        .where(
          and(
            eq(contactPartners.id, recordId),
            eq(contactPartners.companyId, companyId),
          ),
        )
        .limit(1);
      return Boolean(row);
    }
    case CustomFieldEntity.PRODUCT: {
      const [row] = await reader
        .select({ id: catalogProducts.id })
        .from(catalogProducts)
        .where(
          and(
            eq(catalogProducts.id, recordId),
            eq(catalogProducts.companyId, companyId),
          ),
        )
        .limit(1);
      return Boolean(row);
    }
    case CustomFieldEntity.PROJECT: {
      const [row] = await reader
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(eq(projects.id, recordId), eq(projects.companyId, companyId)),
        )
        .limit(1);
      return Boolean(row);
    }
    default:
      return false;
  }
}

/** Active field definitions of a record type, in their order. */
export async function loadFieldDefinitions(
  companyId: string,
  entity: typeof CustomFieldEntityValue,
  reader: Reader = db,
): Promise<CustomFieldDefinitionRow[]> {
  return await reader
    .select()
    .from(customFieldDefinitions)
    .where(
      and(
        eq(customFieldDefinitions.companyId, companyId),
        eq(customFieldDefinitions.entity, entity),
        eq(customFieldDefinitions.isActive, true),
      ),
    )
    .orderBy(
      asc(customFieldDefinitions.position),
      asc(customFieldDefinitions.createdAt),
    );
}

/** A definition as a collection view column (see `view.custom`). */
export function toCustomColumn(row: CustomFieldDefinitionRow): CustomColumn {
  return {
    key: row.key,
    label: row.label,
    kind: CUSTOM_FIELD_KIND[row.fieldType],
    options: row.options,
    column: row.showInList,
  };
}

/** Stored values of the given records, by record id. */
export async function loadRecordValues(
  companyId: string,
  entity: typeof CustomFieldEntityValue,
  recordIds: readonly string[],
  reader: Reader = db,
): Promise<Map<string, CustomColumnValues>> {
  if (recordIds.length === 0) {
    return new Map();
  }
  const rows = await reader
    .select({
      recordId: customFieldValues.recordId,
      values: customFieldValues.values,
    })
    .from(customFieldValues)
    .where(
      and(
        eq(customFieldValues.companyId, companyId),
        eq(customFieldValues.entity, entity),
        inArray(customFieldValues.recordId, [...new Set(recordIds)]),
      ),
    );
  return new Map(rows.map(({ recordId, values }) => [recordId, values]));
}

/**
 * Columns and per-row values for a list page: the company's active fields
 * and each listed record's values (only the active fields' keys).
 */
export async function customColumnsForList(
  companyId: string | null | undefined,
  entity: typeof CustomFieldEntityValue,
  recordIds: readonly string[],
): Promise<{
  columns: CustomColumn[];
  valuesFor: (recordId: string | null | undefined) => CustomColumnValues;
}> {
  if (!companyId) {
    return { columns: [], valuesFor: () => ({}) };
  }
  const definitions = await loadFieldDefinitions(companyId, entity);
  if (definitions.length === 0) {
    return { columns: [], valuesFor: () => ({}) };
  }
  const values = await loadRecordValues(companyId, entity, recordIds);
  const keys = definitions.map(({ key }) => key);
  return {
    columns: definitions.map(toCustomColumn),
    valuesFor: (recordId) => {
      const stored = recordId ? values.get(recordId) : undefined;
      return Object.fromEntries(
        keys.flatMap((key) =>
          stored && Object.hasOwn(stored, key)
            ? [[key, stored[key] ?? null]]
            : [],
        ),
      );
    },
  };
}

/**
 * Narrows a list to records whose custom fields match "key=value" filters:
 * text contains (case-insensitive), the other types match exactly. Filters
 * on unknown or archived fields are ignored.
 */
export async function customFieldFilterCondition(
  companyId: string | null | undefined,
  entity: typeof CustomFieldEntityValue,
  recordId: AnyPgColumn,
  filters: readonly string[] | undefined,
): Promise<SQL | undefined> {
  if (!companyId || !filters?.length) {
    return undefined;
  }
  const definitions = await loadFieldDefinitions(companyId, entity);
  const conditions = filters.flatMap((filter): SQL[] => {
    const parsed = parseCustomColumnFilter(filter);
    const definition = parsed
      ? definitions.find(({ key }) => key === parsed.key)
      : undefined;
    if (!parsed || !definition) {
      return [];
    }
    const stored = sql`${customFieldValues.values} ->> ${parsed.key}`;
    switch (definition.fieldType) {
      case CustomFieldType.TEXT:
        return [
          sql`${stored} ilike ${`%${parsed.value.replaceAll(/[\\%_]/gu, (match) => `\\${match}`)}%`}`,
        ];
      case CustomFieldType.NUMBER: {
        const number = Number(parsed.value);
        return Number.isFinite(number)
          ? [
              sql`jsonb_typeof(${customFieldValues.values} -> ${parsed.key}) = 'number' and (${stored})::numeric = ${number}`,
            ]
          : [sql`false`];
      }
      default:
        return [sql`${stored} = ${parsed.value}`];
    }
  });
  if (conditions.length === 0) {
    return undefined;
  }
  return sql`exists (select 1 from ${customFieldValues} where ${customFieldValues.companyId} = ${companyId} and ${customFieldValues.entity} = ${entity} and ${customFieldValues.recordId} = ${recordId} and ${sql.join(conditions, sql` and `)})`;
}

/**
 * Checks submitted values against the field definitions: unknown keys,
 * wrong types, choices outside the list and missing required values are
 * refused; empty strings clear a value. Returns the merged stored values.
 */
export function mergeFieldValues(
  definitions: readonly CustomFieldDefinitionRow[],
  current: CustomColumnValues,
  submitted: CustomColumnValues,
  locale: CountryLanguage,
): ResponseType<CustomColumnValues> {
  const { t } = scopedTranslation.scopedT(locale);
  const merged: Record<string, CustomColumnValue> = { ...current };
  for (const [key, raw] of Object.entries(submitted)) {
    const definition = definitions.find((candidate) => candidate.key === key);
    if (!definition) {
      return fail({
        message: t("errors.unknownField", { field: key }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    const value = typeof raw === "string" ? raw.trim() : raw;
    if (value === null || value === "") {
      delete merged[key];
      continue;
    }
    const valid =
      definition.fieldType === CustomFieldType.NUMBER
        ? typeof value === "number" && Number.isFinite(value)
        : definition.fieldType === CustomFieldType.BOOLEAN
          ? typeof value === "boolean"
          : definition.fieldType === CustomFieldType.DATE
            ? typeof value === "string" &&
              /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
              !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
            : definition.fieldType === CustomFieldType.CHOICE
              ? typeof value === "string" && definition.options.includes(value)
              : typeof value === "string";
    if (!valid) {
      return fail({
        message: t("errors.invalidValue", { field: definition.label }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }
    merged[key] = value;
  }
  const missing = definitions.find(
    (definition) =>
      definition.required &&
      (!Object.hasOwn(merged, definition.key) ||
        merged[definition.key] === null),
  );
  if (missing) {
    return fail({
      message: t("errors.requiredValue", { field: missing.label }),
      errorType: ErrorResponseTypes.VALIDATION_ERROR,
    });
  }
  return success(merged);
}

/** Stores a record's values (one row per record), replacing the old set. */
export async function writeRecordValues(
  companyId: string,
  entity: typeof CustomFieldEntityValue,
  recordId: string,
  values: CustomColumnValues,
  userId: string,
): Promise<void> {
  const now = new Date();
  await db
    .insert(customFieldValues)
    .values({
      companyId,
      entity,
      recordId,
      values,
      updatedByUserId: userId,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        customFieldValues.companyId,
        customFieldValues.entity,
        customFieldValues.recordId,
      ],
      set: { values, updatedByUserId: userId, updatedAt: now },
    });
}

/**
 * A stable storage key from the first label: lower case ASCII letters,
 * digits and underscores, unique within the record type.
 */
export function customFieldKey(
  label: string,
  taken: readonly string[],
): string {
  const base =
    label
      .normalize("NFKD")
      .replaceAll(/[̀-ͯ]/gu, "")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, "_")
      .replaceAll(/^_+|_+$/gu, "")
      .slice(0, 40) || "field";
  const start = /^[a-z]/u.test(base) ? base : `f_${base}`.slice(0, 40);
  let key = start;
  for (let suffix = 2; taken.includes(key); suffix += 1) {
    key = `${start}_${suffix}`;
  }
  return key;
}

/** Choices as typed, trimmed, without blanks or duplicates. */
export function cleanOptions(options: readonly string[] | undefined): string[] {
  return [
    ...new Set((options ?? []).map((option) => option.trim()).filter(Boolean)),
  ];
}
