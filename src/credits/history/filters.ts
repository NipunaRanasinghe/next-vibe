/**
 * Credit history filters shared by the own history and the admin ledger:
 * direction (credits in / usage), what usage paid for, and where incoming
 * credits came from. Each returns a SQL condition on credit_transactions,
 * undefined when the filter is not set.
 */

import "server-only";

import { type SQL, sql } from "drizzle-orm";
import { IMAGE_GEN_ALIAS } from "next-vibe/agent/image-generation/constants";
import { ImageGenModelId } from "next-vibe/agent/image-generation/models";
import { UPSCALE_IMAGE_ALIAS } from "next-vibe/agent/image-upscale/constants";
import { ImageUpscaleModelId } from "next-vibe/agent/image-upscale/models";
import { MUSIC_GEN_ALIAS } from "next-vibe/agent/music-generation/constants";
import { MusicGenModelId } from "next-vibe/agent/music-generation/models";
import { SOUND_EFFECT_ALIAS } from "next-vibe/agent/sound-effects/constants";
import { SoundEffectModelId } from "next-vibe/agent/sound-effects/models";
import { SttModelId } from "next-vibe/agent/speech-to-text/models";
import { TtsModelId } from "next-vibe/agent/text-to-speech/models";
import { VoiceCloneModelId } from "next-vibe/agent/text-to-speech/voices/clone-models";
import { VIDEO_GEN_ALIAS } from "next-vibe/agent/video-generation/constants";
import { VideoGenModelId } from "next-vibe/agent/video-generation/models";

import { creditPacks, creditTransactions } from "../db";
import {
  CreditFeature,
  CreditHistoryDirection,
  type CreditHistoryDirectionValue,
  CreditHistorySource,
  type CreditHistorySourceValue,
  CreditHistoryUsageKind,
  type CreditHistoryUsageKindValue,
  CreditTransactionType,
} from "../enum";

/** Model ids and feature ids that make a usage row one media kind. */
interface MediaKind {
  models: readonly string[];
  features: readonly string[];
}

const MEDIA_KINDS = {
  image: {
    models: [
      ...Object.values(ImageGenModelId),
      ...Object.values(ImageUpscaleModelId),
    ],
    features: [IMAGE_GEN_ALIAS, UPSCALE_IMAGE_ALIAS],
  },
  video: {
    models: Object.values(VideoGenModelId),
    features: [VIDEO_GEN_ALIAS],
  },
  audio: {
    models: [
      ...Object.values(TtsModelId),
      ...Object.values(SttModelId),
      ...Object.values(MusicGenModelId),
      ...Object.values(SoundEffectModelId),
      ...Object.values(VoiceCloneModelId),
    ],
    features: [
      CreditFeature.TEXT_TO_SPEECH,
      CreditFeature.SPEECH_TO_TEXT,
      MUSIC_GEN_ALIAS,
      SOUND_EFFECT_ALIAS,
    ],
  },
} satisfies Record<string, MediaKind>;

function list(values: readonly string[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

function isMedia(kind: MediaKind): SQL {
  return sql`(COALESCE(${creditTransactions.modelId} IN (${list(kind.models)}), false) OR COALESCE(${creditTransactions.feature} IN (${list(kind.features)}), false))`;
}

const isAnyMedia = sql`(${isMedia(MEDIA_KINDS.image)} OR ${isMedia(MEDIA_KINDS.video)} OR ${isMedia(MEDIA_KINDS.audio)})`;
const isUsage = sql`${creditTransactions.type} = ${CreditTransactionType.USAGE}`;

export function directionCondition(
  direction: typeof CreditHistoryDirectionValue | undefined,
): SQL | undefined {
  switch (direction) {
    case CreditHistoryDirection.IN:
      return sql`${creditTransactions.amount} > 0`;
    case CreditHistoryDirection.OUT:
      return sql`${creditTransactions.amount} < 0`;
    case undefined:
      return undefined;
    default: {
      const exhaustive: never = direction;
      return exhaustive;
    }
  }
}

/**
 * Usage rows of one kind. Media kinds match their model family or feature id
 * (legacy rows with a localized feature label still carry the model id);
 * messages are chat turns (no feature) on any other model; tools are every
 * other feature charge (web search, URL fetch, memory).
 */
export function usageKindCondition(
  kind: typeof CreditHistoryUsageKindValue | undefined,
): SQL | undefined {
  switch (kind) {
    case CreditHistoryUsageKind.IMAGE:
      return sql`(${isUsage} AND ${isMedia(MEDIA_KINDS.image)})`;
    case CreditHistoryUsageKind.VIDEO:
      return sql`(${isUsage} AND ${isMedia(MEDIA_KINDS.video)})`;
    case CreditHistoryUsageKind.AUDIO:
      return sql`(${isUsage} AND ${isMedia(MEDIA_KINDS.audio)})`;
    case CreditHistoryUsageKind.MESSAGE:
      return sql`(${isUsage} AND ${creditTransactions.feature} IS NULL AND NOT ${isAnyMedia})`;
    case CreditHistoryUsageKind.TOOLS:
      return sql`(${isUsage} AND ${creditTransactions.feature} IS NOT NULL AND NOT ${isAnyMedia})`;
    case undefined:
      return undefined;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

/** Bonus and admin-granted packs are booked as PURCHASE rows but cost nothing. */
const isGrantedPack = sql`(${creditTransactions.metadata} ? 'bonusGrant' OR EXISTS (
  SELECT 1 FROM ${creditPacks}
  WHERE ${creditPacks.id} = ${creditTransactions.packId}
    AND ${creditPacks.source} IN ('bonus', 'admin_grant')
))`;

/**
 * Incoming credits by origin: plan and pack payments, free/bonus/admin
 * grants, or referral earnings.
 */
export function sourceCondition(
  source: typeof CreditHistorySourceValue | undefined,
): SQL | undefined {
  switch (source) {
    case CreditHistorySource.PURCHASE:
      return sql`(${creditTransactions.amount} > 0 AND (${creditTransactions.type} = ${CreditTransactionType.SUBSCRIPTION} OR (${creditTransactions.type} = ${CreditTransactionType.PURCHASE} AND NOT ${isGrantedPack})))`;
    case CreditHistorySource.GRANT:
      return sql`(${creditTransactions.amount} > 0 AND (${creditTransactions.type} = ${CreditTransactionType.FREE_GRANT} OR (${creditTransactions.type} = ${CreditTransactionType.PURCHASE} AND ${isGrantedPack})))`;
    case CreditHistorySource.REFERRAL:
      return sql`${creditTransactions.type} = ${CreditTransactionType.REFERRAL_EARNING}`;
    case undefined:
      return undefined;
    default: {
      const exhaustive: never = source;
      return exhaustive;
    }
  }
}
