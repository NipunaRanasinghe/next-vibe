"use client";

import skillsDefinitions, {
  type SkillListResponseOutput,
} from "next-vibe/agent/skills/definition";
import { SkillSourceFilter } from "next-vibe/agent/skills/enum";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { Platform } from "next-vibe/platforms/platforms";
import { useLogger } from "next-vibe/ui/hooks/use-logger";
import { useSearchParams } from "next-vibe/ui/hooks/use-navigation";
import { decodeNavigationParams } from "next-vibe/unified-ui/hooks/navigation-url-state";
import { EndpointsPage } from "next-vibe/unified-ui/renderers/web/EndpointsPage";
import type { JSX } from "react";
import { z } from "zod";

const sourceFilterSchema = z.object({
  sourceFilter: z.enum(SkillSourceFilter).optional(),
});

interface SkillsContentProps {
  locale: CountryLanguage;
  user: JwtPayloadType;
  platform: Platform;
  initialData: SkillListResponseOutput | undefined;
}

export default function SkillsContent({
  locale,
  user,
  platform,
  initialData,
}: SkillsContentProps): JSX.Element {
  const logger = useLogger();
  // `?sourceFilter=my` (e.g. from the settings page) opens that tab; the
  // server only prerenders the built-in list, so other tabs fetch fresh.
  const decoded = decodeNavigationParams(
    skillsDefinitions.GET,
    useSearchParams(),
  );
  const parsed = sourceFilterSchema.safeParse(decoded.data);
  const sourceFilter = parsed.success ? parsed.data.sourceFilter : undefined;
  const isDefaultFilter =
    sourceFilter === undefined || sourceFilter === SkillSourceFilter.BUILT_IN;
  return (
    <EndpointsPage
      urlNavigation
      logger={logger}
      endpoint={skillsDefinitions}
      locale={locale}
      user={user}
      platform={platform}
      endpointOptions={{
        read: {
          initialData: isDefaultFilter ? initialData : undefined,
          initialState: isDefaultFilter ? undefined : { sourceFilter },
          queryOptions: {
            staleTime: 60 * 1000,
            refetchOnWindowFocus: false,
          },
        },
      }}
    />
  );
}
