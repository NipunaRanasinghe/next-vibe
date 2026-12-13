export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { coreClientEnv as envClient } from "next-vibe/core/env-client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  metadataGenerator,
  NOINDEX_FOLLOW_ROBOTS,
} from "next-vibe/core/i18n/core/metadata";
import {
  ErrorResponseTypes,
  type ResponseType,
} from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { UserRole } from "next-vibe/identity/roles/enum";
import { UserRepository } from "next-vibe/identity/user/repository";
import { describeDocumentRequest } from "next-vibe/logger/document-request-evidence";
import { OperationalOutcome } from "next-vibe/logger/operational-outcomes";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "next-vibe/ui/components/alert";
import { Div } from "next-vibe/ui/components/div";
import { ErrorBoundary } from "next-vibe/ui/components/error-boundary";
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { headers } from "next-vibe/ui/lib/headers";
import { redirect } from "next-vibe/ui/lib/redirect";
import type { JSX } from "react";

import { configScopedTranslation } from "@/env/i18n";
import { scopedTranslation as resetPasswordScopedTranslation } from "@/user/public/reset-password/i18n";
import { PasswordRepository } from "@/user/public/reset-password/repository";
import type { ResetPasswordValidateGetResponseOutput } from "@/user/public/reset-password/validate/definition";

import { scopedTranslation as pageT } from "../i18n";
import ResetPasswordConfirmForm from "./_components/reset-password-confirm-form";

/**
 * Generate metadata for the Reset Password Confirm page with translations
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const { t } = pageT.scopedT(locale);
  const { t: configT } = configScopedTranslation.scopedT(locale);
  const appName = configT("appName");
  return metadataGenerator(locale, {
    path: "user/reset-password",
    title: t("meta.passwordReset.title", { appName }),
    description: t("meta.passwordReset.description", { appName }),
    image:
      "https://images.unsplash.com/photo-1563013544-824ae1b704d3?q=80&w=1200&h=630&auto=format&fit=crop",
    imageAlt: t("meta.passwordReset.imageAlt"),
    keywords: [t("meta.passwordReset.keywords", { appName })],
    category: t("meta.passwordReset.category"),
    additionalMetadata: {
      // Auth form: crawlable (every nav bar links it), never indexed.
      robots: NOINDEX_FOLLOW_ROBOTS,
      openGraph: {
        title: t("meta.passwordReset.title", { appName }),
        description: t("meta.passwordReset.description", { appName }),
        url: `${envClient.NEXT_PUBLIC_APP_URL}/${locale}/user/reset-password`,
        type: "website",
        images: [
          {
            url: "https://images.unsplash.com/photo-1563013544-824ae1b704d3?q=80&w=1200&h=630&auto=format&fit=crop",
            width: 1200,
            height: 630,
            alt: t("meta.passwordReset.imageAlt"),
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: t("meta.passwordReset.title", { appName }),
        description: t("meta.passwordReset.description", { appName }),
        images: [
          "https://images.unsplash.com/photo-1563013544-824ae1b704d3?q=80&w=1200&h=630&auto=format&fit=crop",
        ],
      },
    },
  });
}

interface Props {
  params: Promise<{ locale: CountryLanguage; token: string }>;
}

export interface ResetPasswordConfirmPageData {
  locale: CountryLanguage;
  token: string;
  user: JwtPayloadType | undefined;
  tokenValidationResponse: ResponseType<ResetPasswordValidateGetResponseOutput>;
  platform: Platform;
}

export async function tanstackLoader({
  params,
}: Props): Promise<ResetPasswordConfirmPageData> {
  const { locale, token } = await params;
  const { t: resetPasswordT } = resetPasswordScopedTranslation.scopedT(locale);

  const requestEvidence = describeDocumentRequest(await headers());
  const logger = createEndpointLogger(
    false,
    locale,
    requestEvidence.requestId
      ? { requestId: requestEvidence.requestId }
      : undefined,
  );
  // PUBLIC must be allowed: logged-out visitors and verified crawlers land here,
  // and a CUSTOMER-only lookup refuses them with "Public user is not allowed".
  const verifiedUserResponse = await UserRepository.getUserByAuth(
    { roles: [UserRole.PUBLIC, UserRole.CUSTOMER] },
    locale,
    logger,
  );

  // Redirect to dashboard if already authenticated
  if (
    verifiedUserResponse.success &&
    verifiedUserResponse.data &&
    !verifiedUserResponse.data.isPublic
  ) {
    redirect(`/${locale}`);
  }

  const user = verifiedUserResponse.success
    ? verifiedUserResponse.data
    : undefined;

  // Validate token on the server side
  const tokenValidationResponse = await PasswordRepository.verifyResetToken(
    token,
    logger,
    resetPasswordT,
    locale,
  );

  // User lands on the "invalid/expired link" state - report the reason
  // (never the token itself; it is a live credential until it expires).
  // A link that matches no live reset (already used, replaced by a newer
  // request or past its expiry) shows the "invalid or expired" state with a
  // way to request a new link: counted (prod uABOjdf8fMIJ-k38, opened from
  // mail clients). A failed lookup is logged as an error by the repository
  // and stays a warning here.
  if (!tokenValidationResponse.success) {
    const linkUnknown =
      tokenValidationResponse.errorType.errorKey ===
      ErrorResponseTypes.NOT_FOUND.errorKey;
    const logMetadata = {
      page: "reset-password/[token]",
      operation: "verifyResetToken",
      errorType: tokenValidationResponse.errorType.errorKey,
      reason: tokenValidationResponse.message,
      documentRequestContext: requestEvidence.documentRequestContext,
    };
    if (linkUnknown) {
      logger.info(OperationalOutcome.PASSWORD_RESET_LINK_INVALID, logMetadata);
    } else {
      logger.warn("Password reset link rejected", logMetadata);
    }
  } else if (!tokenValidationResponse.data?.response?.valid) {
    logger.warn("Password reset link reported invalid", {
      page: "reset-password/[token]",
      operation: "verifyResetToken",
      reason: tokenValidationResponse.data?.response?.message ?? null,
      documentRequestContext: requestEvidence.documentRequestContext,
    });
  }
  if (!user) {
    logger.warn("Reset password page could not resolve a session user", {
      page: "reset-password/[token]",
      operation: "getUserByAuth",
      reason: verifiedUserResponse.success
        ? "empty user"
        : verifiedUserResponse.message,
    });
  }

  return {
    locale,
    token,
    user,
    tokenValidationResponse,
    platform: Platform.NEXT_PAGE,
  };
}

export function TanstackPage({
  locale,
  token,
  user,
  tokenValidationResponse,
  platform,
}: ResetPasswordConfirmPageData): JSX.Element {
  const { t } = pageT.scopedT(locale);

  const errorFallback = (
    <Alert variant="destructive">
      <AlertCircle className="h-4 w-4" />
      <AlertTitle>{t("errors.title")}</AlertTitle>
      <AlertDescription>
        {t("auth.resetPassword.errors.loadingError")}
      </AlertDescription>
    </Alert>
  );

  if (!user) {
    return errorFallback;
  }

  return (
    <ErrorBoundary fallback={errorFallback} locale={locale}>
      <Div className="w-full">
        <ResetPasswordConfirmForm
          user={user}
          locale={locale}
          token={token}
          tokenValidationResponse={tokenValidationResponse}
          platform={platform}
        />
      </Div>
    </ErrorBoundary>
  );
}

export default async function ResetPasswordConfirmPage({
  params,
}: Props): Promise<JSX.Element> {
  const data = await tanstackLoader({ params });
  return <TanstackPage {...data} />;
}
