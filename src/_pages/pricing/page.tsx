export const dynamic = "force-dynamic";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { canonicalSeoLocale } from "next-vibe/core/i18n/core/seo-locales";
import { permanentRedirect } from "next-vibe/ui/lib/redirect";
import type { JSX } from "react";

interface PricingPageProps {
  params: Promise<{ locale: CountryLanguage }>;
}

/**
 * /[locale]/pricing - old URL Google still sends visitors to.
 * 308 to the canonical locale's public pricing page so the link equity lands there.
 */
export async function tanstackLoader({
  params,
}: PricingPageProps): Promise<never> {
  const { locale } = await params;
  permanentRedirect(`/${canonicalSeoLocale(locale)}/subscription/overview`);
}

export function TanstackPage(): JSX.Element | null {
  return null;
}

export default async function PricingPage({
  params,
}: PricingPageProps): Promise<never> {
  return tanstackLoader({ params });
}
