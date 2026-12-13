import "server-only";

import { coreClientEnv } from "next-vibe/core/env-client";
import { Environment, VibeMode } from "next-vibe/env/env-util";

import {
  ADMIN_TOOL_COUNT,
  CLOUD_ADMIN_TOOL_COUNT,
} from "@/generated/endpoints/meta/admin-tool-count";

/** Unique admin endpoints available on at least one platform. */
export function getMaxToolCountAllPlatforms(): number {
  return coreClientEnv.NODE_ENV === Environment.PRODUCTION &&
    coreClientEnv.NEXT_PUBLIC_VIBE_MODE === VibeMode.CLOUD
    ? CLOUD_ADMIN_TOOL_COUNT
    : ADMIN_TOOL_COUNT;
}
