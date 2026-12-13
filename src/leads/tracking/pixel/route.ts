// oxlint-disable boilerplate/route-pattern -- Pixel tracking serves raw binary GIF response, cannot use endpointsHandler
import "server-only";

import { coreEnv } from "next-vibe/core/env";
import {
  type CountryLanguage,
  CountryLanguageValues,
  defaultLocale,
} from "next-vibe/core/i18n/core/config";
import { Environment } from "next-vibe/env/env-util";
import { createEndpointLogger } from "next-vibe/logger/server";
/**
 * Email Tracking Pixel Endpoint
 * Handles 1x1 pixel requests for email open tracking
 */
import type { NextRequest } from "next-vibe/ui/lib/request";

import { PixelTrackingRepository } from "./repository";

/**
 * GET Handler
 * Serves tracking pixel and records email open
 *
 * Note: This endpoint returns binary data (GIF image) instead of JSON,
 * so it cannot use the standard apiHandler pattern which expects JSON responses.
 * The interface remains the same but follows the definition and repository pattern.
 */
export const GET = (request: NextRequest): Response => {
  // Extract locale from URL path for logger initialization
  const url = new URL(request.url);
  const pathSegments = url.pathname.split("/");
  const allLocales = Object.values(CountryLanguageValues);
  const matchedLocale = pathSegments
    .map((segment) => allLocales.find((loc) => loc === segment))
    .find((loc): loc is CountryLanguage => loc !== undefined);
  const localeSegment: CountryLanguage = matchedLocale ?? defaultLocale;

  const logger = createEndpointLogger(
    coreEnv.NODE_ENV === Environment.DEVELOPMENT,
    localeSegment,
  );

  return PixelTrackingRepository.handlePixelRequest(
    request,
    logger,
    localeSegment,
  );
};
