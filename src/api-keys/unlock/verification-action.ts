import { ApiUnlockHold, ApiVerificationStatus } from "./enum";
import type { ApiUnlockStatus } from "./schema";

export function getApiVerificationAction(
  status: ApiUnlockStatus,
): "verify" | "appeal" | "status" {
  if (
    status.unlocked ||
    status.verification?.status === ApiVerificationStatus.PENDING
  ) {
    return "status";
  }
  if (status.appealAllowed) {
    return "appeal";
  }
  if (
    status.idCheckEnabled &&
    status.hold !== ApiUnlockHold.REJECTED_CHECK &&
    status.verification?.status !== ApiVerificationStatus.REJECTED &&
    status.appealAvailableAt === null
  ) {
    return "verify";
  }
  return "status";
}
