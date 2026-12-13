/**
 * User Public Signup Email Templates
 * Refactored to separate template from business logic
 */

import { Button } from "@react-email/button";
import { Column } from "@react-email/column";
import { Row } from "@react-email/row";
import { Section } from "@react-email/section";
import { Text } from "@react-email/text";
import { getEnvAvailability } from "next-vibe/agent/env-availability";
import { getAvailableChatModelCount } from "next-vibe/agent/models/all-models";
import { coreEnv } from "next-vibe/core/env";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type {
  ErrorResponseType,
  ResponseType,
  SuccessResponseType,
} from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { UserDetailLevel } from "next-vibe/identity/user/enum";
import { UserRepository } from "next-vibe/identity/user/repository";
import type { EndpointLogger } from "next-vibe/logger/types";
import type { ReactElement } from "react";
import React from "react";
import { z } from "zod";

import { configScopedTranslation } from "@/env/i18n";
import type {
  EmailRenderSkip,
  EmailResolvedData,
  EmailTemplateDefinition,
} from "@/messenger/registry/template";

import { EmailTemplate } from "../../../messenger/providers/email/smtp-client/components/template.email";
import {
  createTrackingContext,
  type TrackingContext,
} from "../../../messenger/providers/email/smtp-client/components/tracking_context.email";
import { getPricingParams } from "../../../products/platform-products";
import type userCreateDefinition from "../../../users/create/definition";
import {
  type UserCreateRequestOutput,
  type UserCreateResponseOutput,
} from "../../../users/create/definition";
import { FEATURED_MODELS } from "../../../vibe/agent/ai-stream/models";
import { createVerificationToken } from "../verify-email/token";
import type signupDefinition from "./definition";
import {
  type SignupPatchRequestOutput,
  type SignupPostRequestOutput,
  type SignupPostResponseOutput,
} from "./definition";
import {
  scopedTranslation as signupScopedTranslation,
  type SignupT,
} from "./i18n";
import { isSignupVerificationDeferred } from "./verification-deferred";

// ============================================================================
// TEMPLATE DEFINITION (Pure Component + Schema + Metadata)
// ============================================================================

const signupWelcomePropsSchema = z.object({
  privateName: z.string(),
  userId: z.string(),
  leadId: z.string(),
  totalModelCount: z.number(),
  /** Unverified account: primary CTA confirms the email (free credits need it) */
  verifyUrl: z.string().optional(),
});

type SignupWelcomeProps = z.infer<typeof signupWelcomePropsSchema>;

