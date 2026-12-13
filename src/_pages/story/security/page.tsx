import type { Metadata } from "next";
import { coreClientEnv as envClient } from "next-vibe/core/env-client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { metadataGenerator } from "next-vibe/core/i18n/core/metadata";
import { Div } from "next-vibe/ui/components/div";
import { Shield } from "next-vibe/ui/components/icons/Shield";
import { JsonLd } from "next-vibe/ui/components/json-ld";
import { ExternalLink, Link } from "next-vibe/ui/components/link";
import { Strong } from "next-vibe/ui/components/strong";
import { P } from "next-vibe/ui/components/typography";
import type { JSX } from "react";

import { buildBreadcrumbList } from "@/_pages/_components/structured-data";
import { contactClientRepository } from "@/contact/repository-client";
import { GITHUB_REPO_URL } from "@/env/constants";
import { configScopedTranslation } from "@/env/i18n";

import { LegalCard, LegalDocument, LegalList, LegalP } from "../_shared/legal";
import { PrintButton } from "../_shared/print-button";
import { scopedTranslation } from "./i18n";

interface Props {
  params: Promise<{ locale: CountryLanguage }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const { t } = scopedTranslation.scopedT(locale);
  const { t: configT } = configScopedTranslation.scopedT(locale);
  const appName = configT("appName");

  return metadataGenerator(locale, {
    path: "story/security",
    title: t("meta.title", { appName }),
    description: t("meta.description", { appName }),
    image: `${envClient.NEXT_PUBLIC_APP_URL}/images/privacy-hero.jpg`,
    category: t("meta.category"),
    imageAlt: t("meta.imageAlt", { appName }),
    keywords: [t("meta.keywords", { appName })],
    additionalMetadata: {
      openGraph: {
        title: t("meta.title", { appName }),
        description: t("meta.description", { appName }),
        url: `${envClient.NEXT_PUBLIC_APP_URL}/${locale}/story/security`,
        type: "website",
      },
      twitter: {
        card: "summary_large_image",
        title: t("meta.title", { appName }),
        description: t("meta.description", { appName }),
      },
    },
  });
}

export interface SecurityPageData {
  locale: CountryLanguage;
  supportEmail: string;
}

export async function tanstackLoader({
  params,
}: Props): Promise<SecurityPageData> {
  const { locale } = await params;
  const supportEmail = contactClientRepository.getSupportEmail(locale);
  return { locale, supportEmail };
}

