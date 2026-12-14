/**
 * Blog post: Venice Uncensored 1.2. Which model ID to use where, what the
 * model can and cannot do, when the Role Play variant is the better pick and
 * a reproducible chat-to-API workflow.
 * /[locale]/story/blog/venice-uncensored-1-2-guide
 *
 * Our IDs, context, strengths, tool support and prices come from the model
 * registry (loadModelRowsByIds). The Venice API IDs come from the registry's
 * Venice routes. Venice's own published figures (max output, date added,
 * linked open weights) are cited in the sources list, checked SOURCES_CHECKED.
 */

import type { Metadata } from "next";
import {
  chatModelDefinitions,
  ChatModelId,
} from "next-vibe/agent/ai-stream/models";
import { ApiProvider } from "next-vibe/agent/models/models";
import { coreClientEnv as envClient } from "next-vibe/core/env-client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { metadataGenerator } from "next-vibe/core/i18n/core/metadata";
import { Div } from "next-vibe/ui/components/div";
import { MessageSquare } from "next-vibe/ui/components/icons/MessageSquare";
import { Scale } from "next-vibe/ui/components/icons/Scale";
import { ShieldOff } from "next-vibe/ui/components/icons/ShieldOff";
import { Tag } from "next-vibe/ui/components/icons/Tag";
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
import { chatHref } from "@/_pages/models/_shared/model-format";
import {
  API_KEY_PLACEHOLDER,
  buildPublicApiBaseUrl,
} from "@/api-keys/coding-tools";
import { API_DOCS_PATH } from "@/api-keys/constants";
import { configScopedTranslation } from "@/env/i18n";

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
  InlineCode,
} from "../../_shared/article";
import { ArticleCode } from "../../_shared/article-code";
import {
  Callout,
  CardLink,
  Cta,
  Step,
  StepList,
} from "../../_shared/marketing";
import {
  formatCompareDate,
  LINK_CLASS,
} from "../../compare/_shared/compare-data";
import type { UsParams } from "../../compare/_shared/us-facts";
import { requireBlogPostLocale } from "../post-locale";
import { blogPostSeoLocales } from "../posts-meta";
import {
  type ComparePair,
  pickRow,
  UncensoredModelTable,
  type UncensoredRow,
} from "../uncensored-rows";
import { loadComparePairs, loadModelRowsByIds } from "../uncensored-rows-data";
import { scopedTranslation } from "./i18n";

export const revalidate = 3600;

const SLUG = "venice-uncensored-1-2-guide";

/** Day the primary sources below were last read. */
const SOURCES_CHECKED = "2026-12-03";

/** Primary sources, in the order the post uses them. */
const SOURCES = [
  { key: "veniceList", url: "https://docs.venice.ai/models/text" },
  {
    key: "veniceModel",
    url: "https://docs.venice.ai/models/venice-uncensored-1-2",
  },
  {
    key: "dolphin",
    url: "https://huggingface.co/cognitivecomputations/Dolphin-Mistral-24B-Venice-Edition",
  },
] as const;

interface Props {
  params: Promise<{ locale: CountryLanguage }>;
}

const GENERAL_ID = ChatModelId.VENICE_UNCENSORED;
const ROLEPLAY_ID = ChatModelId.VENICE_UNCENSORED_ROLEPLAY;

/** The model, its Role Play sibling, then the step up for code and analysis. */
const MODEL_IDS: readonly ChatModelId[] = [
  GENERAL_ID,
  ROLEPLAY_ID,
  ChatModelId.GLM_5_3_FLASH_UNCENSORED,
];

const PAIRS: readonly (readonly [ChatModelId, ChatModelId])[] = [
  [GENERAL_ID, ROLEPLAY_ID],
  [GENERAL_ID, ChatModelId.GLM_5_3_FLASH_UNCENSORED],
];

const FAQ_KEYS: readonly (
  | "what"
  | "id"
  | "base"
  | "roleplay"
  | "api"
  | "free"
)[] = ["what", "id", "base", "roleplay", "api", "free"];

/** The model ID Venice's own API expects for a model, from our Venice route. */
function veniceApiId(id: ChatModelId): string | null {
  const route = chatModelDefinitions[id].providers.find(
    (provider) => provider.apiProvider === ApiProvider.VENICE_AI,
  );
  return route?.providerModel ?? null;
}

interface IdRow {
  key: "general" | "roleplay";
  veniceId: string | null;
  ourId: string | null;
}

export interface VeniceUncensoredGuideData {
  locale: CountryLanguage;
  us: UsParams;
  rows: UncensoredRow[];
  pairs: ComparePair[];
  ids: IdRow[];
  baseUrl: string;
  /** Chat link with the model preselected and the example prompt filled in. */
  promptHref: string | null;
}

