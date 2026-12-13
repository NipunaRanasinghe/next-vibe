"use client";
import { useTranslation } from "next-vibe/core/i18n/core/client";
import { preloadClientLanguage } from "next-vibe/core/i18n/core/client-language-switch";
import type {
  Countries,
  CountryLanguage,
  Languages,
} from "next-vibe/core/i18n/core/config";
import { routeLocaleFor } from "next-vibe/core/i18n/core/language-utils";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { Button } from "next-vibe/ui/components/button";
import { Div, type DivRefObject } from "next-vibe/ui/components/div";
import { Check } from "next-vibe/ui/components/icons/Check";
import { Li } from "next-vibe/ui/components/li";
import { Span } from "next-vibe/ui/components/span";
import { Ul } from "next-vibe/ui/components/ul";
import { useLogger } from "next-vibe/ui/hooks/use-logger";
import { getElementById } from "next-vibe/ui/lib/dom";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import type { JSX } from "react";
import {
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { scopedTranslation } from "./i18n";
import { getLocaleModel, type RegionEntry } from "./model";
import { CurrencyTag, SearchField, SectionLabel } from "./parts";
import {
  forgetPickerSnapshot,
  type PickerSnapshot,
  rememberPickerSnapshot,
} from "./reopen";
import { useLocaleChoice } from "./use-locale-choice";

export interface PanelProps {
  locale: CountryLanguage;
  user: JwtPayloadType;
  /**
   * Host close hook. Picks apply in place (no reload) and the picker stays
   * open, so the panel itself never calls it; hosts keep it for their own
   * close buttons.
   */
  onDone?: () => void;
  /**
   * Host id from `usePickerReopen`. Set when the host can reopen the picker
   * after a remount (Next.js `[locale]` layout); omit for hosts that cannot.
   */
  hostId?: string;
  /** Snapshot taken right before the switch that remounted this host. */
  restore?: PickerSnapshot | null;
}

/** Rapid clicks within this window collapse into one switch (the last pick). */
const APPLY_DEBOUNCE_MS = 250;

/**
 * Language + region picker: two panes side by side, like a settings window.
 * Languages on the left, regions (with their own filter) on the right, both
 * always visible. Narrow containers stack the panes: language buttons on top,
 * regions below.
 */
export function LocalePickerPanel({
  locale,
  user,
  hostId,
  restore,
}: PanelProps): JSX.Element {
  const { t } = scopedTranslation.scopedT(locale);
  const logger = useLogger();
  const listRef = useRef<DivRefObject>(null);
  const lastFocusId = useRef<string | null>(restore?.focusId ?? null);
  const queryRef = useRef(restore?.query ?? "");
  const { country: contextCountry, locale: contextLocale } = useTranslation();
  const activeCountry = contextLocale === locale ? contextCountry : undefined;
  const model = getLocaleModel(locale, activeCountry);
  const { choose } = useLocaleChoice(locale, user);
  // Every pick applies in place right away: the language switch is a
  // client-side navigation (no reload), so the open picker re-renders in the
  // picked language and stays open. Rapid clicks are debounced so only the
  // last pick navigates. Hovering or picking a language warms its chunks.
  const [pendingLanguage, setPendingLanguage] = useState(model.language);
  const [pendingCountry, setPendingCountry] = useState(model.country);
  const latest = useRef({ language: pendingLanguage, country: pendingCountry });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (timer.current === undefined) {
      setPendingLanguage(model.language);
      setPendingCountry(model.country);
      latest.current = { language: model.language, country: model.country };
    }
  }, [model.language, model.country]);
  const apply = useCallback((): void => {
    timer.current = undefined;
    const { language, country } = latest.current;
    if (hostId && routeLocaleFor(language, country) !== locale) {
      // The Next.js build remounts the layout on a route locale change: let
      // the host reopen the picker in place (see reopen.ts).
      rememberPickerSnapshot(
        {
          host: hostId,
          focusId: lastFocusId.current,
          scrollTop: listRef.current?.scrollTop ?? 0,
          query: queryRef.current,
        },
        logger,
      );
    }
    choose(language, country);
  }, [choose, hostId, locale, logger]);
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  }, [apply]);
  // Closing the picker inside the debounce window still applies the pick,
  // without asking the host to reopen it.
  useEffect(() => {
    const ref = applyRef;
    const pendingTimer = timer;
    const focus = lastFocusId;
    return (): void => {
      if (pendingTimer.current !== undefined) {
        clearTimeout(pendingTimer.current);
        focus.current = null;
        ref.current();
        forgetPickerSnapshot(logger);
      }
    };
  }, [logger]);
  // Still mounted after the locale changed: no remount happened (TanStack),
  // so the snapshot is not needed and must not reopen a later picker.
  const mountedLocale = useRef(locale);
  useEffect(() => {
    if (mountedLocale.current !== locale) {
      mountedLocale.current = locale;
      forgetPickerSnapshot(logger);
    }
  }, [locale, logger]);
  const pick = (
    language: Languages,
    country: Countries,
    focusId: string,
  ): void => {
    lastFocusId.current = focusId;
    latest.current = { language, country };
    preloadClientLanguage(language);
    setPendingLanguage(language);
    setPendingCountry(country);
    if (timer.current !== undefined) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      applyRef.current();
    }, APPLY_DEBOUNCE_MS);
  };
  const [query, setQueryState] = useState(restore?.query ?? "");
  const setQuery = (value: string): void => {
    queryRef.current = value;
    setQueryState(value);
  };
  // The full region list is ~200 rows. Rendering it in the tap that opens the
  // picker kept the sheet from painting (INP ~190 ms on a mid-range phone):
  // paint languages + featured regions first, the long tail in a transition.
  const [showRest, setShowRest] = useState(false);
  useEffect(() => {
    startTransition(() => setShowRest(true));
  }, []);
  // After a remount (reopen.ts): restore the region scroll and the focused
  // pick once the full list has rendered.
  const restored = useRef(false);
  useEffect(() => {
    if (!restore || restored.current || !showRest) {
      return;
    }
    restored.current = true;
    listRef.current?.scrollTo({ top: restore.scrollTop });
    if (restore.focusId) {
      getElementById(restore.focusId)?.focus();
    }
  }, [restore, showRest]);
  const idPrefix = hostId ?? "locale-picker";
  const currentRegion =
    model.regions.find((region) => region.code === pendingCountry) ??
    model.currentRegion;

  const featuredList = model.featuredFor(pendingLanguage);
  const featured = featuredList.some(
    (region) => region.code === currentRegion.code,
  )
    ? featuredList
    : [currentRegion, ...featuredList];
  const shownCodes = new Set(featured.map((region) => region.code));
  const rest = model.regions.filter((region) => !shownCodes.has(region.code));
  const matches = model.filterRegions(query);

  const regionRow = (region: RegionEntry): JSX.Element => {
    const isCurrent = region.code === currentRegion.code;
    return (
      <Button
        key={region.code}
        id={`${idPrefix}-region-${region.code}`}
        variant="ghost"
        size="unset"
        aria-current={isCurrent ? "true" : undefined}
        aria-label={`${region.name}, ${t("pricesIn", { currency: region.currency })}`}
        onClick={() => {
          pick(
            pendingLanguage,
            region.code,
            `${idPrefix}-region-${region.code}`,
          );
        }}
        className={cn(
          "flex h-10 w-full min-w-0 items-center gap-2.5 rounded-md px-3 text-left text-sm hover:bg-muted",
          isCurrent &&
            "bg-primary/15 font-semibold text-foreground hover:bg-primary/15",
        )}
      >
        <Span className="text-base leading-none">{region.flag}</Span>
        <Span className="min-w-0 flex-1 truncate">{region.name}</Span>
        {isCurrent && <Check className="h-4 w-4 shrink-0 text-primary" />}
        <CurrencyTag region={region} />
      </Button>
    );
  };

  return (
    <Div className="@container flex min-h-0 w-full flex-1 flex-col">
      <Div className="flex min-h-0 flex-1 flex-col @[34rem]:flex-row">
        {/* Language pane */}
        <Div
          className={cn(
            "shrink-0 border-b border-border p-3 @[34rem]:block @[34rem]:w-48 @[34rem]:border-b-0 @[34rem]:border-r @[34rem]:bg-muted/40",
            // Phone/narrow: hand the space to results while filtering
            query && "hidden",
          )}
        >
          <SectionLabel className="px-1 pt-0">{t("language")}</SectionLabel>
          <Ul
            aria-label={t("language")}
            className="grid list-none grid-cols-3 gap-1.5 @[34rem]:grid-cols-1 @[34rem]:gap-0.5"
          >
            {model.languages.map((entry) => {
              const active = entry.code === pendingLanguage;
              return (
                <Li key={entry.code} className="flex">
                  <Button
                    id={`${idPrefix}-lang-${entry.code}`}
                    variant="outline"
                    size="unset"
                    aria-current={active ? "true" : undefined}
                    title={entry.localName}
                    onMouseEnter={() => {
                      preloadClientLanguage(entry.code);
                    }}
                    onClick={() => {
                      pick(
                        entry.code,
                        pendingCountry,
                        `${idPrefix}-lang-${entry.code}`,
                      );
                    }}
                    className={cn(
                      "relative flex h-9 w-full items-center justify-center rounded-md px-2 text-sm hover:bg-muted @[34rem]:justify-start @[34rem]:border-transparent @[34rem]:bg-transparent @[34rem]:px-3",
                      active &&
                        "border-primary bg-primary/15 font-semibold text-foreground hover:bg-primary/15 @[34rem]:border-transparent @[34rem]:bg-primary/15",
                    )}
                  >
                    {active && (
                      <Span className="absolute bottom-2 left-0 top-2 hidden w-0.5 rounded-full bg-primary @[34rem]:block" />
                    )}
                    {entry.nativeName}
                  </Button>
                </Li>
              );
            })}
          </Ul>
        </Div>

        {/* Region pane */}
        <Div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Div className="flex items-baseline justify-between gap-2 px-4 pt-3">
            <Span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("region")}
            </Span>
            <Span className="truncate text-[11px] text-muted-foreground">
              {t("regionHint")}
            </Span>
          </Div>
          <Div className="px-3 pb-1 pt-2">
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder={t("searchRegions")}
            />
          </Div>
          <Div
            ref={listRef}
            className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
          >
            {query ? (
              matches.length === 0 ? (
                <Div className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {t("noResults")}
                </Div>
              ) : (
                <Div className="flex flex-col">{matches.map(regionRow)}</Div>
              )
            ) : (
              <>
                <Div className="flex flex-col">{featured.map(regionRow)}</Div>
                <Div className="mx-3 my-1.5 border-t border-border" />
                {showRest && (
                  <Div className="flex flex-col">{rest.map(regionRow)}</Div>
                )}
              </>
            )}
          </Div>
        </Div>
      </Div>
    </Div>
  );
}
