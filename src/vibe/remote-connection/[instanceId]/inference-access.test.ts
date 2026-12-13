import { describe, expect, it } from "bun:test";

import {
  ApiUnlockHold,
  ApiUnlockSource,
  ApiVerificationKind,
  ApiVerificationStatus,
} from "@/api-keys/unlock/enum";
import { apiUnlockStatusSchema } from "@/api-keys/unlock/schema";

import { projectRemoteInferenceAccess } from "./inference-access";

const remoteUrl = "http://remote.example.test:3002/";
const locale = "pl-PL";
const unlocksAt = "2026-12-27T15:00:00.000Z";
const verificationUrl = `${remoteUrl}${locale}/user/api-keys?verify=1`;
const status = apiUnlockStatusSchema.parse({
  unlocked: false,
  source: ApiUnlockSource.LOCKED,
  unlocksAt,
  unlocksInHours: 120,
  hold: null,
  waitDays: 14,
  windowCreditLimit: 800,
  windowCreditsUsed: 735,
  trustedCreditsLeft: 21,
  idCheckEnabled: true,
  appealAllowed: false,
  appealAvailableAt: null,
  selfieCode: "TEST-12345",
  selfieCodeExpiresAt: unlocksAt,
  verification: null,
});

describe("remote inference settings", () => {
  it("projects the card and trusted allowance and uses the connected origin", () => {
    expect(projectRemoteInferenceAccess(status, remoteUrl, locale)).toEqual({
      unlocked: false,
      reason: null,
      hold: null,
      remainingCredits: 86,
      unlocksAt,
      verificationAction: "verify",
      verificationUrl,
    });
  });

  it("reports an exhausted allowance and the same automatic unlock time", () => {
    expect(
      projectRemoteInferenceAccess(
        { ...status, windowCreditsUsed: 802, trustedCreditsLeft: 0 },
        remoteUrl,
        locale,
      ),
    ).toMatchObject({ reason: "cap_reached", remainingCredits: 0, unlocksAt });
  });

  it("reports a payment risk hold with zero credits and no automatic unlock", () => {
    expect(
      projectRemoteInferenceAccess(
        {
          ...status,
          hold: ApiUnlockHold.PAYMENT_RISK,
          windowCreditLimit: 0,
          trustedCreditsLeft: 0,
          unlocksAt: null,
        },
        remoteUrl,
        locale,
      ),
    ).toMatchObject({
      reason: "id_check_required",
      hold: ApiUnlockHold.PAYMENT_RISK,
      remainingCredits: 0,
      unlocksAt: null,
      verificationAction: "verify",
    });
  });

  it("offers an appeal after rejection, including when document uploads are off", () => {
    expect(
      projectRemoteInferenceAccess(
        {
          ...status,
          hold: ApiUnlockHold.REJECTED_CHECK,
          unlocksAt: null,
          idCheckEnabled: false,
          appealAllowed: true,
        },
        remoteUrl,
        locale,
      ),
    ).toMatchObject({
      reason: "id_check_required",
      verificationAction: "appeal",
    });
  });

  it("shows status during review or cooldown, or when uploads are off", () => {
    const pending = {
      ...status,
      verification: {
        id: "00000000-0000-4000-8000-000000000001",
        kind: ApiVerificationKind.ID_CHECK,
        status: ApiVerificationStatus.PENDING,
        documentType: null,
        submittedAt: new Date(unlocksAt),
        decidedAt: null,
        rejectReason: null,
      },
    };
    const cooldown = {
      ...status,
      hold: ApiUnlockHold.REJECTED_CHECK,
      appealAvailableAt: new Date(unlocksAt),
    };
    const disabled = { ...status, idCheckEnabled: false };

    for (const waiting of [pending, cooldown, disabled]) {
      expect(
        projectRemoteInferenceAccess(waiting, remoteUrl, locale),
      ).toMatchObject({
        verificationAction: "status",
        verificationUrl,
      });
    }
  });

  it("reports an unlocked account without exposing identity details", () => {
    expect(
      projectRemoteInferenceAccess(
        { ...status, unlocked: true },
        remoteUrl,
        locale,
      ),
    ).toEqual({ unlocked: true });
  });

  it("does not offer a verification URL for an invalid connection origin", () => {
    expect(
      projectRemoteInferenceAccess(status, "file:///invalid", locale),
    ).toBeNull();
  });
});
