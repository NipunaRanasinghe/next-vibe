/**
 * Root Folder Permissions Repository
 * Computes permissions for root folders (private, shared, public, incognito)
 */

import "server-only";

import { DefaultFolderId } from "next-vibe/core/execution-context";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import { success } from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import {
  DEFAULT_FOLDER_CONFIGS,
  isDefaultFolderId,
  isIncognitoFolder,
} from "../../../config";
import {
  canCreateFolder,
  hasRolePermission,
} from "../../../permissions/permissions";
import type {
  RootPermissionsGetResponseOutput,
  RootPermissionsGetUrlVariablesOutput,
} from "./definition";

/**
 * Root Folder Permissions Repository - Static class pattern
 */
export class RootFolderPermissionsRepository {
  /**
   * Compute permissions for a root folder
   * Root folders don't exist in the database, so we compute permissions based on DEFAULT_FOLDER_CONFIGS
   *
   * Incognito supports local threads and folders. Other roots use the user's roles and folder config.
   */
  static async getRootFolderPermissions(
    urlPathParams: RootPermissionsGetUrlVariablesOutput,
    user: JwtPayloadType,
    locale: CountryLanguage,
    logger: EndpointLogger,
  ): Promise<ResponseType<RootPermissionsGetResponseOutput>> {
    const { rootFolderId } = urlPathParams;

    // Validate root folder ID
    if (!isDefaultFolderId(rootFolderId)) {
      logger.error("Invalid root folder ID", { rootFolderId });
      return success({
        canCreateThread: false,
        canCreateFolder: false,
      });
    }

    // Get the root folder config (direct access now that we validated it's a default folder)
    const rootConfig = DEFAULT_FOLDER_CONFIGS[rootFolderId];

    // Special handling for incognito folder
    // Incognito threads and folders live in browser storage (client routes),
    // so everyone may create them locally.
    const isIncognito = isIncognitoFolder(rootFolderId);

    if (isIncognito) {
      return success({
        canCreateThread: true,
        canCreateFolder: true,
      });
    }

    // Admin users can always create threads and folders in any root folder
    const userId = user.id;
    if (userId) {
      const { isAdmin } = await import("../../../permissions/permissions");
      const isAdminUser = await isAdmin(userId, logger, locale);
      if (isAdminUser) {
        return success({
          canCreateThread: true,
          canCreateFolder: true,
        });
      }
    }

    // For PRIVATE and SHARED root folders with empty rolesCreateThread ([]),
    // authenticated users should be able to create threads (owner-only semantics don't apply to root folders)
    // For PUBLIC root folder, use the explicit rolesCreateThread configuration
    let canCreateThreadInRoot: boolean;
    if (
      (rootFolderId === DefaultFolderId.PRIVATE ||
        rootFolderId === DefaultFolderId.SHARED) &&
      rootConfig.rolesCreateThread.length === 0
    ) {
      // Empty array for PRIVATE/SHARED means "authenticated users only"
      canCreateThreadInRoot = !user.isPublic && !!userId;
    } else {
      // Use the rolesCreateThread from the root folder config
      canCreateThreadInRoot = await hasRolePermission(
        user,
        rootConfig.rolesCreateThread,
        logger,
        locale,
      );
    }

    // Check canCreateFolder permission
    // Use canCreateFolder helper which has special logic for each root folder
    const canCreateFolderInRoot = await canCreateFolder(
      user,
      rootFolderId,
      logger,
      locale,
      null, // No parent folder for root level
    );

    return success({
      canCreateThread: canCreateThreadInRoot,
      canCreateFolder: canCreateFolderInRoot,
    });
  }
}

// Type for native repository type checking
export type RootFolderPermissionsRepositoryType = Pick<
  typeof RootFolderPermissionsRepository,
  keyof typeof RootFolderPermissionsRepository
>;
