import type { Metadata } from "next";
import { metadataGenerator } from "next-vibe/core/i18n/core/metadata";
import { Div } from "next-vibe/ui/components/div";
import { Image } from "next-vibe/ui/components/icons/Image";
import { MessageSquare } from "next-vibe/ui/components/icons/MessageSquare";
import { Video } from "next-vibe/ui/components/icons/Video";
import { JsonLd } from "next-vibe/ui/components/json-ld";
import type { JSX } from "react";

import { buildFaqStructuredData } from "@/_pages/_components/faq-structured-data";
import { formatNumber } from "@/_pages/models/_shared/model-format";

import {
  ArticleBody,
  ArticleEnd,
  ArticleH3,
  ArticleHeader,
  ArticleLead,
  ArticleP,
  ArticleSection,
} from "../../_shared/article";
import { CardLink, Cta, Step, StepList } from "../../_shared/marketing";
import {
  CHAT_PICKS,
  subjectModelName,
  USE_CASE_SLUGS,
  type UseCase,
} from "./catalog";
import { buildUseCaseParams, getUseCaseSummary } from "./copy";
import { scopedTranslation } from "./i18n";
import type { UseCasePageData, UseCaseProps } from "./loader";

const STEPS = ["prepare", "prompt", "check"] as const;
const MODEL_ICONS = { chat: MessageSquare, image: Image, video: Video };

export async function buildUseCaseMetadata(
  subject: UseCase,
  { params }: UseCaseProps,
): Promise<Metadata> {
  const { locale } = await params;
  const { title, excerpt, category } = getUseCaseSummary(subject, locale);
  return metadataGenerator(locale, {
    path: `story/blog/${USE_CASE_SLUGS[subject]}`,
    title,
    description: excerpt,
    category,
    imageAlt: title,
    keywords: [],
  });
}

export function UseCaseArticle({
  subject,
  locale,
  models,
  promptModel,
}: UseCasePageData & { subject: UseCase }): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const { title, excerpt, category, readTime } = getUseCaseSummary(
    subject,
    locale,
  );
  const post = { slug: USE_CASE_SLUGS[subject], locale };
  const back = { href: `/${locale}/story/blog`, label: t("common.back") };
  const primary = models[0];
  const liveChat =
    subject === "coding" || subject === "text" ? primary : undefined;
  const params = {
    ...buildUseCaseParams(subject, locale),
    model: liveChat?.name ?? subjectModelName(subject),
    modelId: liveChat?.id ?? CHAT_PICKS[subject][0],
  };
  const question = t(`posts.${subject}.question`, params);
  const answer = t(`posts.${subject}.answer`, params);

  return (
    <Div className="min-h-screen bg-background">
      <ArticleHeader
        back={back}
        post={post}
        title={title}
        subtitle={excerpt}
        category={category}
        readTime={readTime}
      />
      <ArticleBody>
        <ArticleLead>{t(`posts.${subject}.lead`, params)}</ArticleLead>

        {models.length > 0 && (
          <ArticleSection
            id="models"
            title={t("common.modelsTitle", {
              count: formatNumber(models.length, locale),
            })}
          >
            <Div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {models.map((model) => (
                <Div
                  key={model.id}
                  className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4"
                >
                  <ArticleH3>{model.name}</ArticleH3>
                  <ArticleP>{model.tier}</ArticleP>
                  {model.price !== null && (
                    <ArticleP>
                      {t(`common.price.${model.kind}`, { price: model.price })}
                    </ArticleP>
                  )}
                  <CardLink
                    href={model.href}
                    label={t(`common.action.${model.kind}`, {
                      model: model.name,
                    })}
                  />
                </Div>
              ))}
            </Div>
          </ArticleSection>
        )}

        <ArticleSection
          id="workflow"
          title={t(`posts.${subject}.workflowTitle`)}
        >
          <StepList>
            {STEPS.map((step, index) => (
              <Step
                key={step}
                number={index + 1}
                title={t(`common.step.${step}`)}
                description={t(`posts.${subject}.${step}`, params)}
              />
            ))}
          </StepList>
        </ArticleSection>

        <ArticleSection id="faq" title={question}>
          <JsonLd
            id="faq-structured-data"
            data={buildFaqStructuredData([{ question, answer }])}
          />
          <ArticleP>{answer}</ArticleP>
          <CardLink
            href={`/${locale}/story/blog/best-uncensored-llm`}
            label={t("common.bestLink")}
          />
        </ArticleSection>

        <ArticleEnd
          back={back}
          post={post}
          title={t("common.tryTitle")}
          actions={
            <>
              {primary !== undefined && (
                <Cta
                  href={primary.href}
                  icon={MODEL_ICONS[primary.kind]}
                  label={t(`common.action.${primary.kind}`, {
                    model: primary.name,
                  })}
                />
              )}
              {subject === "assistant" && (
                <Cta
                  href={`/${locale}/skills`}
                  icon={MessageSquare}
                  label={t("common.browseSkills")}
                  variant="secondary"
                />
              )}
              {promptModel !== undefined && (
                <Cta
                  href={promptModel.href}
                  icon={MessageSquare}
                  label={t("common.draftPrompt", { model: promptModel.name })}
                  variant="secondary"
                />
              )}
              {primary === undefined && promptModel === undefined && (
                <Cta
                  href={`/${locale}/models`}
                  icon={MessageSquare}
                  label={t("common.browseModels")}
                />
              )}
            </>
          }
        />
      </ArticleBody>
    </Div>
  );
}
