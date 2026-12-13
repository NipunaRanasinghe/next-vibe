import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { toIntlLocale } from "next-vibe/core/i18n/core/language-utils";

const BINARY_K = 1024;
const BINARY_M = BINARY_K * BINARY_K;
const BINARY_HALF_M = BINARY_M / 2;
const DECIMAL_K = 1_000;
const DECIMAL_M = 1_000_000;

const numberFormats = new Map<string, Intl.NumberFormat>();

function getNumberFormat(
  locale: CountryLanguage,
  maximumFractionDigits: number,
): Intl.NumberFormat {
  const intlLocale = toIntlLocale(locale);
  const key = `${intlLocale}:${String(maximumFractionDigits)}`;
  const cached = numberFormats.get(key);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.NumberFormat(intlLocale, {
    maximumFractionDigits,
  });
  numberFormats.set(key, formatter);
  return formatter;
}

/**
 * Format a model context window or token budget into the conventional compact
 * label ("32K", "64K", "128K", "256K", "1M", "1.05M" / "1,05M").
 *
 * Binary (power-of-two / KiB / MiB) windows divide by 1024 or 1,048,576 so
 * 65,536 renders as "64K" instead of "66K" and 1,048,576 renders as "1M".
 * Exact decimal multiples of 1,000 / 1,000,000 stay decimal so 128,000 renders
 * as "128K" (not "125K") and 1,050,000 renders as "1.05M" (or "1,05M" in de).
 */
export function formatContextWindow(
  tokens: number,
  locale: CountryLanguage,
): string {
  if (!Number.isFinite(tokens) || tokens <= 0) {
    return getNumberFormat(locale, 0).format(0);
  }

  if (tokens >= DECIMAL_M) {
    const millions =
      tokens % DECIMAL_M !== 0 && tokens % BINARY_HALF_M === 0
        ? tokens / BINARY_M
        : tokens / DECIMAL_M;
    return `${getNumberFormat(locale, 2).format(millions)}M`;
  }

  if (tokens >= DECIMAL_K) {
    if (tokens % DECIMAL_K !== 0 && tokens % BINARY_K === 0) {
      return `${getNumberFormat(locale, 0).format(tokens / BINARY_K)}K`;
    }
    if (tokens < 10_000 && tokens % 100 === 0 && tokens % DECIMAL_K !== 0) {
      return `${getNumberFormat(locale, 1).format(tokens / DECIMAL_K)}K`;
    }
    const thousands = Math.round(tokens / DECIMAL_K);
    if (thousands >= DECIMAL_K) {
      return `${getNumberFormat(locale, 0).format(1)}M`;
    }
    return `${getNumberFormat(locale, 0).format(thousands)}K`;
  }

  return getNumberFormat(locale, 0).format(Math.round(tokens));
}
