import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";
import { parseAcceptLanguage } from "next-vibe/identity/lead/accept-language";
import { NextRequest } from "next-vibe/ui/lib/request";
import { z } from "zod";

import { getLocaleModel } from "@/_pages/_components/locale-picker/model";
import {
  buildGeoTable,
  decodeGeoTable,
  encodeGeoTable,
  lookupCountry,
} from "@/leads/geo/compact";
import { knownCountry, scorePaymentRisk } from "@/payment/risk/rules";
import { ProductIds, productsRepository } from "@/products/repository-client";
import { getCountryProfile } from "@/tax/compliance/profiles";

import { detectLocale } from "../../../platforms/web/middleware/language";
import {
  buildIsoCountryOptions,
  filterCountryOptions,
  sortCountrySelectOptions,
} from "../../../unified-ui/widgets/form-fields/_shared/country-combobox";
import { languageConfig } from "..";
import {
  allCountries,
  availableCountries,
  CountriesArr,
  CountriesOptions,
  countryFlag,
  type CountryLanguage,
  getCountryInfo,
  hasCountryInfo,
  ISO_COUNTRY_CODES,
  LanguagesArr,
} from "./config";
import {
  getCountryFromLocale,
  isCountryCode,
  isIsoCountryCode,
  routeLocaleFor,
  toIntlLocale,
} from "./language-utils";
import {
  formatCurrency,
  getDefaultTimezone,
} from "./localization-utils";
import {
  getLocalizedCountryName,
  isCountryOptionSet,
  regionalCountryNames,
} from "./regions";
import {
  canonicalSeoLocale,
  SEO_LOCALES,
  seoLanguageAlternates,
} from "./seo-locales";

/**
 * Complete ISO 3166-1 alpha-2 officially assigned set (249 territories) plus XK
 * (Kosovo), verified independently of ISO_COUNTRY_CODES so accidental drops or
 * typos fail immediately.
 */
const EXPECTED_ISO_CODES_COUNT = 250; // 249 officially assigned + XK (Kosovo)

const NON_ISO_CLDR_TWO_LETTER_CODES = new Set([
  // Macro-regions / supranational / unknown / private-use / deprecated CLDR aliases
  "AC",
  "AN",
  "BU",
  "CP",
  "CQ",
  "CS",
  "DD",
  "DG",
  "DY",
  "EA",
  "EU",
  "EZ",
  "FX",
  "HV",
  "IC",
  "NH",
  "NT",
  "QO",
  "RH",
  "SU",
  "TA",
  "TP",
  "UK",
  "UN",
  "VD",
  "XA",
  "XB",
  "YD",
  "YU",
  "ZR",
  "ZZ",
]);

function deriveExpectedIsoPlusXkFromCldr(): string[] {
  const dn = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
  const codes: string[] = [];
  for (let first = 65; first <= 90; first += 1) {
    for (let second = 65; second <= 90; second += 1) {
      const code = String.fromCharCode(first, second);
      if (NON_ISO_CLDR_TWO_LETTER_CODES.has(code)) {
        continue;
      }
      if (dn.of(code)) {
        codes.push(code);
      }
    }
  }
  return codes.toSorted();
}

