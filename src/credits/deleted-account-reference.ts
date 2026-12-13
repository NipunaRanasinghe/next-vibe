import "server-only";

import { createHmac } from "node:crypto";

import { identityEnv } from "next-vibe/identity/env";

export const deletedAccountReferencePattern = /^[0-9a-f]{64}$/i;

export function deletedAccountReference(userId: string): string {
  return createHmac("sha256", identityEnv.JWT_SECRET_KEY)
    .update(`next-vibe:deleted-account:v1:${userId.toLowerCase()}`)
    .digest("hex");
}
