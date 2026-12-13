/**
 * Partner List Repository
 * Company-scoped address book with search, role/status/kind filters and paging.
 * The company that sells the platform also lists every registered user
 * account straight from the users table (customers = paid at least once).
 */

import "server-only";

import {
  and,
  asc,
  count,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias, unionAll } from "drizzle-orm/pg-core";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserRole } from "next-vibe/identity/roles/enum";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { CustomFieldEntity } from "@/companies/custom-fields/enum";
import {
  customColumnsForList,
  customFieldFilterCondition,
} from "@/companies/custom-fields/repository";
import { companies, companyMembers } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { documentPage, documentSearchPattern } from "@/finance/document-list";

import { contactPartners } from "../../db";
import {
  PartnerAddressType,
  PartnerAddressTypeDB,
  PartnerKind,
  PartnerKindDB,
  PartnerRole,
  PartnerRoleDB,
  PartnerRoleFilter,
  PartnerStatusFilter,
  PartnerSubscriptionDB,
} from "../../enum";
import { scopedTranslation } from "../../i18n";
import {
  platformSellerCompanyIds,
  userPaidSql,
  userSubscriptionSql,
} from "../../platform-users";
import type {
  PartnerListRequestOutput,
  PartnerListResponseOutput,
} from "./definition";

const writerRoles = [
  CompanyMemberRole.OWNER,
  CompanyMemberRole.ADMIN,
  CompanyMemberRole.ACCOUNTANT,
  CompanyMemberRole.MEMBER,
];

