import type { AllowanceRefusal } from "next-vibe/core/route/response.schema";

/** Stable 402 reasons survive HTTP and stored chat messages. Translate them in the view locale. */
export type CreditPolicyReason =
  | "errorTypes.purchased_model_required"
  | "errorTypes.shared_allowance_reached";

export function creditPolicyReason(
  key: string | undefined,
): CreditPolicyReason | undefined {
  return key === "errorTypes.purchased_model_required" ||
    key === "errorTypes.shared_allowance_reached"
    ? key
    : undefined;
}

/**
 * A daily free-tier refusal the product plans for and explains in place
 * (OutOfCreditsCard shows the reason, the reset time and paid options):
 * the newcomer reserve, the end-of-day taper (lighter models still fit),
 * the caller's own credits held by a reply still running, and a signed-in
 * free user's personal or shared-IP daily share. Pool exhaustion, single-request
 * pool clamps, and guest caps stay warnings in PublicCapRepository.recordEvent,
 * so they are not planned here either.
 */
export function isPlannedAllowanceRefusal(
  allowance: AllowanceRefusal | undefined,
  signedIn: boolean,
): boolean {
  return (
    allowance?.scope === "newcomers" ||
    allowance?.scope === "inFlight" ||
    allowance?.taper === true ||
    (allowance?.scope === "caller" && signedIn)
  );
}
