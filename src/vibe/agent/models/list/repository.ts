/**
 * Models List Repository
 * Reads model definitions (static, no DB) and applies search + filter.
 */

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import { success } from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import type { EndpointLogger } from "next-vibe/logger/types";

import { formatCreditAmount } from "@/products/credit-money";

import { chatModelOptions } from "../../ai-stream/models";
import { getEnvAvailability } from "../../env-availability";
import { scopedTranslation as agentScopedTranslation } from "../../i18n";
import { imageGenModelOptions } from "../../image-generation/models";
import { musicGenModelOptions } from "../../music-generation/models";
import { IntelligenceLevelDB } from "../../skills/enum";
import { sttModelOptions } from "../../speech-to-text/models";
import {
  isTtsVoiceServable,
  ttsModelOptions,
} from "../../text-to-speech/models";
import {
  videoGenModelDefinitions,
  videoGenModelOptions,
} from "../../video-generation/models";
import { allModelDefinitions } from "../all-models";
import { ModelUtility } from "../enum";
import type { AnyModelOption, ModelDefinition } from "../models";
import { getModelPrice, getModelPriceBasis, modelProviders } from "../models";
import type { ModelListGetResponseOutput, ModelListItem } from "./definition";
import { type ModelListT, scopedTranslation } from "./i18n";

// Flat list of all model options across all roles
const allModelOptions: AnyModelOption[] = [
  ...chatModelOptions,
  ...imageGenModelOptions,
  ...musicGenModelOptions,
  ...videoGenModelOptions,
  ...ttsModelOptions,
  ...sttModelOptions,
];

