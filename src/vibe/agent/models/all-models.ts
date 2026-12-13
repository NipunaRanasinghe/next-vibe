/**
 * Cross-domain model aggregates.
 *
 * This file exists to break a circular dependency:
 *   domain models.ts  →  models/models.ts  →  domain models.ts  (cycle!)
 *
 * models/models.ts exports base types & utilities (ApiProvider, calculateCreditCost, …).
 * Each domain's models.ts (ai-stream, image-generation, …) imports those base types.
 * This file imports the built option lists from every domain and re-exports
 * aggregate helpers (getModelCost, getAvailableModelCount, …).
 */

import {
  chatModelDefinitions,
  chatModelOptions,
  chatModelOptionsIndex,
} from "../ai-stream/models";
import {
  type AudioVisionModelOption,
  type ImageVisionModelOption,
  type VideoVisionModelOption,
} from "../ai-stream/vision-models";
import type { AgentEnvAvailability } from "../env-availability";
import {
  imageGenModelDefinitions,
  imageGenModelOptions,
} from "../image-generation/models";
import {
  musicGenModelDefinitions,
  musicGenModelOptions,
} from "../music-generation/models";
import { ContentLevel } from "../skills/enum";
import { sttModelDefinitions, sttModelOptions } from "../speech-to-text/models";
import { ttsModelDefinitions, ttsModelOptions } from "../text-to-speech/models";
import {
  videoGenModelDefinitions,
  videoGenModelOptions,
} from "../video-generation/models";
import { ModelUtility } from "./enum";
import {
  type AnyModelId,
  type AnyModelOption,
  ApiProvider,
  apiProviderDisplayNames,
  calculateCreditCost,
  isApiProviderAvailable,
  isModelProviderAvailable,
  isProviderSellable,
  type ModelDefinition,
  type ModelOptionBase,
  modelProviders,
} from "./models";

/**
 * Full union of all model option types, including vision bridge models.
 * Vision types live in ai-stream/vision-models.ts which imports from models/models.ts,
 * so they cannot be included in AnyModelOption there without a circular dependency.
 * Use this type when vision models may appear alongside generation/TTS/STT models.
 */
export type AnyModelOptionWithVision =
  | AnyModelOption
  | ImageVisionModelOption
  | VideoVisionModelOption
  | AudioVisionModelOption;

// ============================================
// CROSS-DOMAIN AGGREGATES
// ============================================

const allModelOptions: AnyModelOption[] = [
  ...chatModelOptions,
  ...imageGenModelOptions,
  ...musicGenModelOptions,
  ...videoGenModelOptions,
  ...ttsModelOptions,
  ...sttModelOptions,
];

export const allModelDefinitions: ModelDefinition[] = [
  ...Object.values(chatModelDefinitions),
  ...Object.values(imageGenModelDefinitions),
  ...Object.values(musicGenModelDefinitions),
  ...Object.values(videoGenModelDefinitions),
  ...Object.values(ttsModelDefinitions),
  ...Object.values(sttModelDefinitions),
];

/**
 * Ids of models (every role: chat, image, video, music, voice, transcription)
 * that no configured provider can serve here: each of their routes needs an
 * API key this instance does not have. Tool schemas drop these from their
 * option enums so no surface offers a model that cannot run.
 */
export function getUnavailableModelIds(
  availability: AgentEnvAvailability,
): ReadonlySet<string> {
  const available = new Set<string>();
  const all = new Set<string>();
  // Every route of every model, straight from the definitions: the option
  // lists keep one (cheapest) route per model, which may be the unconfigured one.
  for (const def of allModelDefinitions) {
    for (const provider of def.providers) {
      all.add(provider.id);
      if (
        (def.enabled !== false || def.enabledWithoutPrice === true) &&
        isApiProviderAvailable(provider.apiProvider, availability)
      ) {
        available.add(provider.id);
      }
    }
  }
  return new Set([...all].filter((id) => !available.has(id)));
}

export function getModelDisplayName(
  model: AnyModelOption,
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): string {
  const def = allModelDefinitions.find((d) => d.name === model.name);
  if (!def) {
    return model.name;
  }
  const availableProviders = (
    isAdmin ? def.providers : def.providers.filter((p) => !p.adminOnly)
  ).filter((p) => isApiProviderAvailable(p.apiProvider, availability));
  if (availableProviders.length <= 1) {
    return model.name;
  }
  return `${model.name} (${apiProviderDisplayNames[model.apiProvider]})`;
}

// ============================================
// CREDIT COST UTILITIES
// ============================================

