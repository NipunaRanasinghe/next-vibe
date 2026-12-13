/**
 * Subscription Provider Switch Hooks
 * The subscription status card reads the offer to put the move path before
 * the old processor's portal.
 */

"use client";

import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { useEndpoint } from "next-vibe/unified-ui/hooks/use-endpoint";

import definitions from "./definition";
import { SwitchOfferState } from "./enum";

/**
 * True while this account has a card plan the live switch target can take
 * (or explain). Off (no request) unless `enabled`.
 */
export function useProviderSwitchOffer(
  logger: EndpointLogger,
  user: JwtPayloadType,
  enabled: boolean,
): { live: boolean; pastDue: boolean } {
  const endpoint = useEndpoint(
    definitions,
    {
      read: {
        queryOptions: {
          enabled,
          staleTime: 60 * 1000,
        },
      },
    },
    logger,
    user,
  );
  const data = endpoint.read?.data;
  const live =
    enabled &&
    (data?.offer === SwitchOfferState.AVAILABLE ||
      data?.offer === SwitchOfferState.PLAN_NOT_SUPPORTED);
  return { live, pastDue: live && (data?.pastDue ?? false) };
}