describe("full world ISO 3166-1 alpha-2 (+ XK) country list", () => {
  it("contains all 249 ISO 3166-1 alpha-2 countries/territories plus XK and GLOBAL", () => {
    const isoCount: number = ISO_COUNTRY_CODES.length;
    const totalCount: number = CountriesArr.length;
    expect(isoCount).toBe(EXPECTED_ISO_CODES_COUNT);
    expect(new Set(ISO_COUNTRY_CODES).size).toBe(EXPECTED_ISO_CODES_COUNT);
    expect(totalCount).toBe(EXPECTED_ISO_CODES_COUNT + 1);
    expect(CountriesArr.includes("GLOBAL")).toBe(true);
    expect(ISO_COUNTRY_CODES.includes("XK")).toBe(true);

    // Cross-check against CLDR/Intl 2-letter region set
    const fromCldr = deriveExpectedIsoPlusXkFromCldr();
    const actualIso: string[] = [...ISO_COUNTRY_CODES].toSorted();
    expect(actualIso).toEqual(fromCldr);

    // Cross-check against system iso-codes package when installed
    const isoJsonPath = "/usr/share/iso-codes/json/iso_3166-1.json";
    if (existsSync(isoJsonPath)) {
      const parsed: { "3166-1": Array<{ alpha_2: string }> } = JSON.parse(
        readFileSync(isoJsonPath, "utf8"),
      );
      const fromOs = [
        ...parsed["3166-1"].map((entry) => entry.alpha_2),
        "XK",
      ].toSorted();
      expect(actualIso).toEqual(fromOs);
    }
  });

  it("resolves localized Intl.DisplayNames for every ISO code in all 10 app languages", () => {
    for (const language of LanguagesArr) {
      const names = regionalCountryNames(language);
      for (const code of ISO_COUNTRY_CODES) {
        const displayName = getLocalizedCountryName(code, language);
        expect(displayName.length, `${language}:${code}`).toBeGreaterThan(0);
        expect(displayName, `${language}:${code}`).not.toBe(code);
        if (
          code !== "DE" &&
          code !== "PL" &&
          code !== "FR" &&
          code !== "US"
        ) {
          const key = code.toLowerCase();
          expect(
            Object.entries(names).find(([k]) => k === key)?.[1],
            `${language}:regionalCountryNames.${key}`,
          ).toBe(displayName);
        }
      }
    }

    // Spot-check localization (never hardcoded English)
    expect(getLocalizedCountryName("DE", "en")).toBe("Germany");
    expect(getLocalizedCountryName("DE", "de")).toBe("Deutschland");
    expect(getLocalizedCountryName("AT", "en")).toBe("Austria");
    expect(getLocalizedCountryName("AT", "de")).toBe("Österreich");
    expect(getLocalizedCountryName("EG", "en")).toBe("Egypt");
    expect(getLocalizedCountryName("EG", "de")).toBe("Ägypten");
    expect(getLocalizedCountryName("JP", "it")).toBe("Giappone");
    expect(getLocalizedCountryName("XK", "en")).toBe("Kosovo");
    expect(getLocalizedCountryName("VN", "en")).toBe("Vietnam");
  });

  it("exposes all countries in CountriesOptions, allCountries, and flag helpers", () => {
    expect(CountriesOptions.length).toBe(CountriesArr.length);
    expect(allCountries.length).toBe(CountriesArr.length);
    expect(countryFlag("GLOBAL")).toBe("🌐");
    expect(countryFlag("NG")).toBe("🇳🇬");
    expect(countryFlag("KE")).toBe("🇰🇪");
    expect(countryFlag("VN")).toBe("🇻🇳");
    expect(countryFlag("AR")).toBe("🇦🇷");
    expect(countryFlag("XK")).toBe("🇽🇰");
  });
});

