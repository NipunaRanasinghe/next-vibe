import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { Div } from "next-vibe/ui/components/div";
import { Footer as FooterContainer } from "next-vibe/ui/components/footer";
import { BookOpen } from "next-vibe/ui/components/icons/BookOpen";
import { Bot } from "next-vibe/ui/components/icons/Bot";
import { Brain } from "next-vibe/ui/components/icons/Brain";
import { Briefcase } from "next-vibe/ui/components/icons/Briefcase";
import { Code } from "next-vibe/ui/components/icons/Code";
import { Folder } from "next-vibe/ui/components/icons/Folder";
import { Info } from "next-vibe/ui/components/icons/Info";
import { MessageSquare } from "next-vibe/ui/components/icons/MessageSquare";
import { Scale } from "next-vibe/ui/components/icons/Scale";
import { Server } from "next-vibe/ui/components/icons/Server";
import { Shield } from "next-vibe/ui/components/icons/Shield";
import { SiGithub } from "next-vibe/ui/components/icons/SiGithub";
import { Sparkles } from "next-vibe/ui/components/icons/Sparkles";
import { Tag } from "next-vibe/ui/components/icons/Tag";
import { Terminal } from "next-vibe/ui/components/icons/Terminal";
import { TrendingUp } from "next-vibe/ui/components/icons/TrendingUp";
import { Users } from "next-vibe/ui/components/icons/Users";
import { Li } from "next-vibe/ui/components/li";
import { Link } from "next-vibe/ui/components/link";
import { Separator } from "next-vibe/ui/components/separator";
import { Span } from "next-vibe/ui/components/span";
import { H3, P } from "next-vibe/ui/components/typography";
import { Ul } from "next-vibe/ui/components/ul";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import type React from "react";

import { GITHUB_REPO_URL } from "@/env/constants";
import { configScopedTranslation } from "@/env/i18n";
import { NewsletterPromoGate } from "@/newsletter/_components/newsletter-promo-gate";
import { NewsletterSubscribeInline } from "@/newsletter/_components/newsletter-subscribe-inline";
import type { StatusGetResponseOutput } from "@/newsletter/status/definition";

import { Logo } from "../../_components/logo";
import { scopedTranslation as helpTranslation } from "../../help/i18n";
import { SITE_CONTAINER } from "../constants";
import { scopedTranslation as investTranslation } from "../invest/i18n";
import { scopedTranslation as securityTranslation } from "../security/i18n";
import { scopedTranslation as faqTranslation } from "../uncensored-ai-faq/i18n";
import { FeaturedOn } from "./featured-on";
import { scopedTranslation } from "./i18n";

interface FooterProps {
  locale: CountryLanguage;
  projectUrl: string;
  totalModelCount: number;
  isPublic: boolean;
  user: JwtPayloadType;
  userEmail: string | undefined;
  /** Visitor's own newsletter status (SSR) so the promo never flashes */
  newsletterStatus: StatusGetResponseOutput | undefined;
  /** Drop the newsletter card (a page with its own email form, e.g. a
   * creator's lead form on a skill page, keeps exactly one form). */
  hideNewsletter?: boolean;
}

/** Server-rendered — kept outside the component body so render stays pure. */
function getCurrentYear(): number {
  return new Date().getFullYear();
}

