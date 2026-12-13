/**
 * Blog post: Wan 3.0 in depth. Which provider serves it here and what that
 * means for filtering, a safe storyboard turned into clips, every input on
 * this route, and real costs.
 * /[locale]/story/blog/wan-video-model-guide
 *
 * Route, tier, lengths, resolutions, aspect ratios, frames, audio and prices
 * come from the video model registry through video-facts.ts (same snapping
 * and billing math as the generator). Third-party policy facts were checked
 * on 2026-12-03 against the sources listed in SOURCES.
 */

import type { Metadata } from "next";
import { getEnvAvailability } from "next-vibe/agent/env-availability";
import { DEFAULT_VIDEO_DURATION_SECONDS } from "next-vibe/agent/video-generation/constants";
import { VideoGenModelId } from "next-vibe/agent/video-generation/models";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { formatCurrency } from "next-vibe/core/i18n/core/localization-utils";
import { metadataGenerator } from "next-vibe/core/i18n/core/metadata";
import { Div } from "next-vibe/ui/components/div";
import { AlertTriangle } from "next-vibe/ui/components/icons/AlertTriangle";
import { Film } from "next-vibe/ui/components/icons/Film";
import { Scale } from "next-vibe/ui/components/icons/Scale";
import { ShieldOff } from "next-vibe/ui/components/icons/ShieldOff";
import { Video } from "next-vibe/ui/components/icons/Video";
import { JsonLd } from "next-vibe/ui/components/json-ld";
import { ExternalLink } from "next-vibe/ui/components/link";
import { Span } from "next-vibe/ui/components/span";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "next-vibe/ui/components/table";
import type { JSX } from "react";

import { buildFaqStructuredData } from "@/_pages/_components/faq-structured-data";
import { createHref } from "@/_pages/create/_shared/create-kinds";
import { formatNumber } from "@/_pages/models/_shared/model-format";
import { listMediaFacts } from "@/_pages/models/_shared/model-media-facts";
import { configScopedTranslation } from "@/env/i18n";
import { STANDARD_MARKUP_PERCENTAGE } from "@/products/constants";
import {
  formatCreditUnitPrice,
  getCreditUnitPrice,
} from "@/products/credit-money";
import { ProductIds, productsRepository } from "@/products/platform-products";

import {
  ArticleBody,
  ArticleEnd,
  ArticleH3,
  ArticleHeader,
  ArticleLead,
  ArticleList,
  ArticleP,
  ArticleScroll,
  ArticleSection,
} from "../../_shared/article";
import {
  Callout,
  CardLink,
  Cta,
  Step,
  StepList,
} from "../../_shared/marketing";
import { requireBlogPostLocale } from "../post-locale";
import { blogPostSeoLocales } from "../posts-meta";
import { scopedTranslation } from "./i18n";
import {
  loadVideoFacts,
  pickResolution,
  priceVideoClip,
  type VideoClipCost,
  type VideoFacts,
} from "./video-facts";

export const revalidate = 3600;

const SLUG = "wan-video-model-guide";

/** Shots in the storyboard example. */
const SHOT_KEYS = ["one", "two", "three"] as const;
/** Draft length per shot in the storyboard example. */
const DRAFT_SECONDS = 5;
/** Final length per shot in the storyboard example. */
const FINAL_SECONDS = 10;
/** Final resolution in the example when the model lists it. */
const FINAL_RESOLUTION = "720p";

const SOURCES: readonly {
  key: "openrouterModel" | "openrouterTerms" | "veniceModels" | "registry";
  url: string;
}[] = [
  { key: "openrouterModel", url: "https://openrouter.ai/alibaba/wan-3.0" },
  { key: "openrouterTerms", url: "https://openrouter.ai/terms" },
  {
    key: "veniceModels",
    url: "https://api.venice.ai/api/v1/models?type=video",
  },
  {
    key: "registry",
    url: "https://github.com/techfreaque/next-vibe/blob/main/src/vibe/agent/video-generation/models.ts",
  },
];