describe("country selector models and searchable options", () => {
  it("shows every country in LocalePicker sorted by localized name in en and de", () => {
    const enModel = getLocaleModel("en-GLOBAL");
    const deModel = getLocaleModel("de-DE");

    expect(enModel.regions.length).toBe(CountriesArr.length);
    expect(deModel.regions.length).toBe(CountriesArr.length);

    for (const code of ["NG", "KE", "VN", "AR", "XK", "JP", "NL"] as const) {
      expect(enModel.regions.some((r) => r.code === code)).toBe(true);
      expect(deModel.regions.some((r) => r.code === code)).toBe(true);
    }

    // Verify localized sorting
    const enNames = enModel.regions.map((r) => r.name);
    expect(enNames).toEqual(
      enNames.toSorted((a, b) => a.localeCompare(b, "en")),
    );
    const deNames = deModel.regions.map((r) => r.name);
    expect(deNames).toEqual(
      deNames.toSorted((a, b) => a.localeCompare(b, "de")),
    );

    // Searchable by localized name, accent-folded name, English name, and ISO code
    expect(enModel.filterRegions("Vietnam")[0]?.code).toBe("VN");
    expect(enModel.filterRegions("XK")[0]?.code).toBe("XK");
    expect(enModel.filterRegions("Kosovo")[0]?.code).toBe("XK");
    expect(deModel.filterRegions("Osterreich")[0]?.code).toBe("AT");
    expect(deModel.filterRegions("Agypten")[0]?.code).toBe("EG");
    expect(deModel.filterRegions("Kenia")[0]?.code).toBe("KE");
    expect(deModel.filterRegions("VN").some((r) => r.code === "VN")).toBe(true);

    // Selected non-countryInfo country reflects cleanly without changing route locale
    const enVietnam = getLocaleModel("en-GLOBAL", "VN");
    expect(enVietnam.country).toBe("VN");
    expect(enVietnam.currentRegion.code).toBe("VN");
    expect(enVietnam.currentRegion.flag).toBe("🇻🇳");
    expect(enVietnam.currentRegion.currency).toBe("USD");
  });

  it("provides full sorted localized ISO options for form country selectors", () => {
    const enOptions = buildIsoCountryOptions("en-GLOBAL");
    const deOptions = buildIsoCountryOptions("de-DE");

    expect(enOptions.length).toBe(ISO_COUNTRY_CODES.length);
    expect(deOptions.length).toBe(ISO_COUNTRY_CODES.length);
    expect(enOptions.some((opt) => opt.value === "GLOBAL")).toBe(false);
    expect(enOptions.some((opt) => opt.value === "XK")).toBe(true);
    expect(enOptions.some((opt) => opt.value === "VN")).toBe(true);

    expect(enOptions.map((o) => o.label)).toEqual(
      enOptions.map((o) => o.label).toSorted((a, b) => a.localeCompare(b, "en")),
    );
    expect(deOptions.map((o) => o.label)).toEqual(
      deOptions.map((o) => o.label).toSorted((a, b) => a.localeCompare(b, "de")),
    );

    expect(filterCountryOptions(deOptions, "Agypten")[0]?.value).toBe("EG");
    expect(filterCountryOptions(enOptions, "XK")[0]?.value).toBe("XK");
    expect(filterCountryOptions(deOptions, "VN")[0]?.value).toBe("VN");

    // CountriesOptions detection + sorting keeps sentinel ALL first
    expect(isCountryOptionSet(CountriesOptions)).toBe(true);
    expect(
      isCountryOptionSet([
        { value: "ALL", label: "all" },
        ...CountriesOptions,
      ]),
    ).toBe(true);
    expect(isCountryOptionSet([{ value: "A", label: "a" }])).toBe(false);

    const sortedWithAll = sortCountrySelectOptions(
      [
        { value: "ALL", label: "All countries" },
        ...CountriesOptions.map((opt) => ({
          value: opt.value,
          label: getLocalizedCountryName(opt.value, "de"),
        })),
      ],
      "de",
    );
    expect(sortedWithAll[0]?.value).toBe("ALL");
    expect(sortedWithAll.length).toBe(CountriesArr.length + 1);
  });
});