export function TanstackPage({
  locale,
  supportEmail,
}: SecurityPageData): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const { t: configT } = configScopedTranslation.scopedT(locale);
  const appName = configT("appName");
  const linkClass =
    "font-medium text-primary underline-offset-4 hover:underline";

  return (
    <>
      <JsonLd
        id="security-breadcrumbs"
        data={{
          "@context": "https://schema.org",
          ...buildBreadcrumbList(locale, [
            { name: t("breadcrumb"), path: "/story/security" },
          ]),
        }}
      />
      <LegalDocument
        eyebrow={t("meta.category")}
        eyebrowIcon={Shield}
        title={t("title")}
        lastUpdated={t("lastUpdated")}
        tocLabel={t("onThisPage")}
        actions={
          <PrintButton
            label={t("printButton")}
            ariaLabel={t("printAriaLabel")}
          />
        }
        intro={
          <>
            <LegalP>{t("introduction", { appName })}</LegalP>
            <LegalCard>
              <Strong>{t("summary.title")}</Strong>
              <P className="mt-2">{t("summary.body", { appName })}</P>
            </LegalCard>
          </>
        }
        sections={[
          {
            id: "where-data-lives",
            title: t("sections.location.title"),
            content: (
              <>
                <LegalP>{t("sections.location.intro")}</LegalP>
                <LegalList
                  items={[
                    t("sections.location.items.servers"),
                    t("sections.location.items.backups"),
                    t("sections.location.items.email"),
                    t("sections.location.items.incognito"),
                    t("sections.location.items.api"),
                  ]}
                />
              </>
            ),
          },
          {
            id: "encryption-in-transit",
            title: t("sections.transit.title"),
            content: (
              <>
                <LegalP>{t("sections.transit.intro")}</LegalP>
                <LegalList
                  items={[
                    t("sections.transit.items.tls"),
                    t("sections.transit.items.nodes"),
                    t("sections.transit.items.admin"),
                  ]}
                />
              </>
            ),
          },
          {
            id: "at-rest-storage",
            title: t("sections.atRest.title"),
            content: (
              <>
                <LegalP>{t("sections.atRest.intro")}</LegalP>
                <LegalList
                  items={[
                    t("sections.atRest.items.passwords"),
                    t("sections.atRest.items.apiKeys"),
                    t("sections.atRest.items.payments"),
                    t("sections.atRest.items.databaseAndFiles"),
                    t("sections.atRest.items.selfHost"),
                  ]}
                />
                <LegalP>
                  <Link
                    href={`/${locale}/story/self-host`}
                    className={linkClass}
                  >
                    {t("sections.atRest.selfHostLink")}
                  </Link>
                </LegalP>
              </>
            ),
          },
          {
            id: "network-and-access",
            title: t("sections.isolation.title"),
            content: (
              <>
                <LegalP>{t("sections.isolation.intro")}</LegalP>
                <LegalList
                  items={[
                    t("sections.isolation.items.firewall"),
                    t("sections.isolation.items.storage"),
                    t("sections.isolation.items.ssh"),
                    t("sections.isolation.items.application"),
                  ]}
                />
              </>
            ),
          },
          {
            id: "upstream-models",
            title: t("sections.upstream.title"),
            content: (
              <>
                <LegalP>{t("sections.upstream.body", { appName })}</LegalP>
                <LegalP>{t("sections.upstream.routing")}</LegalP>
                <LegalP>
                  <Link
                    href={`/${locale}/story/privacy-policy#third-party-services`}
                    className={linkClass}
                  >
                    {t("sections.upstream.providersLink")}
                  </Link>
                </LegalP>
              </>
            ),
          },
          {
            id: "certifications-and-dpa",
            title: t("sections.certifications.title"),
            content: (
              <>
                <LegalP>{t("sections.certifications.own", { appName })}</LegalP>
                <LegalP>{t("sections.certifications.vendors")}</LegalP>
                <LegalP>{t("sections.certifications.dpa")}</LegalP>
                <LegalP>
                  <Link href={`/${locale}/story/dpa`} className={linkClass}>
                    {t("sections.certifications.dpaLink")}
                  </Link>
                </LegalP>
              </>
            ),
          },
          {
            id: "deletion-and-verification",
            title: t("sections.verification.title"),
            content: (
              <>
                <LegalList
                  items={[
                    t("sections.verification.items.exportDelete"),
                    t("sections.verification.items.retention"),
                    t("sections.verification.items.openSource"),
                    t("sections.verification.items.status"),
                  ]}
                />
                <Div className="flex flex-wrap gap-x-5 gap-y-2 text-base">
                  <ExternalLink
                    href={GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={linkClass}
                  >
                    {t("sections.verification.githubLink")}
                  </ExternalLink>
                  <Link href={`/${locale}/status`} className={linkClass}>
                    {t("sections.verification.statusLink")}
                  </Link>
                  <Link href={`/${locale}/help#contact`} className={linkClass}>
                    {t("sections.verification.supportLink")}
                  </Link>
                </Div>
                <LegalP>
                  {t("sections.verification.reportPrefix")}{" "}
                  <ExternalLink
                    href={`mailto:${supportEmail}`}
                    className={linkClass}
                  >
                    {supportEmail}
                  </ExternalLink>
                </LegalP>
              </>
            ),
          },
        ]}
      />
    </>
  );
}

export default async function SecurityPage({
  params,
}: Props): Promise<JSX.Element> {
  const data = await tanstackLoader({ params });
  return <TanstackPage {...data} />;
}