// Lookup map: model name → richest video capabilities (aggregated across all providers)
interface VideoCapabilities {
  supportedDurations?: readonly string[];
  supportedAspectRatios?: readonly string[];
  supportedResolutions?: readonly string[];
  supportedFrameImages?: readonly string[];
  generateAudio?: boolean;
  supportedSizes?: readonly string[];
  allowedPassthroughParameters?: readonly string[];
}
const videoCapabilitiesByName = new Map<string, VideoCapabilities>();
for (const def of Object.values(videoGenModelDefinitions)) {
  const caps: VideoCapabilities = {};
  for (const p of def.providers) {
    if (
      typeof p.creditCostPerSecond !== "number" ||
      typeof p.defaultDurationSeconds !== "number"
    ) {
      continue;
    }
    caps.supportedDurations ??= p.supportedDurations;
    caps.supportedAspectRatios ??= p.supportedAspectRatios;
    caps.supportedResolutions ??= p.supportedResolutions;
    caps.supportedFrameImages ??= p.supportedFrameImages;
    caps.generateAudio ??= p.generateAudio;
    caps.supportedSizes ??= p.supportedSizes;
    caps.allowedPassthroughParameters ??= p.allowedPassthroughParameters;
  }
  videoCapabilitiesByName.set(def.name, caps);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getModelType(def: ModelDefinition): string {
  if (def.outputs.includes("image")) {
    return "image";
  }
  if (def.outputs.includes("video")) {
    return "video";
  }
  // Audio-only input (STT) is an audio model; multimodal chat LLMs that also
  // accept audio alongside text are text models.
  if (
    def.outputs.includes("audio") ||
    (def.inputs.includes("audio") && !def.inputs.includes("text"))
  ) {
    return "audio";
  }
  return "text";
}

function getProviderDisplayName(def: ModelDefinition): string {
  const providerConfig = modelProviders[def.by];
  return providerConfig?.name ?? def.by;
}

/**
 * What `price` buys, in the caller's language. Without it a voice's "8.8"
 * (600 characters) reads as the price of 1,000 characters.
 */
function describePriceUnit(
  option: AnyModelOption,
  t: ModelListT,
  locale: CountryLanguage,
): string {
  const basis = getModelPriceBasis(option);
  switch (basis.unit) {
    case "characters":
      return t("get.priceUnit.characters", {
        amount: formatCreditAmount(basis.amount, locale),
        per1k: formatCreditAmount(basis.per1kCharacters, locale),
      });
    case "audioSeconds":
      return t("get.priceUnit.audioSeconds", {
        amount: formatCreditAmount(basis.amount, locale),
      });
    case "image":
      return t("get.priceUnit.image");
    case "clip":
      return basis.seconds === null
        ? t("get.priceUnit.clip")
        : t("get.priceUnit.clipSeconds", {
            seconds: formatCreditAmount(basis.seconds, locale),
          });
    case "request":
      return t("get.priceUnit.request");
    case "message":
      return t("get.priceUnit.message", {
        input: formatCreditAmount(basis.inputTokens, locale),
        output: formatCreditAmount(basis.outputTokens, locale),
      });
    default: {
      const exhaustive: never = basis;
      return exhaustive;
    }
  }
}

/** Extract human-readable label from a translation key, e.g. "enums.intelligence.quick" → "quick" */
function keyToLabel(key: string): string {
  const parts = key.split(".");
  return parts[parts.length - 1] ?? key;
}

function mapDefinitionToItem(
  def: ModelDefinition,
  isAdmin: boolean,
  t: ReturnType<typeof agentScopedTranslation.scopedT>["t"],
  listT: ModelListT,
  locale: CountryLanguage,
): ModelListItem {
  const visibleOptions = allModelOptions.filter((opt: AnyModelOption) => {
    if (opt.name !== def.name) {
      return false;
    }
    if (!isAdmin && opt.adminOnly) {
      return false;
    }
    return true;
  });

  const priceOption = visibleOptions[0] ?? null;
  const price = priceOption ? getModelPrice(priceOption) : 0;

  const videoCaps = videoCapabilitiesByName.get(def.name);

  return {
    id: visibleOptions[0]?.id ?? def.name,
    name: def.name,
    provider: getProviderDisplayName(def),
    type: getModelType(def),
    description: t(def.description),
    contextWindow: def.contextWindow ?? null,
    parameterCount: def.parameterCount ?? null,
    intelligence: keyToLabel(def.intelligence),
    content: keyToLabel(def.content),
    price,
    priceUnit: priceOption
      ? describePriceUnit(priceOption, listT, locale)
      : listT("get.priceUnit.request"),
    supportsTools: def.supportsTools,
    utilities: def.utilities.map(keyToLabel),
    inputs: def.inputs,
    outputs: def.outputs,
    supportedDurations: videoCaps?.supportedDurations
      ? [...videoCaps.supportedDurations]
      : null,
    supportedAspectRatios: videoCaps?.supportedAspectRatios
      ? [...videoCaps.supportedAspectRatios]
      : null,
    supportedResolutions: videoCaps?.supportedResolutions
      ? [...videoCaps.supportedResolutions]
      : null,
    supportedFrameImages: videoCaps?.supportedFrameImages
      ? [...videoCaps.supportedFrameImages]
      : null,
    generateAudio: videoCaps?.generateAudio ?? null,
    supportedSizes: videoCaps?.supportedSizes
      ? [...videoCaps.supportedSizes]
      : null,
    allowedPassthroughParameters: videoCaps?.allowedPassthroughParameters
      ? [...videoCaps.allowedPassthroughParameters]
      : null,
  };
}

// ── Filtering ─────────────────────────────────────────────────────────────────

function applyFilters(
  defs: ModelDefinition[],
  params: {
    query?: string;
    modelType?: string;
    contentLevel?: string;
    intelligence?: string;
  },
  isAdmin: boolean,
): ModelDefinition[] {
  return defs.filter((def) => {
    // Never show legacy models
    if (def.utilities.includes(ModelUtility.LEGACY)) {
      return false;
    }

    if (!isAdmin) {
      const hasPublicProvider = def.providers.some((p) => !p.adminOnly);
      if (!hasPublicProvider) {
        return false;
      }
    }

    if (params.modelType) {
      if (getModelType(def) !== params.modelType) {
        return false;
      }
    }

    if (params.contentLevel) {
      if (def.content !== params.contentLevel) {
        return false;
      }
    }

    if (params.intelligence) {
      const order: readonly string[] = IntelligenceLevelDB;
      const minIdx = order.indexOf(params.intelligence);
      const defIdx = order.indexOf(def.intelligence);
      if (minIdx !== -1 && defIdx !== -1 && defIdx < minIdx) {
        return false;
      }
    }

    if (params.query) {
      const q = params.query.toLowerCase();
      const providerName = getProviderDisplayName(def).toLowerCase();
      const matchName = def.name.toLowerCase().includes(q);
      const matchProvider = providerName.includes(q);
      const matchType = getModelType(def).includes(q);
      const matchUtilities = def.utilities.some((u) =>
        u.toLowerCase().includes(q),
      );
      const matchContent = def.content.toLowerCase().includes(q);
      const matchIntelligence = def.intelligence.toLowerCase().includes(q);
      if (
        !matchName &&
        !matchProvider &&
        !matchType &&
        !matchUtilities &&
        !matchContent &&
        !matchIntelligence
      ) {
        return false;
      }
    }

    return true;
  });
}

// ── Public interface ──────────────────────────────────────────────────────────

export const ModelsListRepository = {
  async getModels(
    data: {
      query?: string;
      modelType?: string;
      contentLevel?: string;
      intelligence?: string;
    },
    user: JwtPayloadType,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ModelListGetResponseOutput>> {
    logger.debug("ModelsListRepository.getModels", { ...data, locale });

    const isAdmin =
      !user.isPublic && user.roles.includes(UserPermissionRole.ADMIN);

    // A voice this server cannot serve (no configured route) is not listed:
    // the model reading this list would pick it and the call could only fail.
    const availability = await getEnvAvailability();
    const servable = allModelDefinitions.filter((def) => {
      const voices = ttsModelOptions.filter((opt) => opt.name === def.name);
      return (
        voices.length === 0 ||
        voices.some((voice) => isTtsVoiceServable(voice.id, user, availability))
      );
    });

    const filtered = applyFilters(
      servable,
      {
        query: data.query,
        modelType: data.modelType,
        contentLevel: data.contentLevel,
        intelligence: data.intelligence,
      },
      isAdmin,
    );

    const totalCount = allModelDefinitions.filter((def) => {
      if (def.utilities.includes(ModelUtility.LEGACY)) {
        return false;
      }
      if (!isAdmin) {
        return def.providers.some((p) => !p.adminOnly);
      }
      return true;
    }).length;

    const { t } = agentScopedTranslation.scopedT(locale);
    const { t: listT } = scopedTranslation.scopedT(locale);
    const models = filtered.map((def) =>
      mapDefinitionToItem(def, isAdmin, t, listT, locale),
    );

    return success({
      models,
      totalCount,
    });
  },
};
