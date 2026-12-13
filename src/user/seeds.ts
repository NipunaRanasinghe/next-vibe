/**
 * Auth seeds
 * Provides seed data for auth-related tables
 */

import { and, eq } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { getLanguageAndCountryFromLocale } from "next-vibe/core/i18n/core/language-utils";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { hashPassword } from "next-vibe/identity/auth/password";
import { AuthRepository } from "next-vibe/identity/auth/repository";
import { identityEnv } from "next-vibe/identity/env";
import { leads, userLeadLinks } from "next-vibe/identity/lead/db";
import { LeadSource, LeadStatus } from "next-vibe/identity/lead/enum";
import { retireShippedPlaceholderAdmin } from "next-vibe/identity/placeholder-admin";
import { UserRole } from "next-vibe/identity/roles/enum";
import { UserRolesRepository } from "next-vibe/identity/roles/repository";
import { SessionRepository } from "next-vibe/identity/session/repository";
import type { NewUser } from "next-vibe/identity/user/db";
import { users } from "next-vibe/identity/user/db";
import { UserDetailLevel } from "next-vibe/identity/user/enum";
import { UserRepository } from "next-vibe/identity/user/repository";
import type { StandardUserType } from "next-vibe/identity/user/types";
import type { EndpointLogger } from "next-vibe/logger/types";

import { translations } from "@/env/i18n/en";

import { contactClientRepository } from "../contact/repository-client";
import { DEV_SEED_PASSWORD, DEV_SEED_USERS } from "./dev-seed-users";

/**
 * Helper function to create user seed data
 */
function createUserSeed(
  locale: CountryLanguage,
  overrides?: Partial<NewUser>,
): NewUser {
  return {
    email: `user${Math.floor(Math.random() * 1000)}@example.com`,
    password: identityEnv.VIBE_ADMIN_USER_PASSWORD ?? DEV_SEED_PASSWORD, // Plain text password - will be hashed by createWithHashedPassword
    privateName: `User${Math.floor(Math.random() * 1000)}`,
    publicName: `Company${Math.floor(Math.random() * 1000)}`,
    emailVerified: true,
    isActive: true,
    marketingConsent: false,
    locale,

    ...overrides,
  };
}

/** Retire a leftover shipped login after an instance is configured. */
async function retireDefaultAdminLogin(logger: EndpointLogger): Promise<void> {
  try {
    await retireShippedPlaceholderAdmin(identityEnv);
  } catch (error) {
    logger.error("Could not retire the default admin login", parseError(error));
  }
}

/**
 * Development seed function for auth module
 */