export async function tanstackLoader({
  params,
}: Props): Promise<VeniceUncensoredGuideData> {
  const locale = requireBlogPostLocale(SLUG, (await params).locale);
  const { t } = scopedTranslation.scopedT(locale);
  const { loadUsFacts, usParams } =
    await import("../../compare/_shared/us-facts");
  const [facts, rows, pairs] = await Promise.all([
    loadUsFacts(locale),
    loadModelRowsByIds(MODEL_IDS, locale),
    loadComparePairs(PAIRS),
  ]);
  const general = pickRow(rows, [GENERAL_ID]);
  const roleplay = pickRow(rows, [ROLEPLAY_ID]);
  return {
    locale,
    us: usParams(facts),
    rows,
    pairs,
    ids: [
      {
        key: "general",
        veniceId: veniceApiId(GENERAL_ID),
        ourId: general?.id ?? null,
      },
      {
        key: "roleplay",
        veniceId: veniceApiId(ROLEPLAY_ID),
        ourId: roleplay?.id ?? null,
      },
    ],
    baseUrl: buildPublicApiBaseUrl(envClient.NEXT_PUBLIC_APP_URL, locale),
    promptHref:
      general === undefined
        ? null
        : chatHref(
            locale,
            { id: GENERAL_ID, slug: general.slug, name: general.name },
            t("workflow.prompt"),
          ),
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

function curlSample(baseUrl: string, model: string, prompt: string): string {
  return `curl ${baseUrl}/chat/completions \\
  -H "Authorization: Bearer ${API_KEY_PLACEHOLDER}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${model}",
    "messages": [
      { "role": "user", "content": ${JSON.stringify(prompt)} }
    ]
  }'`;
}

export function TanstackPage({
  locale,
  us,
  rows,
  pairs,
  ids,
  baseUrl,
  promptHref,
}: VeniceUncensoredGuideData): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const back = { href: `/${locale}/story/blog`, label: t("hero.backToBlog") };
  const general = pickRow(rows, [GENERAL_ID]);
  const roleplay = pickRow(rows, [ROLEPLAY_ID]);
  const stepUp = pickRow(rows, [ChatModelId.GLM_5_3_FLASH_UNCENSORED]);
  const prompt = t("workflow.prompt");
  const stats = {
    ...us,
    generalName: general?.name ?? "",
    generalId: general?.id ?? "",
    generalPrice: general?.messagePrice ?? "",
    roleplayName: roleplay?.name ?? "",
    roleplayId: roleplay?.id ?? "",
    roleplayPrice: roleplay?.messagePrice ?? "",
    stepUpName: stepUp?.name ?? "",
    checked: formatCompareDate(SOURCES_CHECKED, locale),
  };
  const faq = FAQ_KEYS.map((key) => ({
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
        subtitle={t("hero.subtitle", stats)}
      />

      <ArticleBody>
        <Div className="flex flex-col gap-5">
          <ArticleLead>{t("intro.lead")}</ArticleLead>
          <ArticleP>{t("intro.p2", stats)}</ArticleP>
        </Div>

        <ArticleSection id="ids" title={t("ids.title")} intro={t("ids.intro")}>
          <ArticleScroll>
            <Div className="overflow-hidden rounded-xl border border-border bg-card">
              <Table className="min-w-[32rem]">
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50">
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      {t("ids.colModel")}
                    </TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      {t("ids.colVenice")}
                    </TableHead>
                    <TableHead className="text-xs font-semibold uppercase tracking-wide">
                      {t("ids.colOurs", stats)}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ids.map((row) => (
                    <TableRow key={row.key}>
                      <TableCell className="align-top font-medium">
                        {t(`ids.${row.key}`)}
                      </TableCell>
                      <TableCell className="align-top text-sm">
                        {row.veniceId === null ? (
                          t("ids.none")
                        ) : (
                          <InlineCode>{row.veniceId}</InlineCode>
                        )}
                      </TableCell>
                      <TableCell className="align-top text-sm">
                        {row.ourId === null ? (
                          t("ids.none")
                        ) : (
                          <InlineCode>{row.ourId}</InlineCode>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Div>
          </ArticleScroll>
          <ArticleP>{t("ids.why", stats)}</ArticleP>
          <Callout icon={Tag} tone="neutral">
            {t("ids.callout")}
          </Callout>
        </ArticleSection>

        {rows.length > 0 && (
          <ArticleSection
            id="specs"
            title={t("specs.title")}
            intro={t("specs.intro")}
          >
            <UncensoredModelTable
              rows={rows}
              columns={[
                "apiId",
                "context",
                "strengths",
                "tools",
                "price",
                "chat",
              ]}
              locale={locale}
              labels={{
                model: t("specs.colModel"),
                apiId: t("specs.colId"),
                context: t("specs.colContext"),
                strengths: t("specs.colStrengths"),
                tools: t("specs.colTools"),
                price: t("specs.colPrice"),
                chat: t("specs.colChat"),
                chatLink: (name) => t("specs.chatLink", { model: name }),
                yes: t("specs.yes"),
                no: t("specs.no"),
              }}
            />
            <ArticleP>{t("specs.footnote", stats)}</ArticleP>
            <ArticleH3>{t("specs.veniceTitle")}</ArticleH3>
            <ArticleList
              items={[
                t("specs.output"),
                t("specs.added"),
                t("specs.weights"),
                t("specs.inputs", stats),
              ]}
            />
          </ArticleSection>
        )}

        <ArticleSection
          id="choose"
          title={t("choose.title")}
          intro={t("choose.intro")}
        >
          <ArticleList
            items={[
              t("choose.general", stats),
              t("choose.roleplay", stats),
              t("choose.length", stats),
              t("choose.code", stats),
            ]}
          />
          <CardLink
            href={`/${locale}/story/blog/ai-roleplay-without-filter`}
            label={t("choose.roleplayLink")}
          />
        </ArticleSection>

        {general !== undefined && (
          <ArticleSection
            id="workflow"
            title={t("workflow.title")}
            intro={t("workflow.intro")}
          >
            <StepList>
              <Step
                number={1}
                title={t("workflow.step1Title")}
                description={t("workflow.step1", stats)}
              >
                {promptHref !== null && (
                  <CardLink
                    href={promptHref}
                    label={t("workflow.openChat", stats)}
                  />
                )}
              </Step>
              <Step
                number={2}
                title={t("workflow.step2Title")}
                description={t("workflow.step2")}
              >
                <ArticleCode
                  code={prompt}
                  language="text"
                  filename="prompt.txt"
                />
              </Step>
              <Step
                number={3}
                title={t("workflow.step3Title")}
                description={t("workflow.step3", stats)}
              />
              <Step
                number={4}
                title={t("workflow.step4Title")}
                description={t("workflow.step4", stats)}
              >
                <ArticleCode
                  code={curlSample(baseUrl, general.id, prompt)}
                  language="bash"
                  filename="venice-uncensored.sh"
                />
                <CardLink
                  href={`/${locale}/${API_DOCS_PATH}`}
                  label={t("workflow.docsLink")}
                />
              </Step>
            </StepList>
            <ArticleP>{t("workflow.note")}</ArticleP>
          </ArticleSection>
        )}

        {pairs.length > 0 && (
          <ArticleSection
            id="compare"
            title={t("compare.title")}
            intro={t("compare.intro")}
          >
            <Div className="flex flex-col">
              {pairs.map((pair) => (
                <CardLink
                  key={`${pair.a.slug}-${pair.b.slug}`}
                  href={`/${locale}${pair.path}`}
                  label={t("compare.link", { a: pair.a.name, b: pair.b.name })}
                />
              ))}
            </Div>
          </ArticleSection>
        )}

        <ArticleSection
          id="limits"
          title={t("limits.title")}
          intro={t("limits.intro")}
        >
          <ArticleList
            items={[
              t("limits.output"),
              t("limits.code"),
              t("limits.random"),
              t("limits.facts"),
            ]}
          />
          <Callout icon={ShieldOff} tone="neutral">
            {t("limits.callout")}
          </Callout>
        </ArticleSection>

        <ArticleSection id="faq" title={t("faq.title")}>
          <JsonLd id="faq-structured-data" data={buildFaqStructuredData(faq)} />
          {faq.map(({ key, question, answer }) => (
            <Div key={key} className="flex flex-col gap-2">
              <ArticleH3>{question}</ArticleH3>
              <ArticleP>{answer}</ArticleP>
            </Div>
          ))}
          <Div className="flex flex-col">
            <CardLink
              href={`/${locale}/story/blog/abliterated-vs-uncensored-models`}
              label={t("faq.explainerLink")}
            />
            <CardLink
              href={`/${locale}/story/blog/venice-ai-alternatives`}
              label={t("faq.veniceAltLink")}
            />
            <CardLink
              href={`/${locale}/story/refusal-index`}
              label={t("faq.refusalLink")}
            />
          </Div>
        </ArticleSection>

        <ArticleSection
          id="sources"
          title={t("sources.title")}
          intro={t("sources.intro", stats)}
        >
          <ArticleList
            items={SOURCES.map((source) => (
              <Span key={source.url} className="text-sm">
                <ExternalLink
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className={LINK_CLASS}
                >
                  {t(`sources.${source.key}`)}
                </ExternalLink>
                <Span className="block break-all text-xs text-muted-foreground">
                  {source.url}
                </Span>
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
                href={promptHref ?? `/${locale}/threads/incognito/new`}
                label={t("cta.start")}
                icon={MessageSquare}
              />
              <Cta
                href={`/${locale}/models`}
                label={t("cta.models")}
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

export default async function VeniceUncensoredGuidePage({
  params,
}: Props): Promise<JSX.Element> {
  const data = await tanstackLoader({ params });
  return <TanstackPage {...data} />;
}
