"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Button } from "next-vibe/ui/components/button";
import { Div, type DivRefObject } from "next-vibe/ui/components/div";
import { ArrowRight } from "next-vibe/ui/components/icons/ArrowRight";
import { Link } from "next-vibe/ui/components/link";
import { MotionDiv } from "next-vibe/ui/components/motion";
import { Section } from "next-vibe/ui/components/section";
import { H2, P } from "next-vibe/ui/components/typography";
import type { JSX } from "react";
import { useCallback } from "react";
import { useInView } from "react-intersection-observer";

import { GITHUB_REPO_URL } from "@/env/constants";

import { Architecture } from "./architecture";
import { scopedTranslation } from "./i18n";
import { NextVibeShowcase } from "./nextvibe-showcase";

interface TabNextVibeProps {
  locale: CountryLanguage;
  hasUser: boolean;
}

export function TabNextVibe({ locale }: TabNextVibeProps): JSX.Element {
  return (
    <>
      <NextVibeShowcase locale={locale} />
      <Architecture locale={locale} />
      <NextVibeCta locale={locale} />
    </>
  );
}

function NextVibeCta({ locale }: { locale: CountryLanguage }): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const [inViewRef, inView] = useInView({ triggerOnce: true, threshold: 0.1 });
  const ref = useCallback(
    (node: DivRefObject | null): void => {
      inViewRef(node instanceof Element ? node : null);
    },
    [inViewRef],
  );

  return (
    <Section className="relative overflow-hidden bg-[#000c1a]">
      <Div className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_70%_60%_at_50%_100%,rgba(6,182,212,0.15)_0%,transparent_70%)]" />
      <Div className="container relative px-4 md:px-6 py-24 md:py-32" ref={ref}>
        <MotionDiv
          className="max-w-2xl mx-auto text-center"
          initial={{ opacity: 0, y: 24 }}
          animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }}
          transition={{ duration: 0.6 }}
        >
          <H2 className="text-4xl md:text-5xl lg:text-6xl font-black tracking-tighter text-white leading-[0.95] mb-6">
            {t("home.ctaNextvibe.title")}
          </H2>
          <P className="text-base md:text-lg text-white/50 max-w-xl mx-auto mb-10 leading-relaxed">
            {t("home.ctaNextvibe.subtitle")}
          </P>
          <Div className="flex flex-col sm:flex-row justify-center gap-4">
            <Button
              size="lg"
              className="bg-cyan-600 hover:bg-cyan-500 text-white border-0 font-semibold shadow-lg shadow-cyan-900/40 px-8"
              asChild
            >
              <Link href={`/${locale}/story/framework`}>
                {t("home.ctaNextvibe.primary")}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="bg-transparent border-white/20 text-white/80 hover:bg-white/8 hover:text-white hover:border-white/40 font-semibold px-8"
              asChild
            >
              <Link href={GITHUB_REPO_URL}>
                {t("home.ctaNextvibe.secondary")}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </Div>
        </MotionDiv>
      </Div>
    </Section>
  );
}
