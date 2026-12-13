"use client";
import { useLogger } from "next-vibe/ui/hooks/use-logger";
import { useRouter } from "next-vibe/ui/hooks/use-navigation";
import { usePathname } from "next-vibe/ui/hooks/use-pathname";
import { setCookie } from "next-vibe/ui/lib/cookies";
import { setDocumentLang } from "next-vibe/ui/lib/css-vars";
import { assignUrl, getCurrentSearch } from "next-vibe/ui/lib/location";
import { storage } from "next-vibe/ui/lib/storage";
import {
  type JSX,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { z } from "zod";

import { COUNTRY_COOKIE_NAME, LOCALE_COOKIE_NAME } from "@/env/constants";

import { TranslationContext } from "./client";
import {
  isClientLanguageLoaded,
  loadClientLanguage,
  setActiveClientLanguage,
} from "./client-language-switch";
import type { Countries, CountryLanguage, Languages } from "./config";
import {
  allCountries,
  CountryLanguageValues,
  getCountryInfo,
  hasCountryInfo,
} from "./config";
import {
  getLanguageAndCountryFromLocale,
  getLanguageFromLocale,
  htmlLang,
  isCountryCode,
  languageForCountry,
  routeLocaleFor,
} from "./language-utils";

// Translation provider props
interface TranslationProviderProps {
  children: ReactNode;
  currentLocale: CountryLanguage;
}

const routeLocaleSchema = z.enum(CountryLanguageValues);

/**
 * `current` is false during SSR + hydration, true once mounted. A ref, not
 * state: the flag is read only inside the locale setters, and flipping state
 * here re-rendered the whole app (new context value) right after hydration.
 * That sync update reached lazy widgets still loading their chunks, so React
 * replaced their server HTML with empty fallbacks (sidebar and feed blinked).
 */
function useIsMountedRef(): RefObject<boolean> {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
  }, []);
  return mounted;
}

