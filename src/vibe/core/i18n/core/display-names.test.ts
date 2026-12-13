import { describe, expect, it } from "bun:test";

import {
  type CountryLanguage,
  defaultLocale,
  LanguagesArr,
} from "./config";
import {
  formatCountryDisplayName,
  formatLanguageDisplayName,
  formatLocaleAndCountryDisplayName,
  formatLocaleDisplayName,
} from "./display-names";

describe("display-names", () => {
  describe("formatCountryDisplayName", () => {
    it("formats ISO country codes in English and German", () => {
      expect(formatCountryDisplayName("CZ", defaultLocale)).toBe("Czechia");
      expect(formatCountryDisplayName("DE", defaultLocale)).toBe("Germany");
      expect(formatCountryDisplayName("US", defaultLocale)).toBe(
        "United States",
      );
      expect(formatCountryDisplayName("cz", defaultLocale)).toBe("Czechia");

      expect(formatCountryDisplayName("CZ", "de-DE")).toBe("Tschechien");
      expect(formatCountryDisplayName("DE", "de-DE")).toBe("Deutschland");
      expect(formatCountryDisplayName("US", "de-DE")).toBe(
        "Vereinigte Staaten",
      );
    });

    it("translates GLOBAL in every supported language", () => {
      expect(formatCountryDisplayName("GLOBAL", "en-GLOBAL")).toBe("Global");
      expect(formatCountryDisplayName("global", "de-DE")).toBe("Global");
      expect(formatCountryDisplayName("GLOBAL", "fr-FR")).toBe("International");
      expect(formatCountryDisplayName("GLOBAL", "it-IT")).toBe("Globale");
      expect(formatCountryDisplayName("GLOBAL", "hi-IN")).toBe("ग्लोबल");

      for (const lang of LanguagesArr) {
        const displayLocale: CountryLanguage = `${lang}-GLOBAL`;
        const label = formatCountryDisplayName("GLOBAL", displayLocale);
        expect(label.length).toBeGreaterThan(0);
        expect(label).not.toBe("GLOBAL");
      }
    });

    it("falls back to the original code for unknown or malformed values", () => {
      expect(formatCountryDisplayName("XX", defaultLocale)).toBe("XX");
      expect(formatCountryDisplayName("ZZ", defaultLocale)).toBe("ZZ");
      expect(formatCountryDisplayName("T1", defaultLocale)).toBe("T1");
      expect(formatCountryDisplayName("INVALID", "de-DE")).toBe("INVALID");
      expect(formatCountryDisplayName("??", defaultLocale)).toBe("??");
      expect(formatCountryDisplayName("", defaultLocale)).toBe("");
      expect(formatCountryDisplayName("   ", defaultLocale)).toBe("");
      expect(formatCountryDisplayName(null, defaultLocale)).toBe("");
      expect(formatCountryDisplayName(undefined, defaultLocale)).toBe("");
    });
  });

  describe("formatLanguageDisplayName", () => {
    it("formats ISO language codes in the target locale", () => {
      expect(formatLanguageDisplayName("en", defaultLocale)).toBe("English");
      expect(formatLanguageDisplayName("de", defaultLocale)).toBe("German");
      expect(formatLanguageDisplayName("en", "de-DE")).toBe("Englisch");
      expect(formatLanguageDisplayName("es", "es-ES")).toBe("Español");
      expect(formatLanguageDisplayName("en", "fr-FR")).toBe("Anglais");
    });

    it("falls back to the original code when unknown", () => {
      expect(formatLanguageDisplayName("xx", defaultLocale)).toBe("xx");
      expect(formatLanguageDisplayName("123", defaultLocale)).toBe("123");
      expect(formatLanguageDisplayName("", defaultLocale)).toBe("");
    });
  });

  describe("formatLocaleDisplayName", () => {
    it("formats language-region locales including GLOBAL", () => {
      expect(formatLocaleDisplayName("en-GLOBAL", "en-GLOBAL")).toBe(
        "English (Global)",
      );
      expect(formatLocaleDisplayName("en-GLOBAL", "de-DE")).toBe(
        "Englisch (Global)",
      );
      expect(formatLocaleDisplayName("es-ES", "es-ES")).toBe(
        "Español (España)",
      );
      expect(formatLocaleDisplayName("en-US", "en-GLOBAL")).toBe(
        "English (United States)",
      );
      expect(formatLocaleDisplayName("en-US", "de-DE")).toBe(
        "Englisch (Vereinigte Staaten)",
      );
      expect(formatLocaleDisplayName("en", "en-GLOBAL")).toBe("English");
    });

    it("falls back cleanly for unknown or partially unknown locales", () => {
      expect(formatLocaleDisplayName("xx-YY", defaultLocale)).toBe("xx-YY");
      expect(formatLocaleDisplayName("xx-ZZ", "de-DE")).toBe("xx-ZZ");
      expect(formatLocaleDisplayName("invalid", defaultLocale)).toBe("invalid");
      expect(formatLocaleDisplayName("en-XX", defaultLocale)).toBe(
        "English (XX)",
      );
      expect(formatLocaleDisplayName("xx-CZ", defaultLocale)).toBe(
        "xx (Czechia)",
      );
      expect(formatLocaleDisplayName("", defaultLocale)).toBe("");
    });
  });

  describe("formatLocaleAndCountryDisplayName", () => {
    it("formats the combined locale and country string in the mail locale", () => {
      expect(
        formatLocaleAndCountryDisplayName("en-GLOBAL", "CZ", "en-GLOBAL"),
      ).toBe("English (Global) / Czechia");
      expect(
        formatLocaleAndCountryDisplayName("en-GLOBAL", "CZ", "de-DE"),
      ).toBe("Englisch (Global) / Tschechien");
      expect(
        formatLocaleAndCountryDisplayName("en-GLOBAL", "", "en-GLOBAL"),
      ).toBe("English (Global)");
      expect(formatLocaleAndCountryDisplayName("", "CZ", "en-GLOBAL")).toBe(
        "Czechia",
      );
      expect(formatLocaleAndCountryDisplayName("", "", "en-GLOBAL")).toBe("");
      expect(
        formatLocaleAndCountryDisplayName("xx-YY", "XX", "en-GLOBAL"),
      ).toBe("xx-YY / XX");
    });
  });
});