export async function dev(
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<void> {
  await retireDefaultAdminLogin(logger);
  // Create all dev seed users from shared constants
  const allUsers = DEV_SEED_USERS.map((seedUser, index) =>
    createUserSeed(locale, {
      // Admin user (index 0): override email from env if set
      email:
        index === 0 && identityEnv.VIBE_ADMIN_USER_EMAIL
          ? identityEnv.VIBE_ADMIN_USER_EMAIL
          : seedUser.email,
      privateName: seedUser.privateName,
      publicName: seedUser.publicName,
    }),
  );

  // Create users with hashed passwords using the repository
  const createdUsers: StandardUserType[] = [];
  for (let i = 0; i < allUsers.length; i++) {
    const user = allUsers[i];
    try {
      // Check if user already exists using emailExists (doesn't fetch full user)
      const emailExistsResponse = await UserRepository.emailExists(
        user.email,
        logger,
        locale,
      );
      if (emailExistsResponse.success && emailExistsResponse.data) {
        logger.debug(
          `User with email ${user.email} already exists, skipping creation`,
        );
        const existingId2 = (
          await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.email, user.email))
            .limit(1)
        )[0]?.id;
        if (existingId2) {
          const results = [{ id: existingId2 }];
          // Admin user (index 0): sync password + profile data from env
          if (i === 0) {
            const adminUpdates: Record<string, string> = {};
            if (identityEnv.VIBE_ADMIN_USER_PASSWORD) {
              adminUpdates.password = await hashPassword(
                identityEnv.VIBE_ADMIN_USER_PASSWORD,
              );
            }
            await db
              .update(users)
              .set({
                ...adminUpdates,
                bio: "Building the future of AI. Open source enthusiast, full-stack developer, and creator of unbottled.ai.",
                websiteUrl: "https://unbottled.ai",
                twitterUrl: "https://x.com/unbottled_ai",
                githubUrl: "https://github.com/nicepkg",
                youtubeUrl: "https://youtube.com/@unbottled",
                discordUrl: "https://discord.gg/unbottled",
              })
              .where(eq(users.id, results[0].id));
            logger.debug(`Synced admin profile data (password, bio, socials)`);
          }

          // Create minimal user object for now
          const minimalUser: StandardUserType = {
            id: results[0].id,
            leadId: "",
            isPublic: false,
            privateName: user.privateName,
            publicName: user.publicName,
            email: user.email,
            locale: user.locale,
            emailVerified: true,
            isActive: true,
            requireTwoFactor: false,
            marketingConsent: false,
            createdAt: new Date(),
            updatedAt: new Date(),
            userRoles: [],
            roles: [],
          };
          createdUsers.push(minimalUser);
        }
        continue;
      }
      // Create new user
      const newUserResponse = await UserRepository.createWithHashedPassword(
        user,
        logger,
        locale,
      );
      if (!newUserResponse.success) {
        logger.error(
          `Failed to create user ${user.email}: ${newUserResponse.message}`,
        );
        continue;
      }
      createdUsers.push(newUserResponse.data);
    } catch (error) {
      logger.error(`Error creating user ${user.email}`, parseError(error));
    }
  }

  // Create primary leads for all users
  const { language, country } = getLanguageAndCountryFromLocale(locale);
  const leadsCreated = [];
  for (const user of createdUsers) {
    try {
      // Check if lead already exists for this email
      const existingLeads = await db
        .select()
        .from(leads)
        .where(eq(leads.email, user.email))
        .limit(1);

      let leadId: string | undefined;
      if (existingLeads.length > 0) {
        leadId = existingLeads[0].id;
      } else {
        // Create lead
        const [insertedLead] = await db
          .insert(leads)
          .values({
            email: user.email,
            businessName: user.publicName || "",
            status: LeadStatus.SIGNED_UP,
            source: LeadSource.WEBSITE,
            country,
            language,
          })
          .returning({ id: leads.id });
        leadId = insertedLead?.id;
        if (!leadId) {
          logger.warn(
            `Failed to retrieve lead id for ${user.email} — skipping link`,
          );
          continue;
        }
        leadsCreated.push(leadId);
      }

      if (!leadId) {
        logger.warn(`No leadId for user ${user.id} — skipping link`);
        continue;
      }

      // Check if user-lead link already exists
      const existingUserLeadLinks = await db
        .select()
        .from(userLeadLinks)
        .where(
          and(
            eq(userLeadLinks.userId, user.id),
            eq(userLeadLinks.leadId, leadId),
          ),
        )
        .limit(1);

      if (existingUserLeadLinks.length === 0) {
        await db.insert(userLeadLinks).values({
          userId: user.id,
          leadId,
          linkReason: "manual",
        });
      }
    } catch (error) {
      const errorMsg = parseError(error).message;
      if (!errorMsg.includes("duplicate key")) {
        logger.error(
          `Error creating lead for user ${user.id}`,
          parseError(error),
        );
      }
    }
  }
  if (leadsCreated.length > 0) {
    logger.debug(`Created ${leadsCreated.length} primary leads for users`);
  }

  // Create roles for users
  try {
    // Check if user_roles table exists
    try {
      const rolesCreated: { userId: string; role: string }[] = [];

      if (createdUsers[0]) {
        // First user is admin user - assign admin and CLI_AUTH_BYPASS roles
        const adminUserId = createdUsers[0].id;
        // Only assign permission roles, never platform markers
        // Platform markers (CLI_OFF, CLI_AUTH_BYPASS, etc.) are NEVER stored in database
        const adminRoles = [UserRole.ADMIN];

        for (const role of adminRoles) {
          try {
            await UserRolesRepository.addRole(
              {
                userId: adminUserId,
                role,
              },
              logger,
              locale,
            );
            rolesCreated.push({ userId: adminUserId, role });
          } catch (roleError) {
            logger.error(
              `Failed to create ${role} role for admin user`,
              parseError(roleError),
            );
          }
        }
      }

      if (createdUsers[1]) {
        // Second user is demo user
        try {
          await UserRolesRepository.addRole(
            {
              userId: createdUsers[1].id,
              role: UserRole.CUSTOMER,
            },
            logger,
            locale,
          );
          rolesCreated.push({
            userId: createdUsers[1].id,
            role: UserRole.CUSTOMER,
          });
        } catch (roleError) {
          logger.error(
            `Failed to create customer role for user ${createdUsers[1].id}`,
            parseError(roleError),
          );
        }
      }

      // Create roles for regular users (starting from index 2)
      for (let i = 2; i < createdUsers.length; i++) {
        if (createdUsers[i]) {
          try {
            await UserRolesRepository.addRole(
              {
                userId: createdUsers[i].id,
                role: UserRole.CUSTOMER,
              },
              logger,
              locale,
            );
            rolesCreated.push({
              userId: createdUsers[i].id,
              role: UserRole.CUSTOMER,
            });
          } catch (roleError) {
            logger.error(
              `Failed to create customer role for user ${createdUsers[i].id}`,
              parseError(roleError),
            );
          }
        }
      }

      if (rolesCreated.length > 0) {
        logger.debug(
          `Created roles: ${rolesCreated.map((r) => r.role).join(", ")}`,
        );
      }
    } catch (roleError) {
      // Type-safe checks for error message properties
      const errorMessage =
        roleError instanceof Error ? roleError.message : String(roleError);

      // If the error is about the table not existing, we can ignore it
      if (errorMessage.includes('relation "user_roles" does not exist')) {
        logger.debug(
          "user_roles table does not exist yet, skipping role creation",
        );
      } else if (errorMessage.includes("duplicate key")) {
        logger.debug("User roles already exist, skipping creation");
      } else {
        // For other errors, we should log and continue
        logger.error("Error creating user roles", parseError(roleError));
      }
    }
  } catch (error) {
    logger.error("Error creating user roles", parseError(error));
    // Don't throw the error, just log it and continue
    // This allows the seed to complete even if roles can't be created
  }

  // Create referral codes for admin user
  if (createdUsers.length > 0 && createdUsers[0]) {
    const adminUserId = createdUsers[0].id;
    try {
      const { ReferralRepository } = await import("../referral/repository");

      // Create a test referral code
      const referralResult = await ReferralRepository.createReferralCode(
        adminUserId,
        {
          fieldsGrid: {
            code: "FRIEND2024",
            label: "Test Referral Code",
          },
        },
        logger,
        locale,
      );

      if (!referralResult.success) {
        logger.debug(`Referral code already exists or failed`);
      }
    } catch (error) {
      logger.error("Error creating referral code", parseError(error));
    }
  }

  // Create CLI token and session for admin user (first user)
  if (createdUsers.length > 0 && createdUsers[0]) {
    const adminUserId = createdUsers[0].id;
    try {
      // Create CLI token
      const cliTokenResponse = await AuthRepository.createCliToken(
        adminUserId,
        locale,
        logger,
      );
      if (cliTokenResponse.success) {
        // Create a persistent session for CLI operations
        const sessionExpiresAt = new Date(
          Date.now() + 365 * 24 * 60 * 60 * 1000,
        ); // 1 year
        const sessionResult = await SessionRepository.create(
          {
            userId: adminUserId,
            token: cliTokenResponse.data,
            expiresAt: sessionExpiresAt,
            createdAt: new Date(),
          },
          locale,
        );

        if (!sessionResult.success) {
          logger.error("Failed to create CLI session");
        }
      } else {
        logger.error("Failed to create CLI token");
      }
    } catch (cliError) {
      logger.error("Failed to create CLI authentication", parseError(cliError));
    }
  }

  logger.debug(
    `✅ Seeded user: ${createdUsers.length} users, roles assigned, CLI auth`,
  );
}

