// CLI: OTP input has no terminal equivalent - return null

import type {
  InputOTPGroupProps,
  InputOTPProps,
  InputOTPSeparatorProps,
  InputOTPSlotProps,
} from "../../web/components/input-otp";

export type {
  InputOTPGroupProps,
  InputOTPProps,
  InputOTPSeparatorProps,
  InputOTPSlotProps,
  OTPContextValue,
} from "../../web/components/input-otp";

export const InputOTP: (props: InputOTPProps) => null = (): null => null;

export const InputOTPGroup: (props: InputOTPGroupProps) => null = (): null =>
  null;

export const InputOTPSlot: (props: InputOTPSlotProps) => null = (): null =>
  null;

export const InputOTPSeparator: (
  props: InputOTPSeparatorProps,
) => null = (): null => null;
