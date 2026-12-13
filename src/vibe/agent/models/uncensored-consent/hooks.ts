"use client";

/**
 * Uncensored-model consent: client state used outside this endpoint's own
 * widget (chat composer gate, chat settings menu, API keys page).
 */

import { useTranslation } from "next-vibe/core/i18n/core/client";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { isOnline } from "next-vibe/ui/lib/media";
import { apiClient } from "next-vibe/unified-ui/hooks/store";
import { useApiQuery } from "next-vibe/unified-ui/hooks/use-api-query";
import { useCallback, useMemo, useState } from "react";
import { create } from "zustand";

import { type ChatModelId, getChatModelById } from "../../ai-stream/models";
import { isUncensoredContent } from "./constants";
import type { UncensoredConsentStatus } from "./definition";
import uncensoredConsentEndpoints from "./definition";

const STATUS_STALE_MS = 5 * 60 * 1000;

function writeStatusCache(
  status: UncensoredConsentStatus,
  logger: EndpointLogger,
): void {
  apiClient.updateEndpointData(uncensoredConsentEndpoints.GET, logger, () =>
    success(status),
  );
}

/**
 * Consent as the client last saw it: true / false, or null when the status was
 * never loaded (callers then let the server decide).
 */
export function getCachedUncensoredConsent(
  logger: EndpointLogger,
): boolean | null {
  const cached = apiClient.getEndpointData(
    uncensoredConsentEndpoints.GET,
    logger,
  );
  return cached?.success ? cached.data.consented : null;
}

export function getCachedUnderageStatus(logger: EndpointLogger): boolean {
  const cached = apiClient.getEndpointData(
    uncensoredConsentEndpoints.GET,
    logger,
  );
  return cached?.success === true && cached.data.underage;
}

/** The server refused a run for missing consent: remember that locally. */
export function markUncensoredConsentMissing(logger: EndpointLogger): void {
  if (getCachedUnderageStatus(logger)) {
    return;
  }
  writeStatusCache(
    { consented: false, consentedAt: null, version: null, underage: false },
    logger,
  );
}

export interface UseUncensoredConsentReturn {
  /** null while the status is still loading */
  consented: boolean | null;
  consentedAt: Date | null;
  underage: boolean;
  /** Consent stored for an older consent text: ask again */
  isOutdated: boolean;
  isSaving: boolean;
  agree: () => Promise<ResponseType<UncensoredConsentStatus>>;
  declareUnderage: () => Promise<ResponseType<UncensoredConsentStatus>>;
  withdraw: () => Promise<ResponseType<UncensoredConsentStatus>>;
}