describe("country detection for new and existing ISO codes", () => {
  it("accepts NG, KE, VN, AR, XK in geo IP table, Accept-Language, payment risk, and Zod schemas", async () => {
    const csv = [
      "198.51.100.0,198.51.100.31,NG",
      "198.51.100.32,198.51.100.63,KE",
      "198.51.100.64,198.51.100.95,VN",
      "198.51.100.96,198.51.100.127,AR",
      "198.51.100.128,198.51.100.159,XK",
    ].join("\n");
    const table = decodeGeoTable(encodeGeoTable(await buildGeoTable(csv)));
    expect(table).not.toBeNull();
    if (table) {
      expect(lookupCountry(table, "198.51.100.1")).toBe("NG");
      expect(lookupCountry(table, "198.51.100.40")).toBe("KE");
      expect(lookupCountry(table, "198.51.100.70")).toBe("VN");
      expect(lookupCountry(table, "198.51.100.100")).toBe("AR");
      expect(lookupCountry(table, "198.51.100.140")).toBe("XK");
    }

    const countrySchema = z.enum(CountriesArr);
    for (const code of ["NG", "KE", "VN", "AR", "XK"] as const) {
      expect(countrySchema.safeParse(code).success).toBe(true);
      expect(isCountryCode(code)).toBe(true);
      expect(isIsoCountryCode(code)).toBe(true);
      expect(getCountryFromLocale(`en-${code}`)).toBe(code);
      expect(knownCountry(code)).toBe(code);
    }

    // Accept-Language preserves region tags for all ISO codes
    expect(
      parseAcceptLanguage("vi-VN,en-NG;q=0.9,sq-XK;q=0.8"),
    ).toEqual({
      primary: "vi",
      top: "vi-VN,en-NG,sq-XK",
    });
    expect(parseAcceptLanguage("es-AR,en-KE;q=0.8")).toEqual({
      primary: "es",
      top: "es-AR,en-KE",
    });

    // Payment risk treats XK / VN / NG / KE / AR as known countries (never null)
    const riskMismatch = scorePaymentRisk({
      processorScore: null,
      processorRiskLevel: null,
      threeDsVerified: true,
      cardCountry: "US",
      billingCountry: "US",
      accountIpCountry: "XK",
      accountLocaleCountry: "VN",
      emailDisposable: false,
      emailDomainFirstSeenDays: null,
      emailCountry: null,
      billingAddressMismatch: false,
      earlyRisingAttempts: 0,
      usageCredits: null,
      relatedAccounts: 0,
      priorRefunds: 0,
      priorDisputes: 0,
      priorLostFraudDisputes: 0,
    });
    expect(
      riskMismatch.signals.some((signal) => signal.evidence.accountCountry === "XK"),
    ).toBe(true);
  });
});

