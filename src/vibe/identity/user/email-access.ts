import { type SQL, sql } from "drizzle-orm";

import { users } from "./db";

/** The incident exception belongs to this account and its original address. */
export function hasDeferredSignupEmail(): SQL<boolean> {
  return sql<boolean>`coalesce(${users.emailVerificationDeferredFor} = lower(${users.email}), false)`;
}

export function canUseAccountWithEmail(): SQL<boolean> {
  return sql<boolean>`(${users.emailVerified} OR ${hasDeferredSignupEmail()})`;
}