export async function recordUncensoredConsentDecision(
  confirm: boolean,
  user: JwtPayloadType,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<ResponseType<UncensoredConsentStatus>> {
  const result = await apiClient.mutate(
    uncensoredConsentEndpoints.POST,
    logger,
    user,
    { confirm },
    undefined,
    locale,
  );
  if (result.success || !result.noHttpResponse || !isOnline()) {
    return result;
  }

  // The write may have arrived without a response. Only a fresh server
  // status matching the requested decision can recover it.
  const status = await apiClient.fetch(
    uncensoredConsentEndpoints.GET,
    logger,
    user,
    undefined,
    undefined,
    locale,
  );
  if (
    status.success &&
    (confirm
      ? status.data.consented && !status.data.underage
      : status.data.underage && !status.data.consented)
  ) {
    logger.info("Consent status confirmed after the submit response was lost");
    return status;
  }
  return result;
}

export function useUncensoredConsent(
  user: JwtPayloadType,
  logger: EndpointLogger,
): UseUncensoredConsentReturn {
  const hasLead = Boolean(user.leadId);
  const query = useApiQuery({
    endpoint: uncensoredConsentEndpoints.GET,
    logger,
    user,
    options: {
      enabled: hasLead,
      staleTime: STATUS_STALE_MS,
      refetchOnWindowFocus: false,
    },
  });
  const { locale } = useTranslation();
  const [isSaving, setIsSaving] = useState(false);
  const status = hasLead ? query.data : undefined;

  const recordDecision = useCallback(
    async (
      confirm: boolean,
    ): Promise<ResponseType<UncensoredConsentStatus>> => {
      setIsSaving(true);
      try {
        const result = await recordUncensoredConsentDecision(
          confirm,
          user,
          logger,
          locale,
        );
        if (result.success) {
          writeStatusCache(result.data, logger);
        }
        return result;
      } finally {
        setIsSaving(false);
      }
    },
    [logger, user, locale],
  );

  const agree = useCallback(() => recordDecision(true), [recordDecision]);
  const declareUnderage = useCallback(
    () => recordDecision(false),
    [recordDecision],
  );

  const withdraw = useCallback(async (): Promise<
    ResponseType<UncensoredConsentStatus>
  > => {
    setIsSaving(true);
    const result = await apiClient.mutate(
      uncensoredConsentEndpoints.DELETE,
      logger,
      user,
      undefined,
      undefined,
      locale,
    );
    setIsSaving(false);
    if (result.success) {
      writeStatusCache(result.data, logger);
    }
    return result;
  }, [logger, user, locale]);

  return useMemo(
    () => ({
      consented: status ? status.consented : null,
      consentedAt: status?.consentedAt ? new Date(status.consentedAt) : null,
      underage: status?.underage ?? false,
      isOutdated: Boolean(status && !status.consented && status.consentedAt),
      isSaving,
      agree,
      declareUnderage,
      withdraw,
    }),
    [status, isSaving, agree, declareUnderage, withdraw],
  );
}

/** Why the consent dialog is open. */
export type UncensoredConsentPrompt =
  /** an uncensored model became active (picker, skill variant, link) */
  | "select"
  /** a send was held back (client check or server refusal) */
  | "send";

interface UncensoredConsentGateState {
  open: boolean;
  prompt: UncensoredConsentPrompt;
  modelName: string | null;
  /** The composer holds a message that should go out right after agreeing */
  resendOnAgree: boolean;
  request: (params: {
    prompt: UncensoredConsentPrompt;
    modelName: string | null;
    resendOnAgree: boolean;
  }) => void;
  close: () => void;
}

/**
 * Global open-state of the consent dialog: the stream hook (outside React
 * render) asks for it, the composer gate renders it.
 */
export const useUncensoredConsentGate = create<UncensoredConsentGateState>(
  (set) => ({
    open: false,
    prompt: "select",
    modelName: null,
    resendOnAgree: false,
    request: ({ prompt, modelName, resendOnAgree }): void =>
      set({ open: true, prompt, modelName, resendOnAgree }),
    close: (): void => set({ open: false, resendOnAgree: false }),
  }),
);

/**
 * Composer pre-send check: true = send now. false = the model is uncensored
 * and this person has not consented; the consent dialog opens and the message
 * goes out right after they agree (the composer keeps the text meanwhile).
 */
export function canSendWithModel(
  modelId: ChatModelId | null | undefined,
  logger: EndpointLogger,
  resendOnAgree = true,
): boolean {
  const model = getChatModelById(modelId);
  if (
    !model ||
    !isUncensoredContent(model.content) ||
    getCachedUncensoredConsent(logger) !== false
  ) {
    return true;
  }
  const underage = getCachedUnderageStatus(logger);
  useUncensoredConsentGate.getState().request({
    prompt: "send",
    modelName: model.name,
    resendOnAgree: underage ? false : resendOnAgree,
  });
  return false;
}

/** Resolve a cold consent cache before the composer creates a thread. */
export async function checkUncensoredConsentBeforeSend(
  modelId: ChatModelId | null | undefined,
  user: JwtPayloadType,
  logger: EndpointLogger,
  locale: CountryLanguage,
  resendOnAgree?: boolean,
): Promise<boolean> {
  if (
    isUncensoredContent(getChatModelById(modelId)?.content) &&
    getCachedUncensoredConsent(logger) === null
  ) {
    const result = await apiClient.fetch(
      uncensoredConsentEndpoints.GET,
      logger,
      user,
      undefined,
      undefined,
      locale,
    );
    if (result.success && getCachedUncensoredConsent(logger) === null) {
      writeStatusCache(result.data, logger);
    }
  }
  return canSendWithModel(modelId, logger, resendOnAgree);
}
