"use client";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { Platform } from "next-vibe/platforms/platforms";
import { Div } from "next-vibe/ui/components/div";
import { useLogger } from "next-vibe/ui/hooks/use-logger";
import { EndpointsPage } from "next-vibe/unified-ui/renderers/web/EndpointsPage";
import type { JSX } from "react";

import { REFUND_APPEAL_ANCHOR } from "./constants";
import definitions from "./definition";

export function RefundAppeals({
  locale,
  user,
  platform,
}: {
  locale: CountryLanguage;
  user: JwtPayloadType;
  platform: Platform;
}): JSX.Element | null {
  const logger = useLogger();
  if (user.isPublic) {
    return null;
  }
  return (
    <Div id={REFUND_APPEAL_ANCHOR} className="scroll-mt-24">
      <EndpointsPage
        endpoint={definitions}
        forceMethod="GET"
        endpointOptions={{ read: { initialState: { page: 1 } } }}
        user={user}
        locale={locale}
        platform={platform}
        logger={logger}
      />
    </Div>
  );
}
