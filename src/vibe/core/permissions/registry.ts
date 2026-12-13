import { Environment, VibeMode } from "../../env/env-util";
import type { JwtPayloadType } from "../../identity/auth/types";
import {
  filterPlatformMarkers,
  filterUserPermissionRoles,
  PlatformMarker,
  UserPermissionRole,
  UserRole,
  type UserRoleValue,
} from "../../identity/roles/enum";
import { Platform } from "../../platforms/platforms";
import type { CreateApiEndpointAny } from "../definition/endpoint-base";
import { coreClientEnv as envClient } from "../env-client";
import type { EndpointAccessResult, PlatformAccessResult } from "./types";

/**
 * `allowedClientRoles` name the roles whose calls run the endpoint's CLIENT
 * route (route-client.ts, browser storage). They never authorize SERVER
 * execution: the server repository is typed for `allowedRoles` only, so a
 * public caller let through by them reached e.g. `upsertSettings` with no
 * `user.id` (prod 2026-11-16, NOT NULL violation -> 500). Only checks that gate
 * a client-side definition load opt in with `clientRoute: true`.
 */
export interface EndpointAccessOptions {
  clientRoute?: boolean;
}

interface IPermissionsRegistry {
  validateEndpointAccess(
    endpoint: Pick<CreateApiEndpointAny, "allowedRoles" | "allowedClientRoles">,
    user: JwtPayloadType,
    platform: Platform,
    options?: EndpointAccessOptions,
  ): EndpointAccessResult;

  checkPlatformAccess(
    allowedRoles: readonly UserRoleValue[],
    platform: Platform,
  ): PlatformAccessResult;

  checkMcpDiscoveryAccess(
    allowedRoles: readonly UserRoleValue[],
  ): PlatformAccessResult;

  checkRolePermission(
    allowedRoles: readonly UserRoleValue[],
    allowedClientRoles: readonly UserRoleValue[] | undefined,
    user: JwtPayloadType,
    platform: Platform,
  ): boolean;

  filterEndpointsByPermissions(
    endpoints: CreateApiEndpointAny[],
    user: JwtPayloadType,
    platform: Platform,
  ): CreateApiEndpointAny[];

  getAvailablePlatforms(endpoint: CreateApiEndpointAny): Platform[];
}

class PermissionsRegistry implements IPermissionsRegistry {
  checkPlatformAccess(
    allowedRoles: readonly UserRoleValue[],
    platform: Platform,
  ): PlatformAccessResult {
    const platformMarkers = filterPlatformMarkers(allowedRoles);

    if (
      envClient.NODE_ENV === Environment.PRODUCTION &&
      envClient.NEXT_PUBLIC_VIBE_MODE === VibeMode.CLOUD &&
      platformMarkers.includes(PlatformMarker.PRODUCTION_OFF)
    ) {
      return {
        allowed: false,
        reason: "productionDisabled",
        blockedByRole: PlatformMarker.PRODUCTION_OFF,
      };
    }

    switch (platform) {
      case Platform.CLI:
        if (platformMarkers.includes(PlatformMarker.CLI_OFF)) {
          return {
            allowed: false,
            reason: "platformExcluded",
            blockedByRole: PlatformMarker.CLI_OFF,
          };
        }
        break;

      case Platform.MCP:
        // MCP execution uses opt-out semantics (like CLI/AI).
        // Tool *discovery* uses checkMcpDiscoveryAccess() which enforces MCP_VISIBLE opt-in.
        if (
          platformMarkers.includes(PlatformMarker.MCP_OFF) ||
          platformMarkers.includes(PlatformMarker.CLI_OFF)
        ) {
          return {
            allowed: false,
            reason: "platformExcluded",
            blockedByRole: platformMarkers.includes(PlatformMarker.MCP_OFF)
              ? PlatformMarker.MCP_OFF
              : PlatformMarker.CLI_OFF,
          };
        }
        break;

      case Platform.REMOTE_SKILL:
        if (platformMarkers.includes(PlatformMarker.SKILL_OFF)) {
          return {
            allowed: false,
            reason: "platformExcluded",
            blockedByRole: PlatformMarker.SKILL_OFF,
          };
        }
        break;

      case Platform.CLI_PACKAGE:
        if (platformMarkers.includes(PlatformMarker.CLI_OFF)) {
          return {
            allowed: false,
            reason: "platformExcluded",
            blockedByRole: PlatformMarker.CLI_OFF,
          };
        }
        if (!platformMarkers.includes(PlatformMarker.CLI_AUTH_BYPASS)) {
          return {
            allowed: false,
            reason: "cliPackageAuthRequired",
            blockedByRole: PlatformMarker.CLI_AUTH_BYPASS,
          };
        }
        break;

      case Platform.AI:
        if (
          platformMarkers.includes(PlatformMarker.AI_TOOL_OFF) ||
          platformMarkers.includes(PlatformMarker.WEB_OFF)
        ) {
          return {
            allowed: false,
            reason: "platformExcluded",
            blockedByRole: platformMarkers.includes(PlatformMarker.AI_TOOL_OFF)
              ? PlatformMarker.AI_TOOL_OFF
              : PlatformMarker.WEB_OFF,
          };
        }
        break;

      case Platform.CRON:
        // CLI-only endpoints stay excluded unless they explicitly opt into cron.
        if (
          platformMarkers.includes(PlatformMarker.WEB_OFF) &&
          !platformMarkers.includes(PlatformMarker.CRON_ALLOWED)
        ) {
          return {
            allowed: false,
            reason: "platformExcluded",
            blockedByRole: PlatformMarker.WEB_OFF,
          };
        }
        break;

      case Platform.NEXT_PAGE:
      case Platform.NEXT_API:
      case Platform.TRPC:
      case Platform.ELECTRON:
      case Platform.FRAME:
        if (platformMarkers.includes(PlatformMarker.WEB_OFF)) {
          return {
            allowed: false,
            reason: "platformExcluded",
            blockedByRole: PlatformMarker.WEB_OFF,
          };
        }
        break;
      default: {
        this.assertNever(platform);
        break;
      }
    }

    return { allowed: true };
  }