export class PartnerListRepository {
  /**
   * A platform admin also sees every registered user account (read from
   * users) in the company that sells the platform.
   */
  static async listPartners(
    user: JwtPrivatePayloadType,
    data: PartnerListRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<PartnerListResponseOutput>> {
    const { t } = scopedTranslation.scopedT(locale);
    const userId = user.id;
    const platformAdmin = user.roles.includes(UserRole.ADMIN);
    try {
      const memberships = await db
        .select({
          companyId: companyMembers.companyId,
          role: companyMembers.role,
        })
        .from(companyMembers)
        .innerJoin(companies, eq(companies.id, companyMembers.companyId))
        .where(
          and(
            eq(companyMembers.userId, userId),
            eq(companyMembers.isActive, true),
            eq(companies.isActive, true),
            data.companyId ? eq(companies.id, data.companyId) : undefined,
          ),
        );
      if (memberships.length === 0) {
        if (data.companyId) {
          return fail({
            message: t("errors.forbidden.title"),
            errorType: ErrorResponseTypes.FORBIDDEN,
          });
        }
        return success({
          total: 0,
          ...documentPage(0, data.page, data.pageSize),
          roleCounts: { customer: 0, user: 0, vendor: 0, all: 0 },
          selectedCompanyId: null,
          canCreate: false,
          customFields: [],
          partners: [],
        });
      }

      const companyIds = memberships.map((row) => row.companyId);
      const selectedCompanyId =
        data.companyId ??
        (companyIds.length === 1 ? (companyIds[0] ?? null) : null);
      // Custom field filters narrow to contact records of the selected
      // company; platform accounts hold no custom values.
      const customWhere = await customFieldFilterCondition(
        selectedCompanyId,
        CustomFieldEntity.CONTACT_PARTNER,
        contactPartners.id,
        data.customFilters,
      );
      const parent = alias(contactPartners, "parent_partner");
      const pattern = data.search
        ? documentSearchPattern(data.search)
        : undefined;
      // Platform accounts: a user with a contact record (paying customer)
      // shows once, as that record. Only platform admins see them.
      const [userCompanyId] = platformAdmin
        ? await platformSellerCompanyIds(db, companyIds)
        : [];
      const paid = userPaidSql(users.id);
      type RoleFilter = PartnerListRequestOutput["role"];
      const partnerWhere = (role: RoleFilter): SQL | undefined =>
        and(
          inArray(contactPartners.companyId, companyIds),
          data.status === PartnerStatusFilter.ACTIVE
            ? eq(contactPartners.isActive, true)
            : data.status === PartnerStatusFilter.ARCHIVED
              ? eq(contactPartners.isActive, false)
              : undefined,
          role === PartnerRoleFilter.CUSTOMER
            ? eq(contactPartners.isCustomer, true)
            : role === PartnerRoleFilter.VENDOR
              ? eq(contactPartners.isVendor, true)
              : role === PartnerRoleFilter.USER
                ? and(
                    eq(contactPartners.isCustomer, false),
                    eq(contactPartners.isVendor, false),
                  )
                : undefined,
          data.kind ? eq(contactPartners.kind, data.kind) : undefined,
          data.topLevelOnly ? isNull(contactPartners.parentId) : undefined,
          data.subscription
            ? sql`${userSubscriptionSql(contactPartners.userId)} = ${data.subscription}`
            : undefined,
          customWhere,
        );
      const partnerSelect = {
        id: sql<string>`${contactPartners.id}`.as("row_id"),
        companyId: sql<string>`${contactPartners.companyId}`.as(
          "row_company_id",
        ),
        partnerId: sql<string | null>`${contactPartners.id}`.as(
          "row_partner_id",
        ),
        userId: sql<string | null>`${contactPartners.userId}`.as("row_user_id"),
        subscription: sql<
          string | null
        >`${userSubscriptionSql(contactPartners.userId)}`.as(
          "row_subscription",
        ),
        name: sql<string>`${contactPartners.name}`.as("row_name"),
        parentId: sql<string | null>`${contactPartners.parentId}`.as(
          "row_parent_id",
        ),
        parentName: sql<string | null>`${parent.name}`.as("row_parent_name"),
        kind: sql<string>`${contactPartners.kind}`.as("row_kind"),
        role: sql<string>`case when ${contactPartners.isCustomer} then ${PartnerRole.CUSTOMER}::text when ${contactPartners.isVendor} then ${PartnerRole.VENDOR}::text else ${PartnerRole.USER}::text end`.as(
          "row_role",
        ),
        addressType: sql<string>`${contactPartners.addressType}`.as(
          "row_address_type",
        ),
        code: sql<string | null>`${contactPartners.code}`.as("row_code"),
        email: sql<string | null>`${contactPartners.email}`.as("row_email"),
        phone: sql<string | null>`${contactPartners.phone}`.as("row_phone"),
        city: sql<string | null>`${contactPartners.city}`.as("row_city"),
        country: sql<string | null>`${contactPartners.country}`.as(
          "row_country",
        ),
        vatNumber: sql<string | null>`${contactPartners.vatNumber}`.as(
          "row_vat_number",
        ),
        isCustomer: sql<boolean>`${contactPartners.isCustomer}`.as(
          "row_is_customer",
        ),
        isVendor: sql<boolean>`${contactPartners.isVendor}`.as("row_is_vendor"),
        isActive: sql<boolean>`${contactPartners.isActive}`.as("row_is_active"),
        customerPaymentTermsDays: sql<
          number | null
        >`${contactPartners.customerPaymentTermsDays}`.as("row_terms_days"),
        tags: sql<string[] | null>`${contactPartners.tags}`.as("row_tags"),
        createdAt: sql<string>`${contactPartners.createdAt}::text`.as(
          "row_created_at",
        ),
      };

      // Registered accounts are contacts of the company that sells the
      // platform.
      const userSelect = {
        id: sql<string>`${users.id}`.as("row_id"),
        companyId: sql<string>`${userCompanyId ?? null}::uuid`.as(
          "row_company_id",
        ),
        partnerId: sql<string | null>`null::uuid`.as("row_partner_id"),
        userId: sql<string | null>`${users.id}`.as("row_user_id"),
        subscription: sql<string | null>`${userSubscriptionSql(users.id)}`.as(
          "row_subscription",
        ),
        name: sql<string>`coalesce(nullif(btrim(${users.privateName}), ''), nullif(btrim(${users.publicName}), ''), ${users.email})`.as(
          "row_name",
        ),
        parentId: sql<string | null>`null::uuid`.as("row_parent_id"),
        parentName: sql<string | null>`null::text`.as("row_parent_name"),
        kind: sql<string>`${PartnerKind.PERSON}::text`.as("row_kind"),
        role: sql<string>`case when ${paid} then ${PartnerRole.CUSTOMER}::text else ${PartnerRole.USER}::text end`.as(
          "row_role",
        ),
        addressType: sql<string>`${PartnerAddressType.CONTACT}::text`.as(
          "row_address_type",
        ),
        code: sql<string | null>`null::text`.as("row_code"),
        email: sql<string | null>`${users.email}`.as("row_email"),
        phone: sql<string | null>`null::text`.as("row_phone"),
        city: sql<string | null>`null::text`.as("row_city"),
        country: sql<string | null>`null::text`.as("row_country"),
        vatNumber: sql<string | null>`null::text`.as("row_vat_number"),
        isCustomer: sql<boolean>`${paid}`.as("row_is_customer"),
        isVendor: sql<boolean>`false`.as("row_is_vendor"),
        isActive:
          sql<boolean>`(${users.isActive} and not ${users.isBanned})`.as(
            "row_is_active",
          ),
        customerPaymentTermsDays: sql<number | null>`null::integer`.as(
          "row_terms_days",
        ),
        tags: sql<string[] | null>`'[]'::jsonb`.as("row_tags"),
        createdAt: sql<string>`${users.createdAt}::text`.as("row_created_at"),
      };
      const userWhere = (role: RoleFilter): SQL | undefined =>
        and(
          userCompanyId ? undefined : sql`false`,
          sql`not exists (
              select 1 from ${contactPartners}
              where ${contactPartners.companyId} = ${userCompanyId ?? null}::uuid
                and ${contactPartners.userId} = ${users.id}
            )`,
          data.status === PartnerStatusFilter.ACTIVE
            ? sql`(${users.isActive} and not ${users.isBanned})`
            : data.status === PartnerStatusFilter.ARCHIVED
              ? sql`not (${users.isActive} and not ${users.isBanned})`
              : undefined,
          role === PartnerRoleFilter.CUSTOMER
            ? paid
            : role === PartnerRoleFilter.USER
              ? sql`not ${paid}`
              : role === PartnerRoleFilter.VENDOR
                ? sql`false`
                : undefined,
          data.kind && data.kind !== PartnerKind.PERSON
            ? sql`false`
            : undefined,
          data.subscription
            ? sql`${userSubscriptionSql(users.id)} = ${data.subscription}`
            : undefined,
          customWhere ? sql`false` : undefined,
        );
      const rowsUnion = unionAll(
        db
          .select(partnerSelect)
          .from(contactPartners)
          .leftJoin(parent, eq(parent.id, contactPartners.parentId))
          .where(partnerWhere(data.role)),
        db.select(userSelect).from(users).where(userWhere(data.role)),
      ).as("contact_rows");
      // The same rows under every role: the role tabs' counts.
      const everyRole = unionAll(
        db
          .select(partnerSelect)
          .from(contactPartners)
          .leftJoin(parent, eq(parent.id, contactPartners.parentId))
          .where(partnerWhere(PartnerRoleFilter.ALL)),
        db
          .select(userSelect)
          .from(users)
          .where(userWhere(PartnerRoleFilter.ALL)),
      ).as("contact_rows");
      const searchWhere = (rows: typeof rowsUnion): SQL | undefined =>
        pattern
          ? or(
              ilike(rows.name, pattern),
              ilike(rows.code, pattern),
              ilike(rows.email, pattern),
              ilike(rows.vatNumber, pattern),
              ilike(rows.city, pattern),
              ilike(rows.parentName, pattern),
            )
          : undefined;
      const where = searchWhere(rowsUnion);

      // Per-role totals under every other filter.
      const [countRow] = await db
        .select({
          customer: sql<number>`count(*) filter (where ${everyRole.isCustomer})::int`,
          vendor: sql<number>`count(*) filter (where ${everyRole.isVendor})::int`,
          user: sql<number>`count(*) filter (where not ${everyRole.isCustomer} and not ${everyRole.isVendor})::int`,
          all: sql<number>`count(*)::int`,
        })
        .from(everyRole)
        .where(searchWhere(everyRole));

      const [totalRow] = await db
        .select({ value: count() })
        .from(rowsUnion)
        .where(where);
      const total = totalRow?.value ?? 0;
      const pagination = documentPage(total, data.page, data.pageSize);
      const rows = await db
        .select()
        .from(rowsUnion)
        .where(where)
        // Customers first, then users and suppliers (the tab order); within
        // a role companies by name, their people and addresses right after.
        .orderBy(
          sql`case ${rowsUnion.role} when ${PartnerRole.CUSTOMER}::text then 0 when ${PartnerRole.USER}::text then 1 else 2 end`,
          asc(sql`lower(coalesce(${rowsUnion.parentName}, ${rowsUnion.name}))`),
          sql`${rowsUnion.parentId} nulls first`,
          asc(rowsUnion.name),
          asc(rowsUnion.id),
        )
        .limit(data.pageSize)
        .offset((pagination.currentPage - 1) * data.pageSize);

      const custom = await customColumnsForList(
        selectedCompanyId,
        CustomFieldEntity.CONTACT_PARTNER,
        rows.flatMap((row) => (row.partnerId ? [row.partnerId] : [])),
      );
      const selectedRole = memberships.find(
        (row) => row.companyId === selectedCompanyId,
      )?.role;
      return success({
        total,
        ...pagination,
        roleCounts: {
          customer: countRow?.customer ?? 0,
          user: countRow?.user ?? 0,
          vendor: countRow?.vendor ?? 0,
          all: countRow?.all ?? 0,
        },
        selectedCompanyId,
        canCreate: selectedRole
          ? writerRoles.some((writer) => writer === selectedRole)
          : memberships.some((row) =>
              writerRoles.some((writer) => writer === row.role),
            ),
        customFields: custom.columns,
        partners: rows.map((row) => ({
          id: row.id,
          companyId: row.companyId,
          partnerId: row.partnerId,
          userId: row.userId,
          subscription:
            PartnerSubscriptionDB.find((value) => value === row.subscription) ??
            null,
          name: row.name,
          parentId: row.parentId,
          parentName: row.parentName,
          kind:
            PartnerKindDB.find((value) => value === row.kind) ??
            PartnerKind.PERSON,
          role:
            PartnerRoleDB.find((value) => value === row.role) ??
            PartnerRole.USER,
          addressType:
            PartnerAddressTypeDB.find((value) => value === row.addressType) ??
            PartnerAddressType.CONTACT,
          code: row.code,
          email: row.email,
          phone: row.phone,
          city: row.city,
          country: row.country,
          vatNumber: row.vatNumber,
          isCustomer: row.isCustomer,
          isVendor: row.isVendor,
          isActive: row.isActive,
          customerPaymentTermsDays: row.customerPaymentTermsDays,
          tags: z.array(z.string()).catch([]).parse(row.tags),
          createdAt: new Date(row.createdAt),
          custom: custom.valuesFor(row.partnerId),
        })),
      });
    } catch (error) {
      logger.error("Failed to list contact partners", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
