import { getEnvAvailability } from "next-vibe/agent/env-availability";
import { isUncensoredContent } from "next-vibe/agent/models/uncensored-consent/constants";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";

import { formatMoney, tierName } from "@/_pages/models/_shared/model-format";
import {
  createPageHref,
  listMediaFacts,
} from "@/_pages/models/_shared/model-media-facts";

import { loadModelRowsByIds } from "../uncensored-rows-data";
import { CHAT_PICKS, MEDIA_PICKS, type UseCase } from "./catalog";

export interface UseCaseProps {
  params: Promise<{ locale: CountryLanguage }>;
}

interface UseCaseModel {
  id: string;
  name: string;
  tier: string;
  href: string;
  price: string | null;
  kind: "chat" | "image" | "video";
}

export interface UseCasePageData {
  locale: CountryLanguage;
  models: UseCaseModel[];
  promptModel: UseCaseModel | undefined;
}

export async function loadUseCasePage(
  subject: UseCase,
  { params }: UseCaseProps,
): Promise<UseCasePageData> {
  const { locale } = await params;
  const rows = await loadModelRowsByIds(CHAT_PICKS[subject], locale);
  const chatModels = rows
    .filter(
      (row) => subject !== "coding" || (row.supportsTools && row.apiCallable),
    )
    .map((row): UseCaseModel => ({
      id: row.id,
      name: row.name,
      tier: row.tier,
      href: row.chatHref,
      price: row.messagePrice,
      kind: "chat",
    }));
  if (
    subject !== "image" &&
    subject !== "seedream55" &&
    subject !== "video" &&
    subject !== "videoGen"
  ) {
    return { locale, models: chatModels, promptModel: undefined };
  }

  const facts = listMediaFacts(await getEnvAvailability());
  const mediaKind =
    subject === "image" || subject === "seedream55" ? "image" : "video";
  const models = MEDIA_PICKS[subject].flatMap((id): UseCaseModel[] => {
    const model = facts.find((fact) => fact.modelId === id && !fact.isLegacy);
    if (
      model === undefined ||
      (subject === "video" && !isUncensoredContent(model.content))
    ) {
      return [];
    }
    return [
      {
        id,
        name: model.name,
        tier: tierName(model.content, locale),
        href: createPageHref(locale, model),
        price:
          model.price === null
            ? null
            : formatMoney(model.price.credits, locale),
        kind: mediaKind,
      },
    ];
  });
  return { locale, models, promptModel: chatModels[0] };
}
