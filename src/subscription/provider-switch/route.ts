/**
 * Subscription Provider Switch Route
 * GET/POST /api/[locale]/subscription/provider-switch
 */

import "server-only";

import { Methods } from "next-vibe/core/definition/enums";
import { endpointsHandler } from "next-vibe/core/route/multi";

import endpoints from "./definition";
import { ProviderSwitchRepository } from "./repository";

export const { GET, POST, tools } = endpointsHandler({
  endpoint: endpoints,
  [Methods.GET]: {
    handler: ({ user, locale, logger, t }) =>
      ProviderSwitchRepository.getOffer(user, locale, logger, t),
  },
  [Methods.POST]: {
    handler: ({ data, user, locale, logger, t }) =>
      ProviderSwitchRepository.startSwitch(
        user,
        locale,
        logger,
        t,
        data.provider,
      ),
  },
});
