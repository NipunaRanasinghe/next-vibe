"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { Platform } from "next-vibe/platforms/platforms";
import { useLogger } from "next-vibe/ui/hooks/use-logger";
import { replaceUrl } from "next-vibe/ui/lib/location";
import { EndpointsPage } from "next-vibe/unified-ui/renderers/web/EndpointsPage";

import signupEndpoints from "@/user/public/signup/definition";

interface SignUpFormProps {
  locale: CountryLanguage;
  initialReferralCode: string | null;
  /** Same-site path validated by the page loader. */
  callbackUrl: string | null;
  user: JwtPayloadType;
  platform: Platform;
}

export default function SignUpForm({
  locale,
  initialReferralCode,
  callbackUrl,
  user,
  platform,
}: SignUpFormProps): React.JSX.Element {
  const logger = useLogger();

  return (
    <EndpointsPage
      logger={logger}
      endpoint={{ POST: signupEndpoints.POST }}
      locale={locale}
      user={user}
      platform={platform}
      endpointOptions={{
        create: {
          initialState: {
            ...(callbackUrl ? { callbackUrl } : {}),
            ...(initialReferralCode
              ? { referralCode: initialReferralCode }
              : {}),
          },
          mutationOptions: {
            onSuccess: ({ responseData }) => {
              if (responseData.redirectTo) {
                return;
              }
              replaceUrl(
                `/${locale}/user/signup?pending=${encodeURIComponent(responseData.pendingId)}`,
              );
            },
          },
        },
      }}
    />
  );
}