// Translation provider component
export function TranslationProvider({
  children,
  currentLocale,
}: TranslationProviderProps): JSX.Element {
  const pathname = usePathname();
  const router = useRouter();
  const mounted = useIsMountedRef();
  const logger = useLogger();

  // The root loader can be reused during navigation. Prefer the active route.
  const routeLocale =
    routeLocaleSchema.safeParse(pathname?.split("/")[1]).data ?? currentLocale;
  const routeLanguage = getLanguageFromLocale(routeLocale);
  // Browser bundles hold only the languages loaded so far. A route in another
  // language (back/forward, a link to /de-DE/...) keeps the last complete
  // locale on screen until its dictionaries arrive, so nothing flashes English.
  const routeReady = isClientLanguageLoaded(routeLanguage);
  const [readyLocale, setReadyLocale] = useState<CountryLanguage>(routeLocale);
  const shownLocale = routeReady ? routeLocale : readyLocale;
  const { language, country: routeCountry } =
    getLanguageAndCountryFromLocale(shownLocale);
  const [selectedCountry, setSelectedCountry] = useState<Countries | null>(
    null,
  );

  // Countries without their own regional `countryInfo` (e.g. VN, JP, XK) keep
  // using the language's existing canonical route locale (en-GLOBAL, de-DE, ...)
  // while the stored/selected country updates independently. Explicit regional
  // URLs (/en-GB/...) still reflect their URL region.
  const country: Countries =
    selectedCountry !== null &&
    !hasCountryInfo(selectedCountry) &&
    routeLocaleFor(language, selectedCountry) === shownLocale
      ? selectedCountry
      : routeCountry;

  useEffect(() => {
    if (routeReady) {
      setActiveClientLanguage(routeLanguage);
      return undefined;
    }
    const run = { live: true };
    const settle = async (): Promise<void> => {
      const ok = await loadClientLanguage(routeLanguage);
      if (!run.live) {
        return;
      }
      if (!ok) {
        // A dictionary chunk failed: let the server render the page instead.
        logger.warn("Language chunks failed to load, reloading the page", {
          language: routeLanguage,
        });
        assignUrl(`${pathname ?? ""}${getCurrentSearch()}`);
        return;
      }
      setActiveClientLanguage(routeLanguage);
      setReadyLocale(routeLocale);
    };
    void settle();
    return (): void => {
      run.live = false;
    };
  }, [routeReady, routeLanguage, routeLocale, pathname, logger]);

  // Resolve metadata for the active country (configured region or GLOBAL defaults)
  const currentCountry = getCountryInfo(country);

  // Swap the locale segment of the current path, client-side. A language
  // change first loads the new language's dictionaries for every evaluated
  // scope (client-language-switch), so the re-render after the push is fully
  // translated; only a failed chunk falls back to a full navigation.
  const navigateToLocale = (newLocale: CountryLanguage): void => {
    if (!pathname) {
      return;
    }
    const pathSegments = pathname.split("/");
    if (pathSegments.length > 1 && pathSegments[1]) {
      const currentLocaleInPath = pathSegments[1];
      const newPath = `${pathname.replace(
        `/${currentLocaleInPath}`,
        `/${newLocale}`,
      )}${getCurrentSearch()}`;
      const newLanguage = getLanguageFromLocale(newLocale);
      if (newLanguage === language) {
        router.push(newPath, { scroll: false });
        return;
      }
      const switchLanguage = async (): Promise<void> => {
        const ok = await loadClientLanguage(newLanguage);
        if (!ok) {
          logger.warn("Language chunks failed to load, switching by reload", {
            language: newLanguage,
          });
          assignUrl(newPath);
          return;
        }
        setActiveClientLanguage(newLanguage);
        router.push(newPath, { scroll: false });
      };
      void switchLanguage();
    }
  };

  const persistChoice = async (
    nextLanguage: Languages,
    nextCountry: Countries,
  ): Promise<void> => {
    const nextRouteLocale = routeLocaleFor(nextLanguage, nextCountry);
    setSelectedCountry(nextCountry);

    // Store the route-valid locale for middleware negotiation, plus the exact
    // selected ISO country so non-countryInfo selections persist across loads.
    await storage.setItem(LOCALE_COOKIE_NAME, nextRouteLocale, logger);
    await setCookie(LOCALE_COOKIE_NAME, nextRouteLocale, logger);
    await storage.setItem(COUNTRY_COOKIE_NAME, nextCountry, logger);
    await setCookie(COUNTRY_COOKIE_NAME, nextCountry, logger);

    if (nextRouteLocale !== shownLocale) {
      navigateToLocale(nextRouteLocale);
    }
  };

  // Custom setLanguage that also updates the URL and cookies
  const setLanguage = async (lang: Languages): Promise<void> => {
    if (!mounted.current) {
      return;
    }
    await persistChoice(lang, country);
  };

  // Custom setCountry that also updates localStorage and cookies
  const setCountry = async (newCountry: Countries): Promise<void> => {
    if (!mounted.current) {
      return;
    }
    await persistChoice(language, newCountry);
  };

  // Function to change both country and language at once
  const changeLocale = async (
    newCountry: Countries,
    preferredLanguage: Languages = language,
  ): Promise<void> => {
    if (!mounted.current) {
      return;
    }
    const info = getCountryInfo(newCountry);
    await persistChoice(
      languageForCountry(info, preferredLanguage),
      newCountry,
    );
  };

  // Exact language + region pair, one storage write, one navigation when needed
  const setLocale = async (newLocale: CountryLanguage): Promise<void> => {
    if (!mounted.current) {
      return;
    }
    const { language: nextLanguage, country: nextCountry } =
      getLanguageAndCountryFromLocale(newLocale);
    await persistChoice(nextLanguage, nextCountry);
  };

  useEffect(() => {
    setDocumentLang(htmlLang(shownLocale), "ltr");
  }, [shownLocale]);

  // Restore any saved non-countryInfo country preference and seed locale when missing.
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    async function initializeLocale(): Promise<void> {
      const savedCountry = await storage.getItem(COUNTRY_COOKIE_NAME, logger);
      if (isCountryCode(savedCountry)) {
        setSelectedCountry(savedCountry);
      }
      // Only save to localStorage if no preference exists (respect existing localStorage)
      const savedLocale = await storage.getItem(LOCALE_COOKIE_NAME, logger);
      if (!savedLocale && routeLocale) {
        await storage.setItem(LOCALE_COOKIE_NAME, routeLocale, logger);
        await setCookie(LOCALE_COOKIE_NAME, routeLocale, logger);
      }
    }
    void initializeLocale();
  }, [routeLocale, logger]);

  return (
    <TranslationContext.Provider
      value={{
        language,
        country,
        setLanguage: (lang: Languages): void => {
          void setLanguage(lang);
        },
        setCountry: (newCountry: Countries): void => {
          void setCountry(newCountry);
        },
        locale: shownLocale,
        countries: allCountries,
        currentCountry,
        changeLocale: (
          newCountry: Countries,
          preferredLanguage?: Languages,
        ): void => {
          void changeLocale(newCountry, preferredLanguage);
        },
        setLocale: (newLocale: CountryLanguage): void => {
          void setLocale(newLocale);
        },
      }}
    >
      {children}
    </TranslationContext.Provider>
  );
}