/**
 * Test seed function for auth module
 */
export async function test(
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<void> {
  // Create test users
  const testUsers = [
    createUserSeed(locale, {
      email: "test1@example.com",
      privateName: "Test User1",
      publicName: "Test1 Company",
    }),
    createUserSeed(locale, {
      email: "test2@example.com",
      privateName: "Test User2",
      publicName: "Test2 Company",
    }),
  ];

  // Create test users with hashed passwords using the repository
  const createdUsers = await Promise.all(
    testUsers.map(async (user) => {
      try {
        // Check if user already exists
        const existingUser = await UserRepository.getUserByEmail(
          user.email,
          UserDetailLevel.STANDARD,
          locale,
          logger,
        );
        if (existingUser.success) {
          logger.debug(
            `User with email ${user.email} already exists, skipping creation`,
          );
          return existingUser.data;
        }
        // Create new user
        const userResponse = await UserRepository.createWithHashedPassword(
          user,
          logger,
          locale,
        );
        if (!userResponse.success) {
          logger.error(`Failed to create user: ${userResponse.message}`);
          // Return a minimal placeholder user that will be filtered out
          return {
            id: "",
            leadId: "",
            isPublic: false,
            privateName: "",
            publicName: "",
            email: "",
            locale,
            emailVerified: false,
            isActive: false,
            requireTwoFactor: false,
            marketingConsent: false,
            createdAt: new Date(),
            updatedAt: new Date(),
            userRoles: [],
            roles: [],
          };
        }
        return userResponse.data;
      } catch (error) {
        logger.error(`Error creating user ${user.email}`, parseError(error));
        // Return a minimal placeholder user that will be filtered out
        return {
          id: "",
          leadId: "",
          isPublic: false,
          privateName: "",
          publicName: "",
          email: "",
          locale,
          emailVerified: false,
          isActive: false,
          requireTwoFactor: false,
          marketingConsent: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          userRoles: [],
          roles: [],
        };
      }
    }),
  );

  // Create roles for test users
  try {
    // Check if user_roles table exists
    try {
      // Try to assign admin role to first user
      await UserRolesRepository.addRole(
        {
          userId: createdUsers[0].id,
          role: UserRole.ADMIN,
        },
        logger,
        locale,
      );
      logger.debug(`Created admin role for test user ${createdUsers[0].id}`);

      // Assign customer role to second user
      await UserRolesRepository.addRole(
        {
          userId: createdUsers[1].id,
          role: UserRole.CUSTOMER,
        },
        logger,
        locale,
      );
      logger.debug(`Created customer role for test user ${createdUsers[1].id}`);
    } catch (roleError) {
      // Type-safe checks for error message properties
      const errorMessage =
        roleError instanceof Error ? roleError.message : String(roleError);

      // If the error is about the table not existing, we can ignore it
      if (errorMessage.includes('relation "user_roles" does not exist')) {
        logger.debug(
          "user_roles table does not exist yet, skipping role creation",
        );
      } else if (errorMessage.includes("duplicate key")) {
        logger.debug("User roles already exist, skipping creation");
      } else {
        // For other errors, we should log and continue
        logger.error("Error creating test user roles", parseError(roleError));
      }
    }
  } catch (error) {
    logger.error("Error creating test user roles", parseError(error));
    // Don't throw the error, just log it and continue
  }

  logger.debug("✅ Inserted test users with roles");
}

/**
 * Production seed function for auth module
 */
export async function prod(
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<void> {
  logger.debug("🌱 Seeding auth data for production environment");
  await retireDefaultAdminLogin(logger);

  // Create admin user - use env email if set, fallback to support email
  const adminUser = createUserSeed(locale, {
    email:
      identityEnv.VIBE_ADMIN_USER_EMAIL ??
      contactClientRepository.getSupportEmail(locale),
    privateName: "Admin User",
    publicName: translations.appName,
  });

  // Create admin user with hashed password using the repository
  let createdAdmin: StandardUserType;
  try {
    // Check if admin user already exists
    const existingAdmin = await UserRepository.getUserByEmail(
      adminUser.email,
      UserDetailLevel.STANDARD,
      locale,
      logger,
    );
    if (existingAdmin.success && existingAdmin.data) {
      logger.debug(`Admin user with email ${adminUser.email} already exists`);
      createdAdmin = existingAdmin.data;

      // Sync admin password from env if set
      if (identityEnv.VIBE_ADMIN_USER_PASSWORD) {
        const hashed = await hashPassword(identityEnv.VIBE_ADMIN_USER_PASSWORD);
        await db
          .update(users)
          .set({ password: hashed })
          .where(eq(users.id, createdAdmin.id));
        logger.debug(`Synced admin password from VIBE_ADMIN_USER_PASSWORD env`);
      }
    } else {
      // User doesn't exist, create new admin user
      logger.debug(
        `Admin user with email ${adminUser.email} does not exist, creating new user`,
      );
      const adminResponse = await UserRepository.createWithHashedPassword(
        adminUser,
        logger,
        locale,
      );
      if (!adminResponse.success) {
        logger.error(
          `Failed to create admin user: ${JSON.stringify(adminResponse)}`,
        );
        return;
      }
      createdAdmin = adminResponse.data;
      logger.debug(
        `Successfully created admin user with email ${adminUser.email}`,
      );
    }

    // Create admin role for admin user
    try {
      await UserRolesRepository.addRole(
        {
          userId: createdAdmin.id,
          role: UserRole.ADMIN,
        },
        logger,
        locale,
      );
      logger.debug(`Created admin role for user ${createdAdmin.id}`);
    } catch (roleError) {
      // Type-safe checks for error message properties
      const errorMessage =
        roleError instanceof Error ? roleError.message : String(roleError);

      // If the error is about the table not existing, we can ignore it
      if (errorMessage.includes('relation "user_roles" does not exist')) {
        logger.debug(
          "user_roles table does not exist yet, skipping role creation",
        );
      } else if (errorMessage.includes("duplicate key")) {
        logger.debug(
          `Admin role for user ${createdAdmin.id} already exists, skipping creation`,
        );
      } else {
        // For other errors, we should log and continue
        logger.error("Error creating admin role", parseError(roleError));
      }
    }
  } catch (error) {
    logger.error("Error creating admin user or role", parseError(error));
    // Don't throw the error, just log it and continue
  }

  logger.debug("✅ Inserted essential production users with roles");
}

// Export priority for seed manager
// User has highest priority (100) as users must be created first
export const priority = 100;