const WORKFLOW_STEPS: readonly (
  | "write"
  | "frames"
  | "draft"
  | "final"
  | "edit"
)[] = ["write", "frames", "draft", "final", "edit"];

const FAQ_KEYS: readonly (
  | "uncensored"
  | "length"
  | "cost"
  | "image"
  | "audio"
  | "negative"
  | "older"
)[] = ["uncensored", "length", "cost", "image", "audio", "negative", "older"];

type InputKey =
  | "prompt"
  | "firstFrame"
  | "lastFrame"
  | "references"
  | "negative"
  | "duration"
  | "resolution"
  | "aspect"
  | "audio";

type InputStatus =
  | "works"
  | "notAvailable"
  | "generatorOnly"
  | "notForwarded"
  | "notCovered"
  | "alwaysOn"
  | "off";

interface Props {
  params: Promise<{ locale: CountryLanguage }>;
}

/** One resolution row of the cost table. */
export interface WanCostRow {
  resolution: string;
  creditsPerSecond: number;
  chat: VideoClipCost;
  long: VideoClipCost;
}

export interface WanGuidePageData {
  locale: CountryLanguage;
  wan: VideoFacts | null;
  costRows: WanCostRow[];
  draft: VideoClipCost | null;
  final: VideoClipCost | null;
  legacyNames: string[];
  subPrice: string;
}

export async function tanstackLoader({
  params,
}: Props): Promise<WanGuidePageData> {
  const locale = requireBlogPostLocale(SLUG, (await params).locale);
  const availability = await getEnvAvailability();
  const wan = loadVideoFacts(
    VideoGenModelId.WAN_3_0,
    availability,
    DEFAULT_VIDEO_DURATION_SECONDS,
  );
  const subscription =
    productsRepository.getProducts(locale)[ProductIds.SUBSCRIPTION];
  const legacyNames = listMediaFacts(availability)
    .filter(
      (f) => f.type === "video" && f.isLegacy && f.name.startsWith("Wan "),
    )
    .map((f) => f.name);
  return {
    locale,
    wan,
    costRows:
      wan === null
        ? []
        : wan.rates.map((rate) => ({
            resolution: rate.resolution,
            creditsPerSecond: rate.creditsPerSecond,
            chat: priceVideoClip(
              wan,
              DEFAULT_VIDEO_DURATION_SECONDS,
              rate.resolution,
              locale,
            ),
            long: priceVideoClip(wan, wan.maxSeconds, rate.resolution, locale),
          })),
    draft:
      wan === null
        ? null
        : priceVideoClip(wan, DRAFT_SECONDS, wan.lowRes, locale),
    final:
      wan === null
        ? null
        : priceVideoClip(
            wan,
            FINAL_SECONDS,
            pickResolution(wan, FINAL_RESOLUTION),
            locale,
          ),
    legacyNames,
    subPrice: formatCurrency(subscription.price, subscription.currency, locale),
  };
}

export const generateMetadata = async ({
  params,
}: Props): Promise<Metadata> => {
  const locale = requireBlogPostLocale(SLUG, (await params).locale);
  const { t } = scopedTranslation.scopedT(locale);
  const { t: configT } = configScopedTranslation.scopedT(locale);
  const appName = configT("appName");
  return metadataGenerator(locale, {
    path: `story/blog/${SLUG}`,
    seoLocales: blogPostSeoLocales(SLUG),
    title: t("meta.title", { appName }),
    category: t("meta.category"),
    description: t("meta.description", { appName }),
    imageAlt: t("meta.imageAlt", { appName }),
    keywords: [t("meta.keywords", { appName })],
  });
};

const LINK_CLASS =
  "font-medium text-primary underline-offset-4 hover:underline";

