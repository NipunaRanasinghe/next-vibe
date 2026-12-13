/**
 * User Roles Repository
 * Manages user roles and permissions
 */

import "server-only";

import { and, DrizzleQueryError, eq } from "drizzle-orm";

import type { CountryLanguage } from "../../core/i18n/core/config";
import type { ResponseType } from "../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "../../core/route/response.schema";
import { parseError } from "../../core/utils/parse-error";
import { db, retryPgliteOperation } from "../../database";
import { databaseFailureDiagnostics } from "../../database/error-diagnostics";
import type { EndpointLogger } from "../../logger/types";
import { createDefaultCliUser } from "../../platforms/cli/auth/cli-user";
import type { NewUserRole, UserRole } from "../user/db";
import { insertUserRoleSchema, userRoles } from "../user/db";
import type { UserRole as UserRoleEnum } from "./enum";
import { type UserPermissionRoleValue, UserRoleDB } from "./enum";
import { scopedTranslation } from "./i18n";

/**
 * User Roles Repository
 */
export class UserRolesRepository {
  /**
   * Find user roles by user ID
   * @param userId - The user ID
   * @returns User roles or error response
   */
  static async findByUserId(
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<UserRole[]>> {
    try {
      // Handle CLI-only user without database access
      const defaultCliUser = createDefaultCliUser();
      if (userId === defaultCliUser.id) {
        // Return empty roles for the default CLI user
        // The CLI user bypasses role checks via CLI_AUTH_BYPASS marker in endpoint definitions
        // Platform markers like CLI_OFF, CLI_AUTH_BYPASS are NEVER stored as user roles
        return success([]);
      }

      const results = await retryPgliteOperation(
        () => db.select().from(userRoles).where(eq(userRoles.userId, userId)),
        (error) => {
          logger.error(
            "Error finding user roles by user ID. Retrying.",
            databaseFailureDiagnostics(error),
          );
        },
      );

      return success(results);
    } catch (error) {
      const details = databaseFailureDiagnostics(
        error instanceof Error ? error : parseError(error),
      );
      logger.error(
        "Error finding user roles by user ID",
        error instanceof DrizzleQueryError ? details : parseError(error),
      );

      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.find_failed", {
          userId,
          error:
            details.driverFailure ?? details.databaseCode ?? details.errorType,
        }),
        errorType: ErrorResponseTypes.DATABASE_ERROR,
      });
    }
  }

  /**
   * Find a role by user ID and role value
   * @param userId - The user ID
   * @param role - The role value
   * @returns User role or error response
   */
  private static async findByUserIdAndRole(
    userId: string,
    role: (typeof UserRoleEnum)[keyof typeof UserRoleEnum],
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<UserRole>> {
    try {
      // Handle CLI-only user without database access
      const defaultCliUser = createDefaultCliUser();
      if (userId === defaultCliUser.id) {
        // CLI user has no roles in database
        // Platform markers (CLI_OFF, CLI_AUTH_BYPASS, etc.) are NEVER user roles
        // Access control is handled by platform-access checker, not user roles
        const { t } = scopedTranslation.scopedT(locale);
        return fail({
          message: t("errors.not_found", { userId, role }),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const dbRole = UserRoleDB.find((r) => r === role);
      if (!dbRole) {
        const { t } = scopedTranslation.scopedT(locale);
        return fail({
          message: t("errors.not_found", { userId, role }),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      const results = await db
        .select()
        .from(userRoles)
        .where(and(eq(userRoles.userId, userId), eq(userRoles.role, dbRole)));

      if (results.length === 0) {
        const { t } = scopedTranslation.scopedT(locale);
        return fail({
          message: t("errors.not_found", { userId, role }),
          errorType: ErrorResponseTypes.NOT_FOUND,
        });
      }

      return success(results[0]);
    } catch (error) {
      logger.error(
        "Error finding user role by user ID and role",
        parseError(error),
      );
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.lookup_failed", {
          userId,
          role,
          error: parseError(error).message,
        }),
        errorType: ErrorResponseTypes.DATABASE_ERROR,
      });
    }
  }

  /**
   * Add a role to a user
   * @param data - The user role data
   * @returns Created user role or error response
   */
  static async addRole(
    data: NewUserRole,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<UserRole>> {
    try {
      // Check if the role already exists
      const existingRoleResult = await UserRolesRepository.findByUserIdAndRole(
        data.userId,
        data.role,
        logger,
        locale,
      );

      if (existingRoleResult.success) {
        return existingRoleResult;
      }

      // Create the role - only include fields that exist in DB schema
      const roleData = {
        userId: data.userId,
        role: data.role,
      };

      const validatedData = insertUserRoleSchema.parse(roleData);
      const [inserted] = await db
        .insert(userRoles)
        .values(validatedData)
        .returning();

      if (!inserted) {
        const { t } = scopedTranslation.scopedT(locale);
        return fail({
          message: t("errors.add_failed", {
            userId: data.userId,
            role: data.role,
            error: t("errors.no_data_returned"),
          }),
          errorType: ErrorResponseTypes.DATABASE_ERROR,
        });
      }

      return success(inserted);
    } catch (error) {
      logger.error("Error adding role to user", parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.add_failed", {
          userId: data.userId,
          role: data.role,
          error: parseError(error).message,
        }),
        errorType: ErrorResponseTypes.DATABASE_ERROR,
      });
    }
  }

  /**
   * Remove a role from a user
   * @param userId - The user ID
   * @param role - The role value
   * @returns Success or error response
   */
  static async removeRole(
    userId: string,
    role: (typeof UserRoleEnum)[keyof typeof UserRoleEnum],
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<boolean>> {
    try {
      logger.debug("Removing role from user", { userId, role });

      const dbRole = UserRoleDB.find((r) => r === role);
      if (!dbRole) {
        return success(false);
      }

      const results = await db
        .delete(userRoles)
        .where(and(eq(userRoles.userId, userId), eq(userRoles.role, dbRole)))
        .returning({ id: userRoles.id });

      return success(results.length > 0);
    } catch (error) {
      logger.error("Error removing role from user", parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.remove_failed", {
          userId,
          role,
          error: parseError(error).message,
        }),
        errorType: ErrorResponseTypes.DATABASE_ERROR,
      });
    }
  }

  /**
   * Check if a user has a specific role
   * @param userId - The user ID
   * @param role - The role value
   * @returns Success or error response
   */
  static async hasRole(
    userId: string,
    role: (typeof UserRoleEnum)[keyof typeof UserRoleEnum],
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<boolean>> {
    try {
      const existingRoleResult = await UserRolesRepository.findByUserIdAndRole(
        userId,
        role,
        logger,
        locale,
      );

      return success(existingRoleResult.success);
    } catch (error) {
      logger.error("Error checking if user has role", parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.check_failed", {
          userId,
          role,
          error: parseError(error).message,
        }),
        errorType: ErrorResponseTypes.DATABASE_ERROR,
      });
    }
  }

  /**
   * Delete user roles by user ID
   * @param userId - The user ID
   * @returns Success or error response
   */
  static async deleteByUserId(
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<void>> {
    try {
      logger.debug("Deleting user roles by user ID", { userId });

      await db.delete(userRoles).where(eq(userRoles.userId, userId));

      return success();
    } catch (error) {
      logger.error("Error deleting user roles by user ID", parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.delete_failed", {
          userId,
          error: parseError(error).message,
        }),
        errorType: ErrorResponseTypes.DATABASE_ERROR,
      });
    }
  }

  /**
   * Get user role values as array of strings
   * @param userId - The user ID
   * @returns Array of role strings or error response
   */
  static async getUserRoles(
    userId: string,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<(typeof UserPermissionRoleValue)[]>> {
    try {
      const rolesResult = await UserRolesRepository.findByUserId(
        userId,
        logger,
        locale,
      );

      if (!rolesResult.success || !rolesResult.data) {
        const { t } = scopedTranslation.scopedT(locale);
        return fail({
          message: t("errors.find_failed", {
            userId,
            error: t("errors.no_data_returned"),
          }),
          errorType: ErrorResponseTypes.DATABASE_ERROR,
        });
      }

      // Database only contains permission roles (platform markers are never stored)
      const roleValues = rolesResult.data.map((r) => r.role);
      return success(roleValues);
    } catch (error) {
      logger.error("Error getting user permission roles", parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.find_failed", {
          userId,
          error: parseError(error).message,
        }),
        errorType: ErrorResponseTypes.DATABASE_ERROR,
      });
    }
  }
}

// Type for native repository type checking
export type UserRolesRepositoryType = Pick<
  typeof UserRolesRepository,
  keyof typeof UserRolesRepository
>;
