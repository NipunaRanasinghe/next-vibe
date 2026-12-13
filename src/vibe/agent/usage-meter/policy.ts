import "server-only";

import { coreEnv } from "next-vibe/core/env";
import { VibeMode } from "next-vibe/env/env-util";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";

export type UsageExecutionLoad = "local" | "inbound-remote" | "outbound-remote";

/** Only a verified local owner principal on a non-hosted installation uses the owner ledger. */
export function isOwnerMetered(
  user: JwtPayloadType,
  load: UsageExecutionLoad,
): boolean {
  return (
    (coreEnv.NEXT_PUBLIC_VIBE_MODE === VibeMode.AGENT ||
      coreEnv.NEXT_PUBLIC_VIBE_MODE === VibeMode.DEV) &&
    load !== "inbound-remote" &&
    !user.isPublic &&
    user.roles.includes(UserPermissionRole.ADMIN)
  );
}