const Footer: React.FC<FooterProps> = ({
  locale,
  projectUrl,
  totalModelCount,
  isPublic,
  user,
  userEmail,
  newsletterStatus,
  hideNewsletter = false,
}) => {
  const { t } = scopedTranslation.scopedT(locale);
  const { t: configT } = configScopedTranslation.scopedT(locale);
  const { t: investT } = investTranslation.scopedT(locale);
  const { t: faqT } = faqTranslation.scopedT(locale);
  const { t: helpT } = helpTranslation.scopedT(locale);
  const { t: securityT } = securityTranslation.scopedT(locale);
  const currentYear = getCurrentYear();

  return (
    <FooterContainer className="w-full border-t border-border bg-muted/40">
      <Div className={cn(SITE_CONTAINER, "py-12 md:py-16")}>
        {/* Newsletter capture on every non-home story page. The whole card
            drops for confirmed subscribers; pending shows "check your inbox". */}
        {!hideNewsletter && (
          <NewsletterPromoGate
            locale={locale}
            user={user}
            initialStatus={newsletterStatus}
          >
            <Div className="mb-10 flex flex-col gap-5 rounded-2xl border border-border bg-card p-6 md:mb-14 md:flex-row md:items-center md:justify-between md:gap-10 md:p-8">
              <Div className="flex flex-col gap-1.5 md:max-w-sm">
                <H3 className="m-0 border-0 p-0 text-base font-semibold text-foreground">
                  {t("footer.newsletter.title")}
                </H3>
                <P className="text-sm text-muted-foreground">
                  {t("footer.newsletter.subtitle")}
                </P>
              </Div>
              <Div className="w-full md:max-w-md">
                <NewsletterSubscribeInline
                  locale={locale}
                  user={user}
                  userEmail={userEmail}
                  variant="compact"
                  initialStatus={newsletterStatus}
                />
              </Div>
            </Div>
          </NewsletterPromoGate>
        )}

        <Div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8 lg:gap-12">
          {/* Brand Column */}
          <Div className="lg:col-span-1 flex flex-col gap-4">
            <Logo locale={locale} pathName="/story" />
            <P className="text-sm text-muted-foreground max-w-xs">
              {t("footer.tagline", {
                modelCount: totalModelCount,
              })}
            </P>
            <P className="text-sm text-muted-foreground max-w-xs">
              {t("footer.privacyTagline", {
                modelCount: totalModelCount,
              })}
            </P>
          </Div>

          {/* Platform Links */}
          <Div>
            <H3 className="font-semibold text-sm mb-4">
              {t("footer.platform.title")}
            </H3>
            <Ul className="flex flex-col gap-3 text-sm text-muted-foreground">
              <Li>
                <Link
                  href={`/${locale}/story/uncensored-ai`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Sparkles className="h-4 w-4" />
                  {t("footer.platform.featuresUncensoredAi")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/abliterated-ai-chat`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Brain className="h-4 w-4" />
                  {t("footer.platform.featuresAbliterated")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/uncensored-ai-faq`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Info className="h-4 w-4" />
                  {faqT("footerLabel")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/self-host`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Server className="h-4 w-4" />
                  {t("footer.platform.featuresSelfHosted")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/business`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Briefcase className="h-4 w-4" />
                  {t("footer.platform.featuresBusiness")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/docs/api`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Terminal className="h-4 w-4" />
                  {t("footer.platform.featuresApiDocs")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/framework`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Code className="h-4 w-4" />
                  {t("footer.platform.featuresOpenSource")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/earn`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <TrendingUp className="h-4 w-4" />
                  {t("footer.platform.featuresReferral")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/subscription/overview`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Tag className="h-4 w-4" />
                  {t("footer.platform.subscription")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/models`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Bot className="h-4 w-4" />
                  {t("footer.platform.aiModels")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/skills`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Users className="h-4 w-4" />
                  {t("footer.platform.characters")}
                </Link>
              </Li>
            </Ul>
          </Div>

          {/* Product Links */}
          <Div>
            <H3 className="font-semibold text-sm mb-4">
              {t("footer.product.title")}
            </H3>
            <Ul className="flex flex-col gap-3 text-sm text-muted-foreground">
              <Li>
                <Link
                  href={
                    isPublic
                      ? `/${locale}/story#privacy`
                      : `/${locale}/threads/private/new`
                  }
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Folder className="h-4 w-4" />
                  {t("footer.product.privateChats")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/threads/incognito/new`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Shield className="h-4 w-4" />
                  {t("footer.product.incognitoMode")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={
                    isPublic
                      ? `/${locale}/story#privacy`
                      : `/${locale}/threads/shared/new`
                  }
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Users className="h-4 w-4" />
                  {t("footer.product.sharedFolders")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/threads/public`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <MessageSquare className="h-4 w-4" />
                  {t("footer.product.publicForum")}
                </Link>
              </Li>
            </Ul>
          </Div>

          {/* Company Links */}
          <Div>
            <H3 className="font-semibold text-sm mb-4">
              {t("footer.company.title")}
            </H3>
            <Ul className="flex flex-col gap-3 text-sm text-muted-foreground">
              <Li>
                <Link
                  href={`/${locale}/story/about-us`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Info className="h-4 w-4" />
                  {t("footer.company.aboutUs")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/invest`}
                  className="hover:text-foreground transition-colors"
                >
                  {investT("title", { appName: configT("appName") })}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/careers`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Briefcase className="h-4 w-4" />
                  {t("footer.company.careers")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/blog`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <BookOpen className="h-4 w-4" />
                  {t("footer.company.blog")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/compare/uncensored-ai-platforms`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <Scale className="h-4 w-4" />
                  {t("footer.company.compare")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/help`}
                  className="hover:text-foreground transition-colors flex items-center gap-2"
                >
                  <MessageSquare className="h-4 w-4" />
                  {helpT("pages.help.directSupport.footerLabel")}
                </Link>
              </Li>
            </Ul>
          </Div>

          {/* Legal Links */}
          <Div>
            <H3 className="font-semibold text-sm mb-4">
              {t("footer.legal.title")}
            </H3>
            <Ul className="flex flex-col gap-3 text-sm text-muted-foreground">
              <Li>
                <Link
                  href={`/${locale}/story/security`}
                  className="hover:text-foreground transition-colors"
                >
                  {securityT("breadcrumb")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/privacy-policy`}
                  className="hover:text-foreground transition-colors"
                >
                  {t("footer.company.privacyPolicy")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/terms-of-service`}
                  className="hover:text-foreground transition-colors"
                >
                  {t("footer.company.termsOfService")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/dpa`}
                  className="hover:text-foreground transition-colors"
                >
                  {t("footer.company.dataProcessingAgreement")}
                </Link>
              </Li>
              <Li>
                <Link
                  href={`/${locale}/story/imprint`}
                  className="hover:text-foreground transition-colors"
                >
                  {t("footer.company.imprint")}
                </Link>
              </Li>
            </Ul>
          </Div>
        </Div>

        <Separator className="my-8" />

        <FeaturedOn locale={locale} />

        <Separator className="my-8" />

        <Div className="flex flex-col md:flex-row justify-between items-center gap-4">
          <P className="text-sm text-muted-foreground">
            {t("footer.copyright", {
              year: currentYear,
              appName: configT("appName"),
            })}
          </P>
          <Div className="flex items-center gap-4 text-sm text-muted-foreground">
            <Link
              href={GITHUB_REPO_URL}
              className="hover:text-foreground transition-colors flex items-center gap-1.5"
              target="_blank"
              rel="noopener noreferrer"
            >
              <SiGithub className="h-4 w-4" />
              <Span>{t("footer.github")}</Span>
            </Link>
            <Div className="flex items-center gap-2">
              <Span>{t("footer.builtWith")}</Span>
              <Link
                href={new URL(`/${locale}/story/framework`, projectUrl).href}
                className="text-primary hover:text-primary/80 font-medium transition-colors"
              >
                {configT("framework")}
              </Link>
            </Div>
          </Div>
        </Div>
      </Div>
    </FooterContainer>
  );
};

export default Footer;
