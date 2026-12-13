/**
 * Custom field list: the company's definitions with how many records hold
 * a value for each.
 */

import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { customFieldDefinitions, customFieldValues } from "../db";
import { CustomFieldStatusFilter } from "../enum";
import { scopedTranslation } from "../i18n";
import {
  CUSTOM_FIELD_MANAGE_ROLE,
  hasCustomFieldRole,
  requireCustomFieldRole,
} from "../repository";
import type {
  CustomFieldListRequestOutput,
  CustomFieldListResponseOutput,
} from "./definition";

export class CustomFieldListRepository {
  static async list(
    data: CustomFieldListRequestOutput,
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<CustomFieldListResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    try {
      if (!data.companyId) {
        return success({
          selectedCompanyId: null,
          canManage: false,
          total: 0,
          fields: [],
        });
      }
      const member = await requireCustomFieldRole(
        userId,
        data.companyId,
        null,
        logger,
        locale,
      );
      if (!member.success) {
        return member;
      }
      const usage = sql<number>`(
        select count(*)::int from ${customFieldValues}
        where ${customFieldValues.companyId} = ${customFieldDefinitions.companyId}
          and ${customFieldValues.entity} = ${customFieldDefinitions.entity}
          and (${customFieldValues.values} -> ${customFieldDefinitions.key}) is not null
      )`;
      const rows = await db
        .select({
          id: customFieldDefinitions.id,
          label: customFieldDefinitions.label,
          entity: customFieldDefinitions.entity,
          fieldType: customFieldDefinitions.fieldType,
          options: customFieldDefinitions.options,
          required: customFieldDefinitions.required,
          showInList: customFieldDefinitions.showInList,
          isActive: customFieldDefinitions.isActive,
          position: customFieldDefinitions.position,
          key: customFieldDefinitions.key,
          usage,
          updatedAt: customFieldDefinitions.updatedAt,
        })
        .from(customFieldDefinitions)
        .where(
          and(
            eq(customFieldDefinitions.companyId, data.companyId),
            data.entity
              ? eq(customFieldDefinitions.entity, data.entity)
              : undefined,
            data.status === CustomFieldStatusFilter.ACTIVE
              ? eq(customFieldDefinitions.isActive, true)
              : data.status === CustomFieldStatusFilter.ARCHIVED
                ? eq(customFieldDefinitions.isActive, false)
                : undefined,
          ),
        )
        .orderBy(
          asc(customFieldDefinitions.entity),
          asc(customFieldDefinitions.position),
          asc(customFieldDefinitions.createdAt),
        );
      return success({
        selectedCompanyId: data.companyId,
        canManage: await hasCustomFieldRole(
          userId,
          data.companyId,
          CUSTOM_FIELD_MANAGE_ROLE,
          logger,
          locale,
        ),
        total: rows.length,
        fields: rows.map(({ options, usage: used, ...row }) => ({
          ...row,
          optionsText: options.join("\n"),
          usage: used,
        })),
      });
    } catch (error) {
      logger.error("Failed to list custom fields", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
