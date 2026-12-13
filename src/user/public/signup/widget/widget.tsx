/**
 * Custom Widget for Signup Form
 */

"use client";

import skillSingleDefinition from "next-vibe/agent/skills/[id]/definition";
import { ChatFavoritesRepositoryClient } from "next-vibe/agent/skills/favorites/repository-client";
import { parseError } from "next-vibe/core/utils/parse-error";
import { broadcastAuthChange } from "next-vibe/identity/auth/tab-sync";
import { Platform } from "next-vibe/platforms/platforms";
import { Button } from "next-vibe/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "next-vibe/ui/components/card";
import { Checkbox } from "next-vibe/ui/components/checkbox";
import { Div } from "next-vibe/ui/components/div";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "next-vibe/ui/components/form/form";
import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { Heart } from "next-vibe/ui/components/icons/Heart";
import { Info } from "next-vibe/ui/components/icons/Info";
import { Lock } from "next-vibe/ui/components/icons/Lock";
import { Label } from "next-vibe/ui/components/label";
import { Link } from "next-vibe/ui/components/link";
import {
  RadioGroup,
  RadioGroupItem,
} from "next-vibe/ui/components/radio-group";
import { Span } from "next-vibe/ui/components/span";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "next-vibe/ui/components/tooltip";
import { P } from "next-vibe/ui/components/typography";
import { useSearchParams } from "next-vibe/ui/hooks/use-navigation";
import { replaceUrl } from "next-vibe/ui/lib/location";
import { withValue } from "next-vibe/unified-ui/_shared/field-helpers";
import {
  useWidgetForm,
  useWidgetLocale,
  useWidgetLogger,
  useWidgetOnSubmit,
  useWidgetPlatform,
  useWidgetTranslation,
  useWidgetUser,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import { executeQuery } from "next-vibe/unified-ui/hooks/query-executor";
import { AlertWidget } from "next-vibe/unified-ui/widgets/display-only/alert/widget";
import { EmailFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/email-field/widget";
import { PasswordFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/password-field/widget";
import { TextFieldWidget } from "next-vibe/unified-ui/widgets/form-fields/text-field/widget";
import { FormAlertWidget } from "next-vibe/unified-ui/widgets/interactive/form-alert/widget";
import { SubmitButtonWidget } from "next-vibe/unified-ui/widgets/interactive/submit-button/widget";
import { useEffect, useState } from "react";
import { useWatch } from "react-hook-form";

import { scopedTranslation as newsletterTranslation } from "@/newsletter/_components/i18n";
import { useNewsletterPromo } from "@/newsletter/hooks";
import {
  FREE_CREDIT_ALLOWANCE,
  FREE_CREDIT_MAX_TOTAL,
} from "@/products/constants";
import {
  authPageHref,
  CALLBACK_URL_PARAM,
} from "@/user/public/login/callback-url";

import type definition from "../definition";
import { suggestSignupEmail } from "../email-suggestion";
import { SignupConfirmationStep } from "./confirmation";
import { PasswordMatchIndicator } from "./password-match-indicator";
import { PasswordStrengthIndicator } from "./password-strength-indicator";

/** Newsletter bonus copy reads the live tiers, never hardcoded numbers */
const newsletterCredits = {
  credits: FREE_CREDIT_ALLOWANCE.newsletterBonus,
  total: FREE_CREDIT_MAX_TOTAL,
};

/** Radio value for "support nobody" (radix items need a non-empty value) */
const NO_SUPPORTED_SKILL = "__none__";

/**
 * Props for custom widget
 */
interface CustomWidgetProps {
  field: (typeof definition.POST)["fields"];
}

/**
 * Custom container widget for signup form
 * Renders all fields with password strength indicator inline
 */
export function SignupFormContainer({
  field,
}: CustomWidgetProps): React.JSX.Element {
  const platform = useWidgetPlatform();
  const data = useWidgetValue<typeof definition.POST>();
  const submit = useWidgetOnSubmit();
  const logger = useWidgetLogger();
  const searchParams = useSearchParams();
  const pendingId = data?.pendingId ?? searchParams.get("pending");
  const magicLink = searchParams.get("confirm") === "1";
  const redirectTo = data?.redirectTo;
  useEffect(() => {
    if (redirectTo) {
      broadcastAuthChange("signup", logger);
      if (platform !== Platform.CLI && platform !== Platform.MCP) {
        replaceUrl(redirectTo);
      }
    }
  }, [redirectTo, logger, platform]);
  if (data && redirectTo) {
    return <P>{data.message}</P>;
  }
  if (platform === Platform.CLI || platform === Platform.MCP) {
    if (data?.pendingId) {
      return (
        <Div>
          <P>{data.message}</P>
          <P>{`vibe signup-confirm --pendingId=${data.pendingId} --code=XXXXXX`}</P>
        </Div>
      );
    }
  } else if (pendingId || magicLink) {
    return (
      <SignupConfirmationStep
        pendingId={pendingId ?? undefined}
        magicLink={magicLink}
      />
    );
  }
  return (
    <Form onSubmit={submit}>
      <SignupFields field={field} />
    </Form>
  );
}

function SignupFields({ field }: CustomWidgetProps): React.JSX.Element {
  const children = field.children;
  const form = useWidgetForm<typeof definition.POST>();
  const t = useWidgetTranslation<typeof definition.POST>();
  const user = useWidgetUser();
  const newsletterPromo = useNewsletterPromo(user);
  const logger = useWidgetLogger();
  const locale = useWidgetLocale();
  const { t: tNewsletter } = newsletterTranslation.scopedT(locale);
  const data = useWidgetValue<typeof definition.POST>();
  const email = useWatch({ control: form.control, name: "email" });
  const suggested =
    typeof email === "string" ? suggestSignupEmail(email) : null;
  // Keep the return path: a partner sent here from "Get your partner link"
  // who already has an account must still land on the referral dashboard.
  const searchParams = useSearchParams();
  const loginHref = authPageHref(
    locale,
    "login",
    searchParams.get(CALLBACK_URL_PARAM),
  );

  // UUID skills from localStorage for creator-support selector
  const [uuidSkills, setUuidSkills] = useState<
    Array<{ skillId: string; name: string | null }>
  >([]);
  const hasUuidSkills = uuidSkills.length > 0;

  // Load UUID skills on mount, then async-resolve names for any missing ones
  useEffect(() => {
    void (async (): Promise<void> => {
      const [localFavorites, supportedSkillId] = await Promise.all([
        ChatFavoritesRepositoryClient.getLocalFavoritesForMigration(logger),
        ChatFavoritesRepositoryClient.getLastAttributedSkillId(logger),
      ]);
      // Restore just the hidden browser data. Resetting the form here can
      // overwrite a referral code or credentials the visitor already edited.
      if (localFavorites.length > 0) {
        form.setValue("localFavorites", localFavorites);
      }
      if (supportedSkillId && !form.getFieldState("supportedSkillId").isDirty) {
        form.setValue("supportedSkillId", supportedSkillId);
      }
      const initial =
        await ChatFavoritesRepositoryClient.getLocalUuidSkillsForAttribution(
          logger,
        );
      setUuidSkills(initial);

      const missing = initial.filter((s) => !s.name);
      if (missing.length === 0) {
        return;
      }
      // Skills the server 404s (deleted, unpublished, made private) can't be
      // attributed - drop them from the selector and prune the dead local
      // favorites so the next render doesn't re-request them.
      const goneSkillIds = new Set<string>();
      const resolved = await Promise.allSettled(
        missing.map(async (s) => {
          const skillResponse = await executeQuery({
            endpoint: skillSingleDefinition.GET,
            logger,
            user,
            locale,
            requestData: undefined,
            pathParams: { id: s.skillId },
          });
          if (!skillResponse.success) {
            if (skillResponse.errorType?.errorCode === 404) {
              goneSkillIds.add(s.skillId);
            }
            return s;
          }
          return { skillId: s.skillId, name: skillResponse.data.name ?? null };
        }),
      );
      const updates = new Map<string, string | null>();
      for (const r of resolved) {
        if (r.status === "fulfilled") {
          updates.set(r.value.skillId, r.value.name);
        } else {
          // Skill name stays blank in the creator-support selector
          logger.warn("Signup: resolving local skill name threw", {
            component: "SignupFormContainer",
            operation: "resolveUuidSkillNames",
            error: parseError(r.reason).message,
          });
        }
      }
      if (goneSkillIds.size > 0) {
        await ChatFavoritesRepositoryClient.pruneUnavailableLocalSkills(
          goneSkillIds,
          logger,
        );
      }
      if (updates.size > 0 || goneSkillIds.size > 0) {
        setUuidSkills((prev) =>
          prev
            .filter((s) => !goneSkillIds.has(s.skillId))
            .map((s) =>
              updates.has(s.skillId)
                ? { ...s, name: updates.get(s.skillId) ?? null }
                : s,
            ),
        );
      }
    })();
    // Only run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Card className="rounded-xl shadow-sm">
      <CardHeader className="gap-1.5 p-6 pb-2 text-center sm:p-8 sm:pb-2">
        <CardTitle className="text-2xl tracking-tight">
          {t("form.title")}
        </CardTitle>
        <CardDescription>{t("form.description")}</CardDescription>
        <P
          data-testid="signup-privacy-line"
          className="m-0 mt-1 text-balance text-center text-xs leading-relaxed text-muted-foreground"
        >
          <Lock className="mr-1.5 inline-block h-3 w-3 align-[-2px]" />
          {t("form.privacy")}
        </P>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 p-6 pt-4 sm:p-8 sm:pt-4">
        {/* Names stack — the auth card is phone-width on every screen */}
        <Div className="flex flex-col gap-5">
          <TextFieldWidget
            fieldName="privateName"
            field={children.privateName}
          />
          <TextFieldWidget fieldName="publicName" field={children.publicName} />
        </Div>

        {/* Email Field */}
        <EmailFieldWidget fieldName="email" field={children.email} />

        {suggested && (
          <Button
            type="button"
            variant="link"
            className="h-auto justify-start p-0"
            onClick={() =>
              form.setValue("email", suggested, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          >
            {t("confirmation.suggestion", { email: suggested })}
          </Button>
        )}

        {/* Password Fields */}
        <PasswordFieldWidget
          fieldName="password"
          field={children.password}
          autoComplete="new-password"
        />

        {/* Password Strength Indicator - Inline after password field */}
        <PasswordStrengthIndicator />

        <PasswordFieldWidget
          fieldName="confirmPassword"
          field={children.confirmPassword}
          autoComplete="new-password"
        />
        <PasswordMatchIndicator />

        {/* Optional extras first, consent last: the terms checkbox sits
            right above the submit button. With the referral field between
            them, "accept the terms" was the most frequent signup block on
            prod (2026-11-30): people scrolled past it to the button. */}
        <TextFieldWidget
          fieldName="referralCode"
          field={children.referralCode}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
        />

        {/* Creator support selector - only shown when user has UUID skills in localStorage */}
        {hasUuidSkills && (
          <FormField
            control={form.control}
            name="supportedSkillId"
            render={({ field: formField }) => (
              <FormItem className="space-y-3">
                <Div className="flex items-center gap-2">
                  <Heart className="h-4 w-4 shrink-0 text-primary" />
                  <Label className="text-sm font-medium">
                    {t("fields.supportedSkillId.selectorTitle")}
                  </Label>
                </Div>
                <P className="m-0 text-sm text-muted-foreground">
                  {t("fields.supportedSkillId.selectorDescription")}
                </P>
                <RadioGroup
                  className="flex flex-col gap-2"
                  value={formField.value ?? NO_SUPPORTED_SKILL}
                  onValueChange={(value) =>
                    formField.onChange(
                      value === NO_SUPPORTED_SKILL ? undefined : value,
                    )
                  }
                >
                  {uuidSkills.map(({ skillId, name }) => (
                    <Div
                      key={skillId}
                      className={`flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 cursor-pointer transition-colors ${
                        formField.value === skillId
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-muted-foreground/50"
                      }`}
                      onClick={() => formField.onChange(skillId)}
                    >
                      <FormControl>
                        <RadioGroupItem value={skillId} />
                      </FormControl>
                      <Span className="text-sm">
                        {name ?? `${skillId.slice(0, 8)}…`}
                      </Span>
                    </Div>
                  ))}
                  <Div
                    className={`flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 cursor-pointer transition-colors ${
                      !formField.value
                        ? "border-primary bg-primary/5"
                        : "border-border hover:border-muted-foreground/50"
                    }`}
                    onClick={() => formField.onChange(undefined)}
                  >
                    <FormControl>
                      <RadioGroupItem value={NO_SUPPORTED_SKILL} />
                    </FormControl>
                    <Span className="text-sm text-muted-foreground">
                      {t("fields.supportedSkillId.selectorNone")}
                    </Span>
                  </Div>
                </RadioGroup>
              </FormItem>
            )}
          />
        )}

        {/* Newsletter opt-in: explicit, never pre-ticked, details in the tooltip.
            Dropped when this visitor's lead already holds a confirmed
            subscription: it carries over to the new account on its own. */}
        {newsletterPromo.state !== "confirmed" && (
          <FormField
            control={form.control}
            name="subscribeToNewsletter"
            render={({ field: formField }) => (
              <FormItem className="space-y-2">
                <Div className="flex items-start gap-3">
                  <FormControl>
                    <Checkbox
                      ref={formField.ref}
                      id={formField.name}
                      name={formField.name}
                      checked={formField.value}
                      onCheckedChange={(checked) => formField.onChange(checked)}
                      className="mt-0.5 data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                    />
                  </FormControl>
                  <Div className="flex flex-col gap-0.5">
                    <Div className="flex items-start gap-1.5">
                      <Label
                        htmlFor={formField.name}
                        className="cursor-pointer text-sm font-medium leading-snug"
                      >
                        {t(
                          "fields.subscribeToNewsletter.checkboxLabel",
                          newsletterCredits,
                        )}
                      </Label>
                      <TooltipProvider delayDuration={300}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              className="mt-0.5 inline-flex h-auto shrink-0 cursor-help p-0"
                              aria-label={t(
                                "fields.subscribeToNewsletter.tooltip",
                                newsletterCredits,
                              )}
                            >
                              <Info className="h-3.5 w-3.5 text-muted-foreground transition-colors hover:text-foreground" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-[260px]">
                            <Span className="text-sm">
                              {t(
                                "fields.subscribeToNewsletter.tooltip",
                                newsletterCredits,
                              )}
                            </Span>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </Div>
                    <Label
                      htmlFor={formField.name}
                      className="cursor-pointer text-xs font-normal leading-snug text-muted-foreground"
                    >
                      {t("fields.subscribeToNewsletter.hint")}{" "}
                      {tNewsletter("parentalConsent")}
                    </Label>
                  </Div>
                </Div>
              </FormItem>
            )}
          />
        )}
        {/* Accept Terms - same layout as the newsletter opt-in, with linked terms/conditions */}
        <FormField
          control={form.control}
          name="acceptTerms"
          render={({ field: formField, fieldState }) => (
            <FormItem className="space-y-2">
              <Div className="flex flex-col gap-1">
                <Div className="flex items-start gap-3">
                  <FormControl>
                    <Checkbox
                      ref={formField.ref}
                      id={formField.name}
                      name={formField.name}
                      checked={formField.value}
                      onCheckedChange={(checked) => formField.onChange(checked)}
                      className="mt-0.5 aria-[invalid=true]:border-destructive data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                    />
                  </FormControl>
                  <Label
                    htmlFor={formField.name}
                    className="flex cursor-pointer flex-col gap-0.5 text-sm font-medium leading-snug"
                  >
                    {/* Required marker, same as the asterisk on the text
                        fields: users submitted without seeing this box was
                        mandatory (prod error log 2026-11-29). */}
                    <Span className="flex items-center gap-1.5">
                      <Span>{t("fields.acceptTerms.label")}</Span>
                      <Span className="text-info font-bold">*</Span>
                    </Span>
                    <Span className="text-xs font-normal text-muted-foreground">
                      {t("fields.acceptTerms.descriptionPrefix")}{" "}
                      <Link
                        href={`/${locale}/story/terms-of-service`}
                        className="underline hover:text-foreground"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {t("fields.acceptTerms.termsLink")}
                      </Link>{" "}
                      {t("fields.acceptTerms.descriptionAnd")}{" "}
                      <Link
                        href={`/${locale}/story/privacy-policy`}
                        className="underline hover:text-foreground"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {t("fields.acceptTerms.conditionsLink")}
                      </Link>
                      {t("fields.acceptTerms.descriptionSuffix")}
                    </Span>
                  </Label>
                </Div>
              </Div>
              {fieldState.error && (
                <Div className="flex items-center gap-2 text-sm text-destructive">
                  <AlertCircle className="h-4 w-4" />
                  <FormMessage t={t} />
                </Div>
              )}
            </FormItem>
          )}
        />

        {/* Form Alert */}
        <FormAlertWidget field={children.formAlert} />

        {/* Response Message (if any) */}
        {data?.message && (
          <AlertWidget
            fieldName="message"
            field={withValue(children.message, data.message, null)}
          />
        )}

        {/* Submit Button */}
        <SubmitButtonWidget<typeof definition.POST>
          field={children.submitButton}
        />

        {/* Footer Link */}
        <Div className="flex justify-center border-t pt-4 text-sm">
          <Link
            href={loginHref}
            className="inline-flex items-center rounded-sm text-primary transition-colors hover:underline focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
          >
            {t("footer.alreadyHaveAccount")}
          </Link>
        </Div>
      </CardContent>
    </Card>
  );
}