  checkMcpDiscoveryAccess(
    allowedRoles: readonly UserRoleValue[],
  ): PlatformAccessResult {
    const platformMarkers = filterPlatformMarkers(allowedRoles);

    if (
      envClient.NODE_ENV === Environment.PRODUCTION &&
      envClient.NEXT_PUBLIC_VIBE_MODE === VibeMode.CLOUD &&
      platformMarkers.includes(PlatformMarker.PRODUCTION_OFF)
    ) {
      return {
        allowed: false,
        reason: "productionDisabled",
        blockedByRole: PlatformMarker.PRODUCTION_OFF,
      };
    }

    if (!platformMarkers.includes(PlatformMarker.MCP_VISIBLE)) {
      return {
        allowed: false,
        reason: "mcpNotListed",
        blockedByRole: PlatformMarker.MCP_VISIBLE,
      };
    }

    if (
      platformMarkers.includes(PlatformMarker.MCP_OFF) ||
      platformMarkers.includes(PlatformMarker.CLI_OFF)
    ) {
      return {
        allowed: false,
        reason: "platformExcluded",
        blockedByRole: platformMarkers.includes(PlatformMarker.MCP_OFF)
          ? PlatformMarker.MCP_OFF
          : PlatformMarker.CLI_OFF,
      };
    }

    return { allowed: true };
  }

  validateEndpointAccess(
    endpoint: Pick<CreateApiEndpointAny, "allowedRoles" | "allowedClientRoles">,
    user: JwtPayloadType,
    platform: Platform,
    options?: EndpointAccessOptions,
  ): EndpointAccessResult {
    if (!endpoint.allowedRoles || !Array.isArray(endpoint.allowedRoles)) {
      return { allowed: false, denial: { cause: "allowedRolesMissing" } };
    }

    const platformAccess = this.checkPlatformAccess(
      endpoint.allowedRoles,
      platform,
    );
    if (!platformAccess.allowed) {
      return {
        allowed: false,
        denial: {
          cause: "platformDenied",
          platform,
          reason: platformAccess.reason ?? "platformExcluded",
        },
      };
    }

    // Own property only: an `{}` options object must not pick up an inherited
    // `clientRoute` (polluted Object.prototype) and widen to client roles.
    const clientRoute =
      options !== undefined &&
      Object.hasOwn(options, "clientRoute") &&
      options.clientRoute === true;
    const hasPermission = this.checkRolePermission(
      endpoint.allowedRoles,
      clientRoute ? endpoint.allowedClientRoles : undefined,
      user,
      platform,
    );
    if (!hasPermission) {
      return {
        allowed: false,
        denial: {
          cause: "insufficientRoles",
          userId: user.isPublic ? null : user.id,
          requiredRoles: endpoint.allowedRoles,
          userRoles: Array.isArray(user.roles) ? user.roles : [],
        },
      };
    }

    return { allowed: true };
  }

