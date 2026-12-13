import type { ProviderFailure, SessionFailure } from "./client";

/** Why a bank authorization could not be completed, as shown to the account owner. */
export const consentFailureReasons = [
  "attemptUnavailable",
  "denied",
  "noLinkedAccounts",
  "forbidden",
  "ledgerAccountUnavailable",
  "bankMismatch",
  "consentExpired",
  "providerUnavailable",
  "providerRejected",
  "applicationAccessDenied",
  "invalidSession",
  "unexpected",
] as const;

export type ConsentFailureReason = (typeof consentFailureReasons)[number];

/** Query parameter the callback adds next to `bankConsent=failed`. */
export const consentFailureParam = "bankConsentReason";

export function parseConsentFailureReason(
  value: string | null,
): ConsentFailureReason | undefined {
  return consentFailureReasons.find((reason) => reason === value);
}

const SESSION_FAILURE_REASONS: Record<
  ProviderFailure["status"] | SessionFailure["status"],
  ConsentFailureReason
> = {
  noLinkedAccounts: "noLinkedAccounts",
  applicationAccessDenied: "applicationAccessDenied",
  redirectNotRegistered: "applicationAccessDenied",
  bankUnavailable: "bankMismatch",
  invalidSession: "invalidSession",
  invalidAuthorizationResponse: "invalidSession",
  authorizationRequestRejected: "providerRejected",
  unavailable: "providerUnavailable",
  directoryUnavailable: "providerUnavailable",
};

/** Map an Enable Banking /sessions failure to what the owner can act on. */
export function sessionFailureReason(
  status: ProviderFailure["status"] | SessionFailure["status"],
): ConsentFailureReason {
  return SESSION_FAILURE_REASONS[status];
}