describe("routing, SEO, defaults and ERP profiles remain unchanged", () => {
  it("keeps SEO_LOCALES and hreflang alternates unchanged and does not add routes for non-countryInfo countries", () => {
    expect(SEO_LOCALES).toEqual([
      "de-DE",
      "pl-PL",
      "fr-FR",
      "it-IT",
      "es-ES",
      "sk-SK",
      "en-GLOBAL",
      "en-GB",
      "en-IN",
      "hi-IN",
      "pt-BR",
      "id-ID",
    ]);

    // Configured countryInfo subset stays unchanged (159 entries)
    expect(availableCountries.length).toBe(159);
    expect(hasCountryInfo("NG")).toBe(true);
    expect(hasCountryInfo("KE")).toBe(true);
    expect(hasCountryInfo("AR")).toBe(true);
    expect(hasCountryInfo("VN")).toBe(false);
    expect(hasCountryInfo("XK")).toBe(false);
    expect(hasCountryInfo("JP")).toBe(false);

    // Non-countryInfo countries keep the language's existing canonical route locale
    expect(routeLocaleFor("en", "VN")).toBe("en-GLOBAL");
    expect(routeLocaleFor("en", "XK")).toBe("en-GLOBAL");
    expect(routeLocaleFor("es", "VN")).toBe("es-ES");
    expect(routeLocaleFor("es", "XK")).toBe("es-ES");
    expect(routeLocaleFor("de", "JP")).toBe("de-DE");
    expect(routeLocaleFor("fr", "VN")).toBe("fr-FR");
    expect(routeLocaleFor("pt", "XK")).toBe("pt-BR");
    expect(routeLocaleFor("id", "VN")).toBe("id-ID");
    expect(routeLocaleFor("hi", "VN")).toBe("hi-IN");

    // Configured countries keep their regional routes
    expect(routeLocaleFor("en", "NG")).toBe("en-NG");
    expect(routeLocaleFor("en", "KE")).toBe("en-KE");
    expect(routeLocaleFor("es", "AR")).toBe("es-AR");
    expect(routeLocaleFor("de", "AT")).toBe("de-AT");

    // Canonical SEO locale for new codes
    expect(canonicalSeoLocale("en-VN")).toBe("en-GLOBAL");
    expect(canonicalSeoLocale("en-XK")).toBe("en-GLOBAL");
    expect(canonicalSeoLocale("es-VN")).toBe("es-ES");
    expect(canonicalSeoLocale("es-XK")).toBe("es-ES");
    expect(canonicalSeoLocale("de-VN")).toBe("de-DE");
    expect(canonicalSeoLocale("en-NG")).toBe("en-GLOBAL");
    expect(canonicalSeoLocale("en-KE")).toBe("en-GLOBAL");
    expect(canonicalSeoLocale("es-AR")).toBe("es-ES");

    // Middleware routing unchanged for non-countryInfo codes
    const supportedLocales: CountryLanguage[] = availableCountries.flatMap(
      ({ languages, code }) =>
        languages.map((language): CountryLanguage => `${language}-${code}`),
    );
    const middlewareOptions = {
      supportedLocales,
      defaultLocale: "en-GLOBAL" as const,
      allowMixedLocales: true,
    };
    const makeReq = (path: string, headers: Record<string, string> = {}) =>
      new NextRequest(new URL(path, "http://localhost:3000"), { headers });

    expect(
      detectLocale(makeReq("/en-VN/story"), middlewareOptions)?.locale,
    ).toBe("en-GLOBAL");
    expect(
      detectLocale(makeReq("/en-XK/story"), middlewareOptions)?.locale,
    ).toBe("en-GLOBAL");
    expect(
      detectLocale(makeReq("/story", { "cf-ipcountry": "VN" }), middlewareOptions)
        ?.locale,
    ).toBe("en-GLOBAL");
    expect(
      detectLocale(makeReq("/story", { "cf-ipcountry": "XK" }), middlewareOptions)
        ?.locale,
    ).toBe("en-GLOBAL");
    expect(
      detectLocale(makeReq("/story", { "cf-ipcountry": "NG" }), middlewareOptions)
        ?.locale,
    ).toBe("en-NG");
    expect(
      detectLocale(makeReq("/story", { "cf-ipcountry": "KE" }), middlewareOptions)
        ?.locale,
    ).toBe("en-KE");
    expect(
      detectLocale(makeReq("/story", { "cf-ipcountry": "AR" }), middlewareOptions)
        ?.locale,
    ).toBe("es-AR");

    const alternates = seoLanguageAlternates("https://unbottled.ai", "story");
    expect(alternates["en-VN"]).toBeUndefined();
    expect(alternates["en-XK"]).toBeUndefined();
    expect(alternates["en-JP"]).toBeUndefined();
  });

  it("provides sensible GLOBAL defaults for currency, timezone, pricing and Intl formatting without countryInfo", () => {
    for (const code of ["VN", "XK", "JP", "NL"] as const) {
      expect(languageConfig.countryInfo[code]).toBeUndefined();
      const info = getCountryInfo(code);
      expect(info.code).toBe(code);
      expect(info.currency).toBe("USD");
      expect(info.symbol).toBe("$");
      expect(info.timezone).toBe("UTC");
      expect(getDefaultTimezone(`en-${code}`)).toBe("UTC");
      expect(toIntlLocale(`en-${code}`)).toBe(`en-${code}`);
      expect(formatCurrency(8, info.currency, `en-${code}`)).toContain("8");
      const sub = productsRepository.getProduct(
        ProductIds.SUBSCRIPTION,
        `en-${code}`,
      );
      expect(sub.currency).toBe("USD");
      expect(sub.price).toBe(8);
    }
  });

  it("keeps ERP country profiles working for existing and newly added countries", () => {
    expect(getCountryProfile("DE").country).toBe("DE");
    expect(getCountryProfile("AT").country).toBe("AT");
    expect(getCountryProfile("SK").country).toBe("SK");
    for (const code of ["NG", "KE", "VN", "AR", "XK"] as const) {
      expect(getCountryProfile(code).country).toBe("XX");
    }
  });
});
