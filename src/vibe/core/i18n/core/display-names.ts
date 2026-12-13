/**
 * Display names for ISO language, region and locale codes, localized to a
 * viewer's or mail's locale via Intl.DisplayNames.
 *
 * - "GLOBAL" resolves to the translated word "Global" in the display locale.
 * - Unknown or malformed codes fall back to the original code verbatim.
 */

import { scopedTranslation } from "../shared";
import type { CountryLanguage } from "./config";
import { getLanguageFromLocale, toIntlLocale } from "./language-utils";

interface DisplayNamePair {
  language: Intl.DisplayNames;
  region: Intl.DisplayNames;
}

const displayNamesCache = new Map<string, DisplayNamePair>();

function getDisplayNames(displayLocale: CountryLanguage): DisplayNamePair {
  const intlLocale = toIntlLocale(displayLocale);
  const cached = displayNamesCache.get(intlLocale);
  if (cached) {
    return cached;
  }
  const pair: DisplayNamePair = {
    language: new Intl.DisplayNames([intlLocale], {
      type: "language",
      fallback: "none",
    }),
    region: new Intl.DisplayNames([intlLocale], {
      type: "region",
      fallback: "none",
    }),
  };
  displayNamesCache.set(intlLocale, pair);
  return pair;
}

function capitalizeFirst(
  value: string,
  displayLocale: CountryLanguage,
): string {
  if (!value) {
    return value;
  }
  const displayLanguage = getLanguageFromLocale(displayLocale);
  return value.charAt(0).toLocaleUpperCase(displayLanguage) + value.slice(1);
}

function lookupLanguageName(
  code: string,
  displayLocale: CountryLanguage,
): string | undefined {
  try {
    const raw = getDisplayNames(displayLocale).language.of(code);
    return raw ? capitalizeFirst(raw, displayLocale) : undefined;
  } catch {
    return undefined;
  }
}

function lookupRegionName(
  code: string,
  displayLocale: CountryLanguage,
): string | undefined {
  const upper = code.toUpperCase();
  if (upper === "GLOBAL") {
    return scopedTranslation.scopedT(displayLocale).t("regions.global");
  }
  // CLDR maps ZZ to "Unknown Region" rather than returning undefined.
  if (upper === "ZZ") {
    return undefined;
  }
  try {
    return getDisplayNames(displayLocale).region.of(upper);
  } catch {
    return undefined;
  }
}

/**
 * Full country or region name in the display locale:
 * "CZ" -> "Czechia" (en) / "Tschechien" (de), "GLOBAL" -> "Global",
 * unknown codes fall back to the original code.
 */
export function formatCountryDisplayName(
  code: string | null | undefined,
  displayLocale: CountryLanguage,
): string {
  const trimmed = code?.trim() ?? "";
  if (!trimmed) {
    return "";
  }
  return lookupRegionName(trimmed, displayLocale) ?? trimmed;
}

/**
 * Full language name in the display locale:
 * "en" -> "English" (en) / "Englisch" (de), unknown codes fall back to code.
 */
export function formatLanguageDisplayName(
  code: string | null | undefined,
  displayLocale: CountryLanguage,
): string {
  const trimmed = code?.trim() ?? "";
  if (!trimmed) {
    return "";
  }
  return lookupLanguageName(trimmed, displayLocale) ?? trimmed;
}

/**
 * Full locale display name in the display locale:
 * "en-GLOBAL" -> "English (Global)" (en) / "Englisch (Global)" (de),
 * "es-ES" -> "Español (España)" (es), "en" -> "English",
 * unknown codes fall back to the original code.
 */
export function formatLocaleDisplayName(
  localeCode: string | null | undefined,
  displayLocale: CountryLanguage,
): string {
  const trimmed = localeCode?.trim() ?? "";
  if (!trimmed) {
    return "";
  }
  const parts = trimmed.split(/[-_]/u);
  if (parts.length === 1) {
    return lookupLanguageName(trimmed, displayLocale) ?? trimmed;
  }
  if (parts.length === 2) {
    const [languagePart, regionPart] = parts;
    if (!languagePart || !regionPart) {
      return trimmed;
    }
    const languageName = lookupLanguageName(languagePart, displayLocale);
    const regionName = lookupRegionName(regionPart, displayLocale);
    if (!languageName && !regionName) {
      return trimmed;
    }
    return `${languageName ?? languagePart} (${regionName ?? regionPart})`;
  }
  return (
    lookupLanguageName(trimmed.replaceAll("_", "-"), displayLocale) ?? trimmed
  );
}

/**
 * Combined "Locale / country" display value in the display locale:
 * ("en-GLOBAL", "CZ", "en-GLOBAL") -> "English (Global) / Czechia",
 * ("en-GLOBAL", "CZ", "de-DE") -> "Englisch (Global) / Tschechien".
 */
export function formatLocaleAndCountryDisplayName(
  localeCode: string | null | undefined,
  countryCode: string | null | undefined,
  displayLocale: CountryLanguage,
): string {
  return [
    formatLocaleDisplayName(localeCode, displayLocale),
    formatCountryDisplayName(countryCode, displayLocale),
  ]
    .filter(Boolean)
    .join(" / ");
}