export function getCreditCostFromModel(
  model: ModelOptionBase,
  actualInputTokens: number,
  actualOutputTokens: number,
  cachedInputTokens = 0,
  cacheWriteTokens = 0,
): number {
  return calculateCreditCost(
    model,
    actualInputTokens,
    actualOutputTokens,
    cachedInputTokens,
    cacheWriteTokens,
  );
}

export function getModelCost(
  modelId: AnyModelId,
  actualInputTokens: number,
  actualOutputTokens: number,
  cachedInputTokens = 0,
  cacheWriteTokens = 0,
): number {
  const model =
    chatModelOptionsIndex[modelId] ??
    allModelOptions.find((m) => m.id === modelId) ??
    allModelOptions[0];
  return getCreditCostFromModel(
    model,
    actualInputTokens,
    actualOutputTokens,
    cachedInputTokens,
    cacheWriteTokens,
  );
}

/**
 * Counts every model definition across all modalities (chat, image, video,
 * music, TTS, STT). Not a user-facing figure: public "N models" copy uses
 * {@link getAvailableChatModelCount}.
 */
export function getAvailableModelCount(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): number {
  return allModelDefinitions.filter((def) => {
    const visibleProviders = isAdmin
      ? def.providers
      : def.providers.filter((p) => !p.adminOnly);
    if (visibleProviders.length === 0) {
      return false;
    }
    if (isAdmin) {
      return true;
    }
    return visibleProviders.some((p) => {
      const option = allModelOptions.find((m) => m.id === p.id);
      return option ? isModelProviderAvailable(option, availability) : false;
    });
  }).length;
}

export function getAvailableProviderCount(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): number {
  if (isAdmin) {
    return Object.keys(modelProviders).length;
  }
  const availableProviderIds = new Set<string>();
  for (const def of allModelDefinitions) {
    const publicProviders = def.providers.filter((p) => !p.adminOnly);
    for (const p of publicProviders) {
      const option = allModelOptions.find((m) => m.id === p.id);
      if (option && isModelProviderAvailable(option, availability)) {
        availableProviderIds.add(def.by);
        break;
      }
    }
  }
  return availableProviderIds.size;
}

export interface ModelCountsByContentLevel {
  mainstream: number;
  open: number;
  uncensored: number;
}

export function getAvailableModelCountsByContentLevel(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): ModelCountsByContentLevel {
  const counts: ModelCountsByContentLevel = {
    mainstream: 0,
    open: 0,
    uncensored: 0,
  };

  for (const def of allModelDefinitions) {
    const visibleProviders = isAdmin
      ? def.providers
      : def.providers.filter((p) => !p.adminOnly);
    if (visibleProviders.length === 0) {
      continue;
    }
    if (
      !isAdmin &&
      !visibleProviders.some((p) => {
        const option = allModelOptions.find((m) => m.id === p.id);
        return option ? isModelProviderAvailable(option, availability) : false;
      })
    ) {
      continue;
    }

    if (def.content === ContentLevel.MAINSTREAM) {
      counts.mainstream++;
    } else if (def.content === ContentLevel.OPEN) {
      counts.open++;
    } else if (def.content === ContentLevel.UNCENSORED) {
      counts.uncensored++;
    }
  }

  return counts;
}

// ============================================
// PUBLIC CHAT-MODEL COUNTS (single source of truth)
// ============================================
//
// Every user-facing "N models" figure (pages, meta, emails, OG text, system
// prompt) uses these helpers. One rule: a chat model counts when it is
// enabled, and at least one of its providers is visible to the viewer
// (not admin-only for non-admins), sellable (priced, never a 0-cost row) and
// configured on this instance. Image/video/music/TTS/STT definitions never
// count: they inflate the number past what a user can pick in a thread.

function isChatModelOffered(
  def: ModelDefinition,
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): boolean {
  if (def.enabled === false && def.enabledWithoutPrice !== true) {
    return false;
  }
  return def.providers.some(
    (p) =>
      (isAdmin || p.adminOnly !== true) &&
      isProviderSellable(def, p) &&
      isApiProviderAvailable(p.apiProvider, availability),
  );
}

/** Enabled and served by at least one non-admin-only provider. */
export function isPublicChatDefinition(def: ModelDefinition): boolean {
  if (def.enabled === false && def.enabledWithoutPrice !== true) {
    return false;
  }
  return def.providers.some((provider) => provider.adminOnly !== true);
}

/** Served by a public provider other than the UNBOTTLED cloud mirror. */
function hasDirectPublicProvider(def: ModelDefinition): boolean {
  return def.providers.some(
    (provider) =>
      provider.adminOnly !== true &&
      provider.apiProvider !== ApiProvider.UNBOTTLED,
  );
}

