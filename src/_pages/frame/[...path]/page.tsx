/**
 * Vibe Frame Page
 *
 * Renders any next-vibe endpoint in isolation for iframe embedding.
 * This is a standard Next.js page - SSR + hydration handled by Next.js.
 *
 * URL: /[locale]/frame/[endpoint_identifier]
 * Query params: data, urlPathParams, theme, frameId, authToken
 *
 * Example: /en-US/frame/contact_POST?theme=dark&frameId=vf-abc123
 */

export const dynamic = "force-dynamic";

import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { NOINDEX_FOLLOW_ROBOTS } from "next-vibe/core/i18n/core/metadata";
import { parseError } from "next-vibe/core/utils/parse-error";
import { AuthRepository } from "next-vibe/identity/auth/repository";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";
import { notFound } from "next-vibe/ui/lib/not-found";
import type { JSX } from "react";
import { z } from "zod";

import { getEndpoint } from "@/generated/endpoints/endpoint";

import { VibeFramePageClient } from "./page-client";

interface FramePageProps {
  params: Promise<{ locale: CountryLanguage; path: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export function generateMetadata(): { robots: typeof NOINDEX_FOLLOW_ROBOTS } {
  return { robots: NOINDEX_FOLLOW_ROBOTS };
}

const themeSchema = z.enum(["light", "dark", "system"]);
const stringRecordSchema = z.record(z.string(), z.string());

export interface VibeFramePageData {
  locale: CountryLanguage;
  endpointId: string;
  frameId: string;
  theme: "light" | "dark" | "system";
  authToken: string | undefined;
  urlPathParams: Record<string, string>;
  data: Record<string, string>;
  user: JwtPayloadType;
  platform: Platform;
}

export async function tanstackLoader({
  params,
  searchParams,
}: FramePageProps): Promise<VibeFramePageData> {
  const { locale, path } = await params;
  const search = await searchParams;

  // The endpoint identifier is the path joined with underscores
  // e.g. /frame/contact_POST -> "contact_POST"
  // e.g. /frame/agent/chat/threads_GET -> "agent_chat_threads_GET"
  const endpointId = path.join("_");
  if ((await getEndpoint(endpointId)) === null) {
    notFound();
  }

  const frameId =
    (typeof search.frameId === "string" ? search.frameId : "") || "";
  const parsedTheme = themeSchema.safeParse(search.theme);
  const theme = parsedTheme.success ? parsedTheme.data : "system";
  const authToken =
    typeof search.authToken === "string" ? search.authToken : undefined;

  const logger = createEndpointLogger(false, locale);

  let urlPathParams: Record<string, string> = {};
  if (typeof search.urlPathParams === "string") {
    try {
      const parsed = stringRecordSchema.safeParse(
        JSON.parse(search.urlPathParams),
      );
      if (parsed.success) {
        urlPathParams = parsed.data;
      }
    } catch (error) {
      // Ignore parse errors - frame renders with no path params
      logger.warn("Frame urlPathParams query param is not valid JSON", {
        page: "frame",
        operation: "parseUrlPathParams",
        endpointPath: path.join("/"),
        error: parseError(error).message,
      });
    }
  }

  let data: Record<string, string> = {};
  if (typeof search.data === "string") {
    try {
      const parsed = stringRecordSchema.safeParse(JSON.parse(search.data));
      if (parsed.success) {
        data = parsed.data;
      }
    } catch (error) {
      // Ignore parse errors - frame renders with no prefilled data
      logger.warn("Frame data query param is not valid JSON", {
        page: "frame",
        operation: "parseData",
        endpointPath: path.join("/"),
        error: parseError(error).message,
      });
    }
  }

  // Resolve user from session cookies (creates lead if needed)
  const user: JwtPayloadType = await AuthRepository.getAuthMinimalUser(
    [],
    { platform: Platform.NEXT_PAGE, locale },
    logger,
  );

  return {
    locale,
    endpointId,
    frameId,
    theme,
    authToken,
    urlPathParams,
    data,
    user,
    platform: Platform.NEXT_PAGE,
  };
}

export function TanstackPage({
  endpointId,
  locale,
  frameId,
  theme,
  authToken,
  urlPathParams,
  data,
  user,
  platform,
}: VibeFramePageData): JSX.Element {
  return (
    <VibeFramePageClient
      endpointId={endpointId}
      locale={locale}
      frameId={frameId}
      theme={theme}
      authToken={authToken}
      urlPathParams={urlPathParams}
      data={data}
      user={user}
      platform={platform}
    />
  );
}

export default async function VibeFramePage({
  params,
  searchParams,
}: FramePageProps): Promise<JSX.Element> {
  const data = await tanstackLoader({ params, searchParams });
  return <TanstackPage {...data} />;
}
