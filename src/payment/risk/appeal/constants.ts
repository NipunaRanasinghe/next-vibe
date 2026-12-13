import type { CountryLanguage } from "next-vibe/core/i18n/core/config";

export const REFUND_APPEAL_ANCHOR = "protective-refund-appeals";
export const REFUND_APPEAL_PAGE_SIZE = 20;
export const REFUND_APPEAL_MESSAGE_MAX = 2_000;

export function buildProtectiveRefundAppealPath(
  locale: CountryLanguage,
): string {
  return `/${locale}/subscription/history#${REFUND_APPEAL_ANCHOR}`;
}