  checkRolePermission(
    allowedRoles: readonly UserRoleValue[],
    allowedClientRoles: readonly UserRoleValue[] | undefined,
    user: JwtPayloadType,
    platform: Platform,
  ): boolean {
    if (this.isOptedOutOfPlatform(allowedRoles, platform)) {
      return false;
    }

    const platformMarkers = filterPlatformMarkers(allowedRoles);
    if (
      platform === Platform.CLI_PACKAGE &&
      platformMarkers.includes(PlatformMarker.CLI_AUTH_BYPASS)
    ) {
      return true;
    }

    const effectiveAllowedRoles = allowedRoles.filter(
      (role: UserRoleValue[number]) => !this.isOptOutRole(role),
    );

    const permissionRoles = filterUserPermissionRoles(effectiveAllowedRoles);

    // PUBLIC-only endpoint: accessible by every caller (signed-in users included)
    if (
      permissionRoles.length === 1 &&
      permissionRoles.includes(UserPermissionRole.PUBLIC)
    ) {
      return true;
    }

    // Identity fields must be own properties with the right shape. A string
    // `roles` would turn `includes` into a substring match ("...admin" passes),
    // and an inherited one comes from a polluted Object.prototype. Deny both.
    if (
      !Object.hasOwn(user, "roles") ||
      !Array.isArray(user.roles) ||
      !Object.hasOwn(user, "isPublic") ||
      typeof user.isPublic !== "boolean"
    ) {
      return false;
    }

    if (user.isPublic && permissionRoles.includes(UserPermissionRole.PUBLIC)) {
      return true;
    }

    const userRoles: readonly UserRoleValue[] = user.roles;
    const hasRequiredRole = effectiveAllowedRoles.some((requiredRole) =>
      userRoles.includes(requiredRole),
    );

    if (!hasRequiredRole && allowedClientRoles) {
      const effectiveClientRoles = allowedClientRoles.filter(
        (role: UserRoleValue[number]) => !this.isOptOutRole(role),
      );
      const clientPermissionRoles =
        filterUserPermissionRoles(effectiveClientRoles);

      if (
        user.isPublic &&
        clientPermissionRoles.includes(UserPermissionRole.PUBLIC)
      ) {
        return true;
      }

      return effectiveClientRoles.some((requiredRole) =>
        userRoles.includes(requiredRole),
      );
    }

    return hasRequiredRole;
  }

  filterEndpointsByPermissions(
    endpoints: CreateApiEndpointAny[],
    user: JwtPayloadType,
    platform: Platform,
  ): CreateApiEndpointAny[] {
    // Server tool listings (MCP, AI): listing must agree with server execution,
    // so client-route roles never widen it.
    return endpoints.filter((endpoint) =>
      endpoint.allowedRoles && Array.isArray(endpoint.allowedRoles)
        ? this.checkRolePermission(
            endpoint.allowedRoles,
            undefined,
            user,
            platform,
          )
        : false,
    );
  }

  getAvailablePlatforms(endpoint: CreateApiEndpointAny): Platform[] {
    const platforms: Platform[] = [];

    if (!endpoint?.allowedRoles || !Array.isArray(endpoint.allowedRoles)) {
      return platforms;
    }

    if (!endpoint.allowedRoles.includes(UserRole.CLI_OFF)) {
      platforms.push(Platform.CLI);
      if (endpoint.allowedRoles.includes(PlatformMarker.CLI_AUTH_BYPASS)) {
        platforms.push(Platform.CLI_PACKAGE);
      }
    }
    if (
      !endpoint.allowedRoles.includes(UserRole.MCP_OFF) &&
      !endpoint.allowedRoles.includes(UserRole.CLI_OFF)
    ) {
      platforms.push(Platform.MCP);
    }
    if (!endpoint.allowedRoles.includes(UserRole.AI_TOOL_OFF)) {
      platforms.push(Platform.AI);
    }
    if (!endpoint.allowedRoles.includes(PlatformMarker.SKILL_OFF)) {
      platforms.push(Platform.REMOTE_SKILL);
    }
    if (!endpoint.allowedRoles.includes(UserRole.WEB_OFF)) {
      platforms.push(Platform.TRPC);
      platforms.push(Platform.NEXT_PAGE);
      platforms.push(Platform.NEXT_API);
    }

    return platforms;
  }

  private isOptedOutOfPlatform(
    allowedRoles: readonly UserRoleValue[],
    platform: Platform,
  ): boolean {
    if (
      envClient.NODE_ENV === Environment.PRODUCTION &&
      envClient.NEXT_PUBLIC_VIBE_MODE === VibeMode.CLOUD &&
      allowedRoles.includes(UserRole.PRODUCTION_OFF)
    ) {
      return true;
    }

    const platformStr = platform.toLowerCase();

    switch (platformStr) {
      case "cli":
      case "cli-package":
        return allowedRoles.includes(UserRole.CLI_OFF);
      case "mcp":
        return (
          allowedRoles.includes(UserRole.MCP_OFF) ||
          allowedRoles.includes(UserRole.CLI_OFF)
        );
      case "ai":
        return allowedRoles.includes(UserRole.AI_TOOL_OFF);
      // NOTE: no Platform value stringifies to "web" — web platforms are
      // "trpc" / "next-page" / "next-api" / "electron" / "frame". This case
      // is unreachable; checkPlatformAccess enforces WEB_OFF correctly.
      case "web":
        return allowedRoles.includes(UserRole.WEB_OFF);
      default:
        return false;
    }
  }

  private assertNever(value: never): never {
    // Compile-time exhaustiveness check
    return value;
  }

  private isOptOutRole(role: UserRoleValue[number]): boolean {
    return (
      role === UserRole.CLI_OFF ||
      role === UserRole.AI_TOOL_OFF ||
      role === UserRole.WEB_OFF ||
      role === UserRole.MCP_OFF ||
      role === UserRole.PRODUCTION_OFF
    );
  }
}

export const permissionsRegistry = new PermissionsRegistry();
