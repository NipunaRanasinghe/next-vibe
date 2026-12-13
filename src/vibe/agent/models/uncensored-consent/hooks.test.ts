import { defaultLocale } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import * as media from "next-vibe/ui/lib/media";
import { apiClient } from "next-vibe/unified-ui/hooks/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_CHAT_MODEL_ID } from "../../ai-stream/constants";
import { ChatModelId } from "../../ai-stream/models";
import uncensoredConsentEndpoints from "./definition";
import {
  canSendWithModel,
  recordUncensoredConsentDecision,
  useUncensoredConsentGate,
} from "./hooks";
import { scopedTranslation } from "./i18n";

const logger = createEndpointLogger(false, defaultLocale);
const { t } = scopedTranslation.scopedT(defaultLocale);

afterEach(() => {
  vi.restoreAllMocks();
  useUncensoredConsentGate.getState().close();
});

describe("recordUncensoredConsentDecision", () => {
  const user = {
    isPublic: true,
    leadId: "00000000-0000-4000-8000-000000000001",
    roles: [UserPermissionRole.PUBLIC],
  } satisfies Parameters<typeof recordUncensoredConsentDecision>[1];
  const rejected = fail({
    message: t("errors.saveFailed"),
    errorType: ErrorResponseTypes.INTERNAL_ERROR,
  });
  const lostResponse = { ...rejected, noHttpResponse: true } as const;
  const pending = {
    consented: false,
    consentedAt: null,
    version: null,
    underage: false,
  };
  const awaitingDecision = success(pending);
  const accepted = success({
    consented: true,
    consentedAt: new Date("2026-01-01T00:00:00.000Z"),
    version: 1,
    underage: false,
  });
  const declined = success({ ...pending, underage: true });

  beforeEach(() => {
    vi.spyOn(media, "isOnline").mockReturnValue(true);
  });

  it("completes a decision already confirmed by the server after a lost response", async () => {
    const mutate = vi.spyOn(apiClient, "mutate").mockResolvedValue(lostResponse);
    const fetch = vi.spyOn(apiClient, "fetch").mockResolvedValue(accepted);

    expect(await recordUncensoredConsentDecision(true, user, logger, defaultLocale))
      .toEqual(accepted);
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe(uncensoredConsentEndpoints.GET);
  });

  it("only recovers an underage decision when the server confirms the restriction", async () => {
    const mutate = vi.spyOn(apiClient, "mutate").mockResolvedValue(lostResponse);
    vi.spyOn(apiClient, "fetch").mockResolvedValue(declined);

    expect(await recordUncensoredConsentDecision(false, user, logger, defaultLocale))
      .toEqual(declined);
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("keeps the original failure when the fresh read does not confirm the decision", async () => {
    const mutate = vi.spyOn(apiClient, "mutate").mockResolvedValue(lostResponse);
    const fetch = vi.spyOn(apiClient, "fetch")
      .mockResolvedValueOnce(awaitingDecision)
      .mockResolvedValueOnce(declined)
      .mockResolvedValueOnce(rejected);

    for (let attempt = 0; attempt < 3; attempt++) {
      expect(await recordUncensoredConsentDecision(true, user, logger, defaultLocale))
        .toEqual(lostResponse);
    }
    expect(mutate).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("preserves a received error without reading consent or repeating the write", async () => {
    const mutate = vi.spyOn(apiClient, "mutate").mockResolvedValue(rejected);
    const fetch = vi.spyOn(apiClient, "fetch");

    expect(await recordUncensoredConsentDecision(true, user, logger, defaultLocale))
      .toEqual(rejected);
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps the transport error and skips the read while offline", async () => {
    vi.spyOn(media, "isOnline").mockReturnValue(false);
    const mutate = vi.spyOn(apiClient, "mutate").mockResolvedValue(lostResponse);
    const fetch = vi.spyOn(apiClient, "fetch");

    expect(await recordUncensoredConsentDecision(true, user, logger, defaultLocale))
      .toEqual(lostResponse);
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("canSendWithModel", () => {
  it("opens the composer gate without resend when an under-18 user tries to send on an uncensored model", () => {
    apiClient.updateEndpointData(uncensoredConsentEndpoints.GET, logger, () =>
      success({
        consented: false,
        consentedAt: null,
        version: null,
        underage: true,
      }),
    );

    const allowed = canSendWithModel(ChatModelId.UNCENSORED_LM_V1_2, logger);
    const gate = useUncensoredConsentGate.getState();

    expect(allowed).toBe(false);
    expect(gate.open).toBe(true);
    expect(gate.prompt).toBe("send");
    expect(gate.resendOnAgree).toBe(false);
    expect(gate.modelName).toBeTruthy();
  });

  it("opens the composer gate with resend enabled when an adult has not consented yet", () => {
    apiClient.updateEndpointData(uncensoredConsentEndpoints.GET, logger, () =>
      success({
        consented: false,
        consentedAt: null,
        version: null,
        underage: false,
      }),
    );

    const allowed = canSendWithModel(ChatModelId.UNCENSORED_LM_V1_2, logger);
    const gate = useUncensoredConsentGate.getState();

    expect(allowed).toBe(false);
    expect(gate.open).toBe(true);
    expect(gate.prompt).toBe("send");
    expect(gate.resendOnAgree).toBe(true);
  });

  it("allows mainstream models even when the user declared under 18", () => {
    apiClient.updateEndpointData(uncensoredConsentEndpoints.GET, logger, () =>
      success({
        consented: false,
        consentedAt: null,
        version: null,
        underage: true,
      }),
    );

    const allowed = canSendWithModel(DEFAULT_CHAT_MODEL_ID, logger);
    expect(allowed).toBe(true);
    expect(useUncensoredConsentGate.getState().open).toBe(false);
  });
});