function SignupWelcomeEmail({
  props,
  t,
  locale,
  recipientEmail,
  tracking,
}: {
  props: SignupWelcomeProps;
  t: SignupT;
  locale: CountryLanguage;
  recipientEmail: string;
  tracking: TrackingContext;
}): ReactElement {
  const { t: globalT } = configScopedTranslation.scopedT(locale);
  const appName = globalT("appName");
  const pricingParams = getPricingParams(locale);

  const modelCategories = [
    {
      label: t("email.models.mainstream"),
      models: FEATURED_MODELS.mainstream,
      color: "#1e40af",
      bg: "#dbeafe",
    },
    {
      label: t("email.models.open"),
      models: FEATURED_MODELS.open,
      color: "#166534",
      bg: "#dcfce7",
    },
    {
      label: t("email.models.uncensored"),
      models: FEATURED_MODELS.uncensored,
      color: "#7c2d12",
      bg: "#fed7aa",
    },
  ];

  return (
    <EmailTemplate
      locale={locale}
      title={t("email.headline")}
      previewText={t("email.previewText", {
        privateName: props.privateName,
        modelCount: props.totalModelCount,
      })}
      recipientEmail={recipientEmail}
      tracking={tracking}
    >
      {/* Personal greeting */}
      <Text
        style={{
          fontSize: "16px",
          lineHeight: "1.6",
          color: "#374151",
          marginBottom: "6px",
        }}
      >
        {t("email.greeting", {
          privateName: props.privateName,
        })}
      </Text>

      <Text
        style={{
          fontSize: "16px",
          lineHeight: "1.6",
          color: "#374151",
          marginBottom: "28px",
        }}
      >
        {t("email.intro", { appName })}
      </Text>

      {/* Model showcase */}
      <Section
        style={{
          backgroundColor: "#f8fafc",
          borderRadius: "12px",
          padding: "24px",
          marginBottom: "24px",
          border: "1px solid #e2e8f0",
        }}
      >
        <Text
          style={{
            fontSize: "16px",
            fontWeight: "700",
            color: "#111827",
            marginBottom: "16px",
            textAlign: "center",
          }}
        >
          {t("email.models.title", {
            modelCount: props.totalModelCount,
          })}
        </Text>

        {modelCategories.map((cat, ci) => (
          <div key={ci} style={{ marginBottom: ci < 2 ? "16px" : "0" }}>
            <Text
              style={{
                fontSize: "12px",
                fontWeight: "700",
                color: "#6b7280",
                letterSpacing: "0.07em",
                textTransform: "uppercase",
                marginBottom: "8px",
              }}
            >
              {cat.label}
            </Text>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {cat.models.map((m, i) => (
                <span
                  key={i}
                  style={{
                    display: "inline-block",
                    backgroundColor: cat.bg,
                    color: cat.color,
                    fontSize: "13px",
                    fontWeight: "600",
                    padding: "4px 10px",
                    borderRadius: "6px",
                    marginRight: "6px",
                    marginBottom: "4px",
                  }}
                >
                  {m}
                </span>
              ))}
            </div>
          </div>
        ))}
      </Section>

      {/* What you get */}
      <Section
        style={{
          backgroundColor: "#eff6ff",
          borderRadius: "12px",
          padding: "24px",
          marginBottom: "28px",
          border: "2px solid #bfdbfe",
        }}
      >
        <Text
          style={{
            fontSize: "16px",
            fontWeight: "700",
            color: "#1e40af",
            marginBottom: "14px",
          }}
        >
          {t("email.free.title")}
        </Text>

        {[
          t("email.free.credits", pricingParams),
          t("email.free.allModels", {
            modelCount: props.totalModelCount,
          }),
          t("email.free.uncensored"),
          t("email.free.chatModes"),
          t("email.free.noCard"),
        ].map((item, i) => (
          <Row key={i} style={{ marginBottom: "10px" }}>
            <Column
              style={{
                width: "24px",
                verticalAlign: "top",
                paddingTop: "1px",
              }}
            >
              <Text
                style={{
                  color: "#2563eb",
                  fontWeight: "700",
                  fontSize: "15px",
                  lineHeight: "1.5",
                  margin: "0",
                }}
              >
                ✓
              </Text>
            </Column>
            <Column style={{ verticalAlign: "top" }}>
              <Text
                style={{
                  fontSize: "15px",
                  lineHeight: "1.5",
                  color: "#1e3a8a",
                  margin: "0",
                }}
              >
                {item}
              </Text>
            </Column>
          </Row>
        ))}
      </Section>

      {/* Primary CTA: confirm the email first, the free credits need it */}
      {props.verifyUrl && (
        <Text
          style={{
            fontSize: "15px",
            lineHeight: "1.6",
            color: "#374151",
            textAlign: "center",
            marginBottom: "14px",
          }}
        >
          {t("email.verify.note")}
        </Text>
      )}
      <Section style={{ textAlign: "center", marginBottom: "28px" }}>
        <Button
          href={props.verifyUrl ?? `${tracking.baseUrl}/${locale}`}
          style={{
            backgroundColor: "#2563eb",
            borderRadius: "8px",
            color: "#ffffff",
            fontSize: "17px",
            padding: "16px 44px",
            textDecoration: "none",
            fontWeight: "700",
            boxShadow: "0 4px 12px rgba(37, 99, 235, 0.35)",
          }}
        >
          {props.verifyUrl
            ? t("email.verify.cta", pricingParams)
            : t("email.ctaButton")}
        </Button>
      </Section>

      {/* Upgrade nudge */}
      <Section
        style={{
          backgroundColor: "#fafafa",
          borderRadius: "10px",
          padding: "20px 24px",
          marginBottom: "28px",
          border: "1px solid #e5e7eb",
        }}
      >
        <Text
          style={{
            fontSize: "15px",
            fontWeight: "700",
            color: "#111827",
            marginBottom: "6px",
          }}
        >
          {t("email.upgrade.title")}
        </Text>
        <Text
          style={{
            fontSize: "14px",
            color: "#6b7280",
            lineHeight: "1.6",
            marginBottom: "14px",
          }}
        >
          {t("email.upgrade.desc", pricingParams)}
        </Text>
        <Button
          href={`${tracking.baseUrl}/${locale}/subscription`}
          style={{
            backgroundColor: "#ffffff",
            border: "1.5px solid #2563eb",
            borderRadius: "6px",
            color: "#2563eb",
            fontSize: "14px",
            padding: "10px 20px",
            textDecoration: "none",
            fontWeight: "600",
          }}
        >
          {t("email.upgrade.cta")}
        </Button>
      </Section>

      {/* Signoff */}
      <Text
        style={{
          fontSize: "15px",
          lineHeight: "1.6",
          color: "#374151",
          marginBottom: "16px",
          whiteSpace: "pre-line",
        }}
      >
        {t("email.signoff", { appName })}
      </Text>

      {/* Privacy PS */}
      <Text
        style={{
          fontSize: "13px",
          lineHeight: "1.6",
          color: "#9ca3af",
          fontStyle: "italic",
          borderTop: "1px solid #e5e7eb",
          paddingTop: "16px",
        }}
      >
        {t("email.ps")}
      </Text>
    </EmailTemplate>
  );
}

