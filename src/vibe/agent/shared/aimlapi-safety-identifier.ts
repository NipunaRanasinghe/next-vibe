import "server-only";

import { createHmac } from "node:crypto";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { identityEnv } from "next-vibe/identity/env";

/** Stable within AI/ML API across image and video requests. */
export function aimlapiSafetyIdentifier(user: JwtPayloadType): string {
  const identity = user.isPublic ? `lead:${user.leadId}` : `user:${user.id}`;
  return createHmac("sha256", identityEnv.JWT_SECRET_KEY)
    .update(`aimlapi:safety-identifier:v1:${identity}`)
    .digest("hex");
}
