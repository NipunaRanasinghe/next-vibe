/**
 * User Definition
 * Defines API types for user functionality
 * Repository-first architecture: exports TypeOutput types for repositories and routes
 */

import { z } from "zod";

import { dateSchema } from "../../core/definition/common.schema";
import { CountryLanguageValues } from "../../core/i18n/core/config";
import type { JwtPayloadType, JwtPrivatePayloadType } from "../auth/types";
import {
  UserPermissionRole,
  UserRoleDB,
  type UserRoleValue,
} from "../roles/enum";
import type { UserDetailLevel, UserDetailLevelValue } from "./enum";

/**
 * Standard User Schema
 * Common user data
 */
export const standardUserSchema = z.object({
  id: z.uuid(),
  leadId: z.uuid(),
  isPublic: z.literal(false),
  email: z.email({ message: "validationErrors.user.profile.email_invalid" }),
  privateName: z.string(),
  publicName: z.string(),
  locale: z.enum(CountryLanguageValues), // User's locale (e.g., "en-GLOBAL", "de-DE")
  isActive: z.boolean().nullable(),
  emailVerified: z.boolean().nullable(),
  requireTwoFactor: z.boolean().optional(),
  marketingConsent: z.boolean().optional(),
  userRoles: z.array(
    z.object({
      id: z.uuid(),
      role: z.enum(UserPermissionRole),
    }),
  ),
  roles: z.array(z.enum(UserRoleDB)),
  createdAt: dateSchema,
  updatedAt: dateSchema,
});
export type StandardUserType = z.infer<typeof standardUserSchema>;

/**
 * Complete User Schema
 * Full user profile data
 */
export const completeUserSchema = standardUserSchema.extend({
  stripeCustomerId: z.string().nullable(),
  creatorSlug: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  websiteUrl: z.string().nullable().optional(),
  twitterUrl: z.string().nullable().optional(),
  youtubeUrl: z.string().nullable().optional(),
  instagramUrl: z.string().nullable().optional(),
  tiktokUrl: z.string().nullable().optional(),
  githubUrl: z.string().nullable().optional(),
  discordUrl: z.string().nullable().optional(),
  facebookUrl: z.string().nullable().optional(),
  rumbleUrl: z.string().nullable().optional(),
  odyseeUrl: z.string().nullable().optional(),
  nostrUrl: z.string().nullable().optional(),
  gabUrl: z.string().nullable().optional(),
  tribeUrl: z.string().nullable().optional(),
  creatorAccentColor: z.string().nullable().optional(),
  creatorHeaderImageUrl: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
});
export type CompleteUserType = z.infer<typeof completeUserSchema>;

// Compile-time check: CompleteUserType must extend JwtPrivatePayloadType
export type AssertCompleteExtendsJwt =
  CompleteUserType extends JwtPrivatePayloadType ? true : never;

/**
 * User detail level types
 */
export type UserDetailLevelType = typeof UserDetailLevelValue;
export type ExtendedUserDetailLevel =
  | typeof UserDetailLevel.STANDARD
  | typeof UserDetailLevel.COMPLETE;

/**
 * User fetch options
 */
export interface UserFetchOptions {
  includeInactive?: boolean;
  roles?: readonly UserRoleValue[];
  detailLevel?: UserDetailLevelType;
}

/**
 * User type mapping
 */
export type UserType<
  T extends UserDetailLevelType = typeof UserDetailLevel.STANDARD,
> = T extends typeof UserDetailLevel.MINIMAL
  ? JwtPayloadType
  : T extends ExtendedUserDetailLevel
    ? ExtendedUserType<T>
    : never;

/**
 * Extended user type mapping
 */
export type ExtendedUserType<
  T extends ExtendedUserDetailLevel = typeof UserDetailLevel.STANDARD,
> = T extends typeof UserDetailLevel.STANDARD
  ? StandardUserType
  : T extends typeof UserDetailLevel.COMPLETE
    ? CompleteUserType
    : StandardUserType;