// Template Definition Export
export const signupWelcomeEmailTemplate: EmailTemplateDefinition<
  SignupWelcomeProps,
  typeof signupScopedTranslation,
  SignupPatchRequestOutput | SignupPostRequestOutput,
  Pick<SignupPostResponseOutput, "address" | "redirectTo">,
  never,
  typeof signupDefinition.PATCH.allowedRoles
> = {
  scopedTranslation: signupScopedTranslation,
  meta: {
    id: "signup-welcome",
    version: "1.0.0",
    name: "emailTemplates.welcome.name",
    description: "emailTemplates.welcome.description",
    category: "emailTemplates.welcome.category",
    path: "/user/public/signup/email.tsx",
    defaultSubject: "email.subject",
    previewFields: {
      privateName: {
        type: "text",
        label: "emailTemplates.welcome.preview.privateName.label",
        description: "emailTemplates.welcome.preview.privateName.description",
        defaultValue: "Max",
        required: true,
      },
      userId: {
        type: "text",
        label: "emailTemplates.welcome.preview.userId.label",
        description: "emailTemplates.welcome.preview.userId.description",
        defaultValue: "example-user-id-123",
        required: true,
      },
      leadId: {
        type: "text",
        label: "emailTemplates.welcome.preview.leadId.label",
        description: "emailTemplates.welcome.preview.leadId.description",
        defaultValue: "example-lead-id-456",
        required: true,
      },
    },
  },
  schema: signupWelcomePropsSchema,
  component: SignupWelcomeEmail,
  exampleProps: {
    privateName: "Max",
    userId: "example-user-id-123",
    leadId: "example-lead-id-456",
    totalModelCount: 42,
  },
  render: ({ responseData, locale, logger }) =>
    resolveSignupWelcomeEmail(responseData, locale, logger),
};

export function resolveSignupWelcomeEmail(
  responseData: Pick<SignupPostResponseOutput, "address" | "redirectTo">,
  locale: CountryLanguage,
  logger: EndpointLogger,
):
  | Promise<ResponseType<EmailResolvedData | EmailRenderSkip>>
  | ResponseType<EmailRenderSkip> {
  if (!responseData.redirectTo || !responseData.address) {
    return success({ skip: true as const, reason: "Pending signup" });
  }
  if (isSignupVerificationDeferred(responseData.address)) {
    return success({
      skip: true as const,
      reason: "Signup email delivery deferred for domain",
    });
  }
  return renderWelcomeEmailByEmail(responseData.address, locale, logger, false);
}

// ============================================================================
// ADMIN NOTIFICATION TEMPLATE (Component - Not Registered)
// ============================================================================

// ============================================================================
// SHARED RENDER LOGIC (Private helpers - not exported)
// ============================================================================

async function renderWelcomeEmailByEmail(
  email: string,
  locale: CountryLanguage,
  logger: EndpointLogger,
  includeVerification = true,
): Promise<SuccessResponseType<EmailResolvedData> | ErrorResponseType> {
  const { t: signupT } = signupScopedTranslation.scopedT(locale);
  const userResponse = await UserRepository.getUserByEmail(
    email,
    UserDetailLevel.STANDARD,
    locale,
    logger,
  );
  if (!userResponse.success) {
    return fail({
      message: signupT("errors.userNotFound", { email }),
      errorType: ErrorResponseTypes.NOT_FOUND,
      cause: userResponse,
    });
  }
  const user = userResponse.data;

  const verifyToken =
    user.emailVerified || !includeVerification
      ? null
      : createVerificationToken(user.id, user.email);
  const templateProps: SignupWelcomeProps = {
    privateName: user.privateName,
    userId: user.id,
    leadId: user.leadId,
    totalModelCount: getAvailableChatModelCount(
      false,
      await getEnvAvailability(),
    ),
    ...(verifyToken
      ? {
          verifyUrl: `${coreEnv.NEXT_PUBLIC_APP_URL}/${locale}/user/verify-email/${encodeURIComponent(verifyToken)}`,
        }
      : {}),
  };
  const { t: globalT } = configScopedTranslation.scopedT(locale);

  return success({
    toEmail: user.email,
    toName: user.privateName,
    subject: signupT("email.subject", {
      appName: globalT("appName"),
    }),
    leadId: user.leadId,
    jsx: signupWelcomeEmailTemplate.component({
      props: templateProps,
      t: signupT,
      locale,
      recipientEmail: user.email,
      tracking: createTrackingContext(locale, user.leadId, user.id),
    }),
  });
}

export const userCreateWelcomeEmailTemplate: EmailTemplateDefinition<
  SignupWelcomeProps,
  typeof signupScopedTranslation,
  UserCreateRequestOutput,
  UserCreateResponseOutput,
  never,
  typeof userCreateDefinition.POST.allowedRoles
> = {
  ...signupWelcomeEmailTemplate,
  meta: {
    ...signupWelcomeEmailTemplate.meta,
    id: "user-create-welcome",
  },
  render: ({ requestData, locale, logger }) =>
    renderWelcomeEmailByEmail(requestData.basicInfo.email, locale, logger),
};
