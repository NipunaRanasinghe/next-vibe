/**
 * Lead Magnet Config Repository
 * GET and DELETE only - saves are handled per-provider
 */

import "server-only";

import { eq } from "drizzle-orm";
import {
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";

import { leadMagnetConfigs } from "../db";
import { LeadMagnetProviderDB } from "../enum";
import type { LeadMagnetConfigGetResponseOutput } from "./definition";

/**
 * Credential keys that are sensitive and must never be returned to the client.
 * Includes credentials entered in password fields and tokens issued by OAuth.
 */
const SENSITIVE_CREDENTIAL_KEYS = new Set([
  "klaviyoApiKey",
  "getresponseApiKey",
  "acumbamailApiKey",
  "adobeCampaignClientSecret",
  "adobeCampaignApiKey",
  "cleverreachClientSecret",
  "connectifApiKey",
  "datanextApiKey",
  "datanextApiSecret",
  "emarsysApiKey",
  "expertSenderApiKey",
  "freshmailApiKey",
  "freshmailApiSecret",
  "googleAccessToken",
  "googleRefreshToken",
  "mailupClientSecret",
  "mailupPassword",
  "mappPassword",
  "sailthruApiKey",
  "sailthruSecret",
  "salesManagoApiKey",
  "salesManagoSha",
  "shopifyAccessToken",
  "spotlerConsumerSecret",
  "youLeadAppSecretKey",
]);

function extractPublicCredentials(
  credentials: Record<string, string>,
): Record<string, string> | null {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(credentials)) {
    if (!SENSITIVE_CREDENTIAL_KEYS.has(key) && value !== "") {
      result[key] = value;
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

export const LeadMagnetConfigRepository = {
  async getConfig(
    userId: string,
  ): Promise<ResponseType<LeadMagnetConfigGetResponseOutput>> {
    const rows = await db
      .select()
      .from(leadMagnetConfigs)
      .where(eq(leadMagnetConfigs.userId, userId))
      .limit(1);

    if (rows.length === 0) {
      return success({ exists: false, config: null });
    }

    const row = rows[0];
    const provider = LeadMagnetProviderDB.find((p) => p === row.provider);
    if (!provider) {
      return success({ exists: false, config: null });
    }
    return success({
      exists: true,
      config: {
        id: row.id,
        userId: row.userId,
        provider,
        listId: row.listId,
        headline: row.headline,
        buttonText: row.buttonText,
        isActive: row.isActive,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        publicCredentials: extractPublicCredentials(row.credentials),
      },
    });
  },

  async deleteConfig(
    userId: string,
  ): Promise<ResponseType<{ deleted: boolean }>> {
    const rows = await db
      .delete(leadMagnetConfigs)
      .where(eq(leadMagnetConfigs.userId, userId))
      .returning({ id: leadMagnetConfigs.id });

    return success({ deleted: rows.length > 0 });
  },
};
