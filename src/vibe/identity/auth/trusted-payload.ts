/**
 * Trusted identity payloads handed over in-process (generic handler `user`,
 * AuthContext `jwtPayload`).
 *
 * Both are skip-authentication shortcuts, so they must never be satisfied by
 * an inherited value: a polluted Object.prototype (`?__proto__.user=...`,
 * prod outage 2026-11-29) would otherwise make every request on the node run
 * as whatever identity the attacker wrote. Callers read the field only when it
 * is an OWN property of their params object, and this module validates the
 * value itself with own-property checks plus a strict schema.
 */

import { z } from "zod";

import { UserPermissionRole, UserRoleDB } from "../roles/enum";
import type { JwtPayloadType } from "./types";

// Strict: unknown keys are refused. Zod reads shape keys with `input[key]`,
// which would also see inherited values, so own-ness is checked separately.
const trustedPublicPayloadSchema = z.strictObject({
  isPublic: z.literal(true),
  // Empty for the anonymous / degraded public user (no lead minted).
  leadId: z.string(),
  roles: z.array(z.enum([UserPermissionRole.PUBLIC])),
});

const trustedPrivatePayloadSchema = z.strictObject({
  id: z.string().min(1),
  leadId: z.string(),
  isPublic: z.literal(false),
  roles: z.array(z.enum(UserRoleDB)),
});

const REQUIRED_OWN_KEYS = ["isPublic", "leadId", "roles"] as const;

export type TrustedPayloadRejection =
  | "notAnObject"
  | "inheritedField"
  | "rolesNotArray"
  | "schemaMismatch";

export type TrustedPayloadResult =
  | { ok: true; payload: JwtPayloadType }
  | { ok: false; reason: TrustedPayloadRejection };

/**
 * Validate an in-process identity payload. Returns the same object on success
 * (callers keep identity semantics), or the rejection reason (never the value,
 * so it is safe to log).
 */
export function parseTrustedJwtPayload(
  value: JwtPayloadType | null | undefined,
): TrustedPayloadResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, reason: "notAnObject" };
  }
  for (const key of REQUIRED_OWN_KEYS) {
    if (!Object.hasOwn(value, key)) {
      return { ok: false, reason: "inheritedField" };
    }
  }
  if (!Array.isArray(value.roles)) {
    return { ok: false, reason: "rolesNotArray" };
  }
  if (!value.isPublic && !Object.hasOwn(value, "id")) {
    return { ok: false, reason: "inheritedField" };
  }
  const parsed = value.isPublic
    ? trustedPublicPayloadSchema.safeParse(value)
    : trustedPrivatePayloadSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, reason: "schemaMismatch" };
  }
  return { ok: true, payload: value };
}
