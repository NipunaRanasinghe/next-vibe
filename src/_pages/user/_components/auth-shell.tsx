"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Div } from "next-vibe/ui/components/div";
import { ArrowLeft } from "next-vibe/ui/components/icons/ArrowLeft";
import { Link } from "next-vibe/ui/components/link";
import { Main } from "next-vibe/ui/components/main";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import type { JSX, ReactNode } from "react";
import { startTransition, useEffect, useState } from "react";

import { Logo } from "@/_pages/_components/logo";
import { SITE_CONTAINER } from "@/_pages/story/constants";
import { scopedTranslation } from "@/_pages/user/(auth)/i18n";

/**
 * Focused auth shell: back link, centred logo, one card, quiet legal footer.
 * The pages render only their card.
 */
export function AuthShell({
  children,
  locale,
  hideBackToHome = false,
}: {
  children?: ReactNode;
  locale: CountryLanguage;
  hideBackToHome?: boolean;
}): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    // Browser translation can rewrite the server's navigation labels before
    // React owns them. Let browsers translate them once this shell hydrates.
    startTransition(() => setHydrated(true));
  }, []);
  const navigationTranslation = hydrated ? undefined : "no";
  const legalLinks = [
    { href: `/${locale}/story/terms-of-service`, label: t("terms") },
    { href: `/${locale}/story/privacy-policy`, label: t("privacy") },
    { href: `/${locale}/story/imprint`, label: t("imprint") },
  ];

  return (
    <Main className="flex min-h-screen flex-col bg-background">
      <Div
        className={cn(SITE_CONTAINER, "flex h-14 items-center")}
        translate={navigationTranslation}
      >
        {!hideBackToHome && (
          <Link
            href={`/${locale}/threads`}
            className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm font-medium text-muted-foreground no-underline transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            {t("backToHome")}
          </Link>
        )}
      </Div>

      <Div
        className={cn(
          SITE_CONTAINER,
          "flex flex-1 flex-col items-center pb-10 pt-2 sm:pt-8",
        )}
      >
        <Div
          className="mb-6 flex justify-center sm:mb-8"
          translate={navigationTranslation}
        >
          <Logo locale={locale} size="h-9" />
        </Div>
        <Div className="w-full max-w-md">{children}</Div>
      </Div>

      <Div
        className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 px-4 pb-8 text-xs text-muted-foreground"
        translate={navigationTranslation}
      >
        {legalLinks.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="no-underline transition-colors hover:text-foreground"
          >
            {link.label}
          </Link>
        ))}
      </Div>
    </Main>
  );
}