function sourceHost(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

function inputStatus(key: InputKey, wan: VideoFacts | null): InputStatus {
  switch (key) {
    case "prompt":
      return "works";
    case "firstFrame":
      return wan?.firstFrame === true ? "works" : "notAvailable";
    case "lastFrame":
      return wan?.lastFrame === true ? "works" : "notAvailable";
    case "references":
      return "notCovered";
    case "negative":
      return wan?.negativePrompt === true ? "works" : "notForwarded";
    case "duration":
    case "resolution":
    case "aspect":
      return "generatorOnly";
    case "audio":
      return wan?.audio === true ? "alwaysOn" : "off";
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

const INPUT_KEYS: readonly InputKey[] = [
  "prompt",
  "firstFrame",
  "lastFrame",
  "references",
  "negative",
  "duration",
  "resolution",
  "aspect",
  "audio",
];

export function TanstackPage({
  locale,
  wan,
  costRows,
  draft,
  final,
  legacyNames,
  subPrice,
}: WanGuidePageData): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const { t: configT } = configScopedTranslation.scopedT(locale);
  const appName = configT("appName");
  const back = { href: `/${locale}/story/blog`, label: t("hero.backToBlog") };
  const num = (value: number): string => formatNumber(value, locale);
  const { amount, currency } = getCreditUnitPrice(locale);
  const money = (credits: number): string =>
    formatCurrency(credits * amount, currency, locale);

  const shots = SHOT_KEYS.length;
  const draftTotal = (draft?.credits ?? 0) * shots;
  const finalTotal = (final?.credits ?? 0) * shots;
  const lowRow = costRows[0];
  const highRow = costRows.at(-1);
  const stats = {
    appName,
    provider: wan?.provider ?? "",
    minSeconds: wan?.minSeconds ?? 0,
    maxSeconds: wan?.maxSeconds ?? 0,
    chatSeconds: wan?.chatSeconds ?? DEFAULT_VIDEO_DURATION_SECONDS,
    resolutions: wan?.resolutions.join(", ") ?? "",
    aspects: wan?.aspectRatios.join(", ") ?? "",
    lowRes: wan?.lowRes ?? "",
    highRes: wan?.highRes ?? "",
    lowRate: num(lowRow?.creditsPerSecond ?? 0),
    highRate: num(highRow?.creditsPerSecond ?? 0),
    chatLowCredits: num(lowRow?.chat.credits ?? 0),
    chatLowPrice: lowRow?.chat.price ?? "",
    draftSeconds: draft?.seconds ?? DRAFT_SECONDS,
    draftTotal: num(draftTotal),
    draftTotalPrice: money(draftTotal),
    finalSeconds: final?.seconds ?? FINAL_SECONDS,
    finalRes: final?.resolution ?? "",
    finalTotal: num(finalTotal),
    finalTotalPrice: money(finalTotal),
    markup: Math.round(STANDARD_MARKUP_PERCENTAGE * 100),
    creditValue: formatCreditUnitPrice(locale),
    legacyNames: legacyNames.join(", "),
    subPrice,
  };
  const generatorHref = createHref(locale, "video", VideoGenModelId.WAN_3_0);
  const faq = FAQ_KEYS.filter(
    (key) => key !== "older" || legacyNames.length > 0,
  ).map((key) => ({
    key,
    question: t(`faq.${key}.q`, stats),
    answer: t(`faq.${key}.a`, stats),
  }));

  return (
    <Div className="min-h-screen bg-background">
      <ArticleHeader
        back={back}
        category={t("hero.category")}
        readTime={t("hero.readTime")}
        post={{ slug: SLUG, locale }}
        title={t("hero.title")}
        subtitle={t("hero.subtitle")}
      />

      <ArticleBody>
        <Div className="flex flex-col gap-5">
          {wan === null ? (
            <Callout icon={AlertTriangle} tone="warning">
              {t("intro.unavailable")}
            </Callout>
          ) : (
            <ArticleLead>{t("intro.lead", stats)}</ArticleLead>
          )}
          <ArticleP>{t("intro.p2", stats)}</ArticleP>
        </Div>

        <ArticleSection
          id="policy"
          title={t("policy.title")}
          intro={t("policy.intro")}
        >
          <ArticleList
            items={[
              ...(wan === null ? [] : [t("policy.ours", stats)]),
              t("policy.openrouter"),
              t("policy.venice", stats),
            ]}
          />
          <Callout icon={Scale} tone="neutral">
            {t("policy.takeaway")}
          </Callout>
          <ArticleP>{t("policy.uncensoredHere", stats)}</ArticleP>
          <CardLink
            href={`/${locale}/story/blog/lustify-v8-image-guide`}
            label={t("policy.lustifyLink")}
          />
        </ArticleSection>

        {wan !== null && (
          <ArticleSection
            id="inputs"
            title={t("inputs.title")}
            intro={t("inputs.intro")}
          >
            <ArticleScroll>
              <Div className="overflow-hidden rounded-xl border border-border bg-card">
                <Table className="min-w-[36rem]">
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      {(["colInput", "colStatus", "colNote"] as const).map(
                        (col) => (
                          <TableHead
                            key={col}
                            className="text-xs font-semibold uppercase tracking-wide"
                          >
                            {t(`inputs.${col}`)}
                          </TableHead>
                        ),
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {INPUT_KEYS.map((key) => (
                      <TableRow key={key}>
                        <TableCell className="align-top font-medium text-foreground">
                          {t(`inputs.rows.${key}.name`)}
                        </TableCell>
                        <TableCell className="align-top text-sm text-muted-foreground">
                          {t(`inputs.status.${inputStatus(key, wan)}`)}
                        </TableCell>
                        <TableCell className="align-top text-sm text-muted-foreground">
                          {t(`inputs.rows.${key}.note`, stats)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Div>
            </ArticleScroll>
          </ArticleSection>
        )}

        <ArticleSection
          id="workflow"
          title={t("workflow.title")}
          intro={t("workflow.intro")}
        >
          <Callout icon={Film} tone="neutral">
            <Span className="block text-sm font-semibold">
              {t("workflow.storyboardLabel")}
            </Span>
            {SHOT_KEYS.map((shot) => (
              <Span key={shot} className="mt-1 block text-sm">
                {t(`workflow.shots.${shot}`)}
              </Span>
            ))}
          </Callout>
          <StepList>
            {WORKFLOW_STEPS.filter(
              (step) => wan !== null || (step !== "draft" && step !== "final"),
            ).map((step, index) => (
              <Step
                key={step}
                number={index + 1}
                title={t(`workflow.steps.${step}.title`)}
                description={t(`workflow.steps.${step}.body`, stats)}
              />
            ))}
          </StepList>
          {wan !== null && (
            <CardLink
              href={generatorHref}
              label={t("workflow.generatorLink")}
            />
          )}
        </ArticleSection>

        {costRows.length > 0 && (
          <ArticleSection
            id="cost"
            title={t("cost.title")}
            intro={t("cost.intro", stats)}
          >
            <ArticleScroll>
              <Div className="overflow-hidden rounded-xl border border-border bg-card">
                <Table className="min-w-[32rem]">
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      {(
                        [
                          "colResolution",
                          "colRate",
                          "colChat",
                          "colLong",
                        ] as const
                      ).map((col) => (
                        <TableHead
                          key={col}
                          className="text-xs font-semibold uppercase tracking-wide"
                        >
                          {t(`cost.${col}`, stats)}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {costRows.map((row) => (
                      <TableRow key={row.resolution || "default"}>
                        <TableCell className="align-top font-medium text-foreground">
                          {row.resolution || t("cost.defaultResolution")}
                        </TableCell>
                        <TableCell className="align-top text-sm tabular-nums text-foreground">
                          {num(row.creditsPerSecond)}
                        </TableCell>
                        <TableCell className="align-top text-sm tabular-nums text-foreground">
                          {row.chat.price}
                          <Span className="block text-xs text-muted-foreground">
                            {num(row.chat.credits)}
                          </Span>
                        </TableCell>
                        <TableCell className="align-top text-sm tabular-nums text-foreground">
                          {row.long.price}
                          <Span className="block text-xs text-muted-foreground">
                            {num(row.long.credits)}
                          </Span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Div>
            </ArticleScroll>
            <ArticleList
              items={[
                t("cost.reported"),
                t("cost.failed"),
                t("cost.plans", stats),
              ]}
            />
            <CardLink
              href={`/${locale}/subscription/overview`}
              label={t("cost.pricingLink")}
            />
          </ArticleSection>
        )}

        <ArticleSection
          id="decide"
          title={t("decide.title")}
          intro={t("decide.intro")}
        >
          {wan !== null && <ArticleP>{t("decide.use", stats)}</ArticleP>}
          <ArticleP>{t("decide.compare")}</ArticleP>
          <Div className="flex flex-col">
            <CardLink
              href={`/${locale}/story/blog/seedance-vs-wan`}
              label={t("decide.compareLink")}
            />
            <CardLink
              href={`/${locale}/story/blog/ai-video-generators-compared`}
              label={t("decide.allLink")}
            />
          </Div>
        </ArticleSection>

        <ArticleSection
          id="limits"
          title={t("limits.title")}
          intro={t("limits.intro")}
        >
          <ArticleList
            items={[
              t("limits.filter"),
              t("limits.chat"),
              t("limits.time"),
              t("limits.references"),
              ...(legacyNames.length > 0 ? [t("limits.legacy", stats)] : []),
              t("limits.stitch"),
            ]}
          />
          <Callout icon={ShieldOff} tone="warning">
            {t("limits.callout", stats)}
          </Callout>
        </ArticleSection>

        <ArticleSection id="faq" title={t("faq.title")}>
          <JsonLd
            id="faq-structured-data"
            data={buildFaqStructuredData(
              faq.map(({ question, answer }) => ({ question, answer })),
            )}
          />
          {faq.map(({ key, question, answer }) => (
            <Div key={key} className="flex flex-col gap-2">
              <ArticleH3>{question}</ArticleH3>
              <ArticleP>{answer}</ArticleP>
            </Div>
          ))}
          <Div className="flex flex-col">
            <CardLink
              href={`/${locale}/story/blog/uncensored-ai-image-generator`}
              label={t("faq.imageLink")}
            />
            <CardLink
              href={`/${locale}/story/uncensored-ai-faq`}
              label={t("faq.faqLink")}
            />
          </Div>
        </ArticleSection>

        <ArticleSection
          id="sources"
          title={t("sources.title")}
          intro={t("sources.intro")}
        >
          <ArticleList
            items={SOURCES.map((source) => (
              <Span key={source.key}>
                {t(`sources.items.${source.key}`)}{" "}
                <ExternalLink
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className={LINK_CLASS}
                >
                  {sourceHost(source.url)}
                </ExternalLink>
              </Span>
            ))}
          />
        </ArticleSection>

        <ArticleEnd
          post={{ slug: SLUG, locale }}
          back={back}
          title={t("cta.title")}
          subtitle={t("cta.subtitle", stats)}
          actions={
            <>
              <Cta
                href={generatorHref}
                label={t("cta.generate")}
                icon={Video}
              />
              <Cta
                href={`/${locale}/story/blog/seedance-vs-wan`}
                label={t("cta.compare")}
                icon={Scale}
                variant="secondary"
              />
            </>
          }
        />
      </ArticleBody>
    </Div>
  );
}

export default async function WanGuidePostPage({
  params,
}: Props): Promise<JSX.Element> {
  const data = await tanstackLoader({ params });
  return <TanstackPage {...data} />;
}
