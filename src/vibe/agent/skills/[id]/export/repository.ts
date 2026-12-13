/**
 * Skill Export Repository
 * Builds a Character Card V2 PNG (embedded `chara` tEXt chunk) and JSON file
 * from any skill the caller can open.
 */

import "server-only";

import { and, eq, or } from "drizzle-orm";
import { coreEnv } from "next-vibe/core/env";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { Platform } from "next-vibe/platforms/platforms";
import { isAgentPlatform } from "next-vibe/platforms/platforms";

import { parseSkillId } from "../../../chat/slugify";
import { getStorageAdapter } from "../../../chat/storage/index";
import { parseStorageUrl } from "../../../chat/storage/url-utils";
import { NO_SKILL_ID, SKILL_AVATAR_STORAGE_NAMESPACE } from "../../constants";
import { customSkills } from "../../db";
import { SkillOwnershipType } from "../../enum";
import { readCardGreetings } from "../../import/card/parser";
import { SkillImportPlatform } from "../../import/enum";
import { scopedTranslation as skillLabelsScopedTranslation } from "../../labels/i18n";
import { SkillsRepository } from "../../repository";
import { buildCharacterCard, cardFileName, cardPngFileName } from "./card";
import type { SkillExportGetResponseOutput } from "./definition";
import type { SkillExportT } from "./i18n";
import { renderCharacterCardPng } from "./png";

async function loadCardGreetings(
  skillId: string,
  user: JwtPayloadType,
): Promise<ReturnType<typeof readCardGreetings>> {
  const isPublic = eq(customSkills.ownershipType, SkillOwnershipType.PUBLIC);
  const [record] = await db
    .select({ importSource: customSkills.importSource })
    .from(customSkills)
    .where(
      and(
        SkillsRepository.resolveSkillIdCondition(skillId),
        user.isPublic
          ? isPublic
          : or(eq(customSkills.userId, user.id), isPublic),
      ),
    )
    .limit(1);
  return readCardGreetings(record?.importSource);
}

async function loadSkillAvatarBytes(
  avatarUrl: string | null | undefined,
  logger: EndpointLogger,
): Promise<Buffer | null> {
  if (!avatarUrl) {
    return null;
  }
  const parsed = parseStorageUrl(avatarUrl);
  if (!parsed || parsed.threadId !== SKILL_AVATAR_STORAGE_NAMESPACE) {
    return null;
  }
  try {
    const file = await getStorageAdapter().readFileBytes(
      parsed.fileId,
      parsed.threadId,
    );
    return file?.bytes ?? null;
  } catch (error) {
    logger.warn("Skill card export: could not read stored avatar", {
      error: parseError(error).message,
    });
    return null;
  }
}

export class SkillExportRepository {
  static async exportCard(
    urlPathParams: { id: string },
    user: JwtPayloadType,
    logger: EndpointLogger,
    locale: CountryLanguage,
    t: SkillExportT,
    platform: Platform,
  ): Promise<ResponseType<SkillExportGetResponseOutput>> {
    const { skillId } = parseSkillId(urlPathParams.id);
    const isBuiltIn =
      SkillsRepository.listPublicDefaultSkillIds().includes(skillId);
    if (skillId === NO_SKILL_ID) {
      return fail({
        message: t("get.errors.notFound.description"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }

    // The skill loader filters custom rows by owner or public visibility.
    const loaded = await SkillsRepository.getSkillById(
      { id: skillId },
      user,
      logger,
      locale,
      "skill-export",
    );
    if (!loaded.success) {
      return fail({
        message: t("get.errors.notFound.description"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }
    const skill = loaded.data;
    // Built-in skills that are not public (admin tools) stay unexported.
    if (
      !skill.name ||
      (skill.skillOwnership === SkillOwnershipType.SYSTEM
        ? !isBuiltIn
        : !skill.isPublic && skill.skillOwnership !== SkillOwnershipType.USER)
    ) {
      return fail({
        message: t("get.errors.notFound.description"),
        errorType: ErrorResponseTypes.NOT_FOUND,
      });
    }

    try {
      const { t: labelsT } = skillLabelsScopedTranslation.scopedT(locale);
      const baseUrl = coreEnv.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
      const isOpenToAll = skill.isPublic || isBuiltIn;
      const skillUrl = isOpenToAll
        ? `${baseUrl}/${locale}/skill/${encodeURIComponent(skillId)}`
        : null;

      const categoryLabel = labelsT(skill.category);
      const cardGreetings =
        skill.importedFrom?.platform === SkillImportPlatform.CHARACTER_CARD
          ? await loadCardGreetings(skill.internalId ?? skillId, user)
          : undefined;
      const card = buildCharacterCard(
        {
          name: skill.name,
          tagline: skill.tagline,
          description: skill.description,
          systemPrompt: skill.systemPrompt,
          categoryLabel,
          creatorName:
            skill.importedFrom?.creatorName ??
            (skill.isPublic ? skill.creatorProfile?.publicName : null) ??
            null,
          skillUrl,
          cardGreetings,
        },
        skillUrl ? t("get.card.skillPage", { url: skillUrl }) : null,
      );
      const cardJson = JSON.stringify(card, null, 2);
      // AI, MCP and cron callers get the card JSON only: an 88 KB base64 PNG
      // in a tool result burns tokens and is useless to them. The web and CLI
      // widgets still receive the full PNG for download.
      const includePng = !isAgentPlatform(platform);
      const avatarBytes = includePng
        ? await loadSkillAvatarBytes(skill.importedFrom?.avatarUrl, logger)
        : null;
      const pngBytes = includePng
        ? await renderCharacterCardPng(
            {
              name: skill.name,
              tagline: skill.tagline,
              description: skill.description,
              categoryLabel,
              creatorName: card.data.creator,
              accentColor: skill.isPublic
                ? (skill.creatorProfile?.creatorAccentColor ?? null)
                : null,
              avatarBytes,
            },
            cardJson,
          )
        : null;
      if (includePng && !pngBytes) {
        logger.error("Skill card PNG render returned null", { skillId });
        return fail({
          message: t("get.errors.server.description"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }

      logger.info("Skill exported as character card", {
        skillId,
        ownership: skill.skillOwnership,
        pngBytes: pngBytes?.length ?? 0,
        hasAvatar: avatarBytes !== null,
      });

      return success(
        {
          name: skill.name,
          fileName: cardFileName(skill.name, skillId),
          card: cardJson,
          pngFileName: cardPngFileName(skill.name, skillId),
          pngBase64: pngBytes ? pngBytes.toString("base64") : "",
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    } catch (error) {
      logger.error("Skill card export failed", {
        error: parseError(error).message,
        skillId,
      });
      return fail({
        message: t("get.errors.server.description"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