/**
 * Definitions that are a provider route of another model, not a model of
 * their own - e.g. the Claude Code entries (claude-code-haiku) duplicate
 * Claude Haiku 5.5, which already carries the Claude Code route.
 * Rule: same lab + name as a definition with a direct public provider, and no
 * direct public provider itself. Alias id -> canonical id. Aliases get no
 * model page, catalog row, sitemap entry or place in any public model count.
 */
export const CHAT_MODEL_PAGE_ALIASES: ReadonlyMap<string, string> = (() => {
  const groups = new Map<string, [string, ModelDefinition][]>();
  for (const [id, def] of Object.entries(chatModelDefinitions)) {
    if (!isPublicChatDefinition(def)) {
      continue;
    }
    const key = `${def.by}\u0000${def.name}`;
    groups.set(key, [...(groups.get(key) ?? []), [id, def]]);
  }
  const aliases = new Map<string, string>();
  for (const entries of groups.values()) {
    const canonical = entries.find(([, def]) => hasDirectPublicProvider(def));
    if (canonical === undefined) {
      continue;
    }
    for (const [id, def] of entries) {
      if (!hasDirectPublicProvider(def)) {
        aliases.set(id, canonical[0]);
      }
    }
  }
  return aliases;
})();

/**
 * Distinct offered chat models: route aliases are not counted, so every
 * public count equals the number of model pages in the /models directory.
 */
function offeredChatModelDefinitions(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): ModelDefinition[] {
  return Object.entries(chatModelDefinitions)
    .filter(
      ([id, def]) =>
        !CHAT_MODEL_PAGE_ALIASES.has(id) &&
        isChatModelOffered(def, isAdmin, availability),
    )
    .map(([, def]) => def);
}

/**
 * Honest, user-facing chat-model count: the chat models a user can actually
 * pick and pay for in a thread. Use this for every public "N models" figure.
 */
export function getAvailableChatModelCount(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): number {
  return offeredChatModelDefinitions(isAdmin, availability).length;
}

/**
 * Number of distinct labs that publish at least one offered chat model
 * (honest "across N labs" figure, not the full multi-modal provider set).
 */
export function getAvailableChatProviderCount(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): number {
  return new Set(
    offeredChatModelDefinitions(isAdmin, availability).map((def) => def.by),
  ).size;
}

/**
 * Per-tier counts of offered chat models. Sums to
 * {@link getAvailableChatModelCount}.
 */
export function getAvailableChatModelCountsByContentLevel(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): ModelCountsByContentLevel {
  const counts: ModelCountsByContentLevel = {
    mainstream: 0,
    open: 0,
    uncensored: 0,
  };
  for (const def of offeredChatModelDefinitions(isAdmin, availability)) {
    if (def.content === ContentLevel.MAINSTREAM) {
      counts.mainstream++;
    } else if (def.content === ContentLevel.OPEN) {
      counts.open++;
    } else if (def.content === ContentLevel.UNCENSORED) {
      counts.uncensored++;
    }
  }
  return counts;
}

/**
 * Per-tier counts of current (non-legacy) offered chat models. Matches the
 * live lists shown on /story/uncensored-ai, /story/uncensored-ai-faq and
 * /llms.txt.
 */
export function getCurrentChatModelCountsByContentLevel(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): ModelCountsByContentLevel {
  const counts: ModelCountsByContentLevel = {
    mainstream: 0,
    open: 0,
    uncensored: 0,
  };
  for (const def of offeredChatModelDefinitions(isAdmin, availability)) {
    if (def.utilities.includes(ModelUtility.LEGACY)) {
      continue;
    }
    if (def.content === ContentLevel.MAINSTREAM) {
      counts.mainstream++;
    } else if (def.content === ContentLevel.OPEN) {
      counts.open++;
    } else if (def.content === ContentLevel.UNCENSORED) {
      counts.uncensored++;
    }
  }
  return counts;
}

/**
 * Ids of the chat models a user can pick right now (same rule as
 * {@link getAvailableChatModelCount}), legacy models excluded. Used to filter
 * changelog "added" events down to models that are still current.
 */
export function getCurrentChatModelIds(
  isAdmin: boolean,
  availability: AgentEnvAvailability,
): Set<string> {
  const ids = new Set<string>();
  for (const [id, def] of Object.entries(chatModelDefinitions)) {
    if (
      isChatModelOffered(def, isAdmin, availability) &&
      !def.utilities.includes(ModelUtility.LEGACY)
    ) {
      ids.add(id);
    }
  }
  return ids;
}
