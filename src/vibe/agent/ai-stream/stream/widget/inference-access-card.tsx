"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { InferenceAccessRefusal } from "next-vibe/core/route/response.schema";
import { Div } from "next-vibe/ui/components/div";
import { ExternalLink } from "next-vibe/ui/components/link";
import { P } from "next-vibe/ui/components/typography";
import type { JSX } from "react";

import { scopedTranslation as unlockTranslation } from "@/api-keys/unlock/i18n";

import { describeInferenceAccess } from "../inference-access";

export function InferenceAccessCard({
  locale,
  refusal,
}: {
  locale: CountryLanguage;
  refusal: InferenceAccessRefusal;
}): JSX.Element {
  const { t } = unlockTranslation.scopedT(locale);
  const { title, reason, remaining, unlocks, verificationUrl } =
    describeInferenceAccess(refusal, locale);

  return (
    <Div
      data-testid="inference-access-card"
      className="flex w-full max-w-md flex-col gap-2 rounded-2xl border border-border bg-card p-4"
    >
      <P className="text-sm font-semibold text-foreground">{title}</P>
      <P className="text-sm text-muted-foreground">{reason}</P>
      <Div className="flex flex-col gap-1">
        <P className="text-sm font-medium text-foreground">{remaining}</P>
        {unlocks && <P className="text-sm text-muted-foreground">{unlocks}</P>}
      </Div>
      <P className="text-sm text-muted-foreground">
        {t("status.widget.remoteReviewPrivacy")}
      </P>
      {verificationUrl && (
        <ExternalLink
          href={verificationUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="self-start py-3 text-sm font-medium text-primary underline underline-offset-4"
        >
          {t("status.widget.remoteVerify")}
        </ExternalLink>
      )}
    </Div>
  );
}
