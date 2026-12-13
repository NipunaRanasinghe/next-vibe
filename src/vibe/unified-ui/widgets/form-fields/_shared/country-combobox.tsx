"use client";

import { Button } from "next-vibe/ui/components/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "next-vibe/ui/components/command";
import { FormControl } from "next-vibe/ui/components/form/form";
import { Check } from "next-vibe/ui/components/icons/Check";
import { ChevronDown } from "next-vibe/ui/components/icons/ChevronDown";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "next-vibe/ui/components/popover";
import { Span } from "next-vibe/ui/components/span";
import type { JSX, RefCallback } from "react";
import { useId, useMemo, useState } from "react";

import {
  countryFlag,
  type CountryLanguage,
  ISO_COUNTRY_CODES,
  type Languages,
} from "../../../../core/i18n/core/config";
import {
  getLanguageFromLocale,
  isCountryCode,
} from "../../../../core/i18n/core/language-utils";
import { getLocalizedCountryName } from "../../../../core/i18n/core/regions";
import { scopedTranslation as uiScopedTranslation } from "../../../../ui/web/i18n";
import { cn } from "../../../_shared/cn";

export interface CountryComboboxOption {
  value: string;
  label: string;
  flag?: string;
  searchText?: string;
  disabled?: boolean;
}

function normalizeQuery(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Full ISO 3166-1 alpha-2 (+ XK) country list localized in the viewer's
 * language via Intl.DisplayNames, sorted by localized name.
 */
export function buildIsoCountryOptions(
  locale: CountryLanguage,
): CountryComboboxOption[] {
  const language = getLanguageFromLocale(locale);
  return ISO_COUNTRY_CODES.map((code) => {
    const label = getLocalizedCountryName(code, language);
    const english = getLocalizedCountryName(code, "en");
    return {
      value: code,
      label,
      flag: countryFlag(code),
      searchText: `${label} ${english} ${code}`,
    };
  }).toSorted((left, right) => left.label.localeCompare(right.label, language));
}

/**
 * Sort any option list containing country codes (e.g. CountriesOptions or
 * [ALL, ...CountriesOptions]) by localized display name in `language`, keeping
 * non-country sentinel options (like "ALL") at the top.
 */
export function sortCountrySelectOptions(
  options: readonly CountryComboboxOption[],
  language: Languages,
): CountryComboboxOption[] {
  const leading: CountryComboboxOption[] = [];
  const countries: CountryComboboxOption[] = [];
  for (const option of options) {
    if (isCountryCode(option.value)) {
      const english =
        option.value === "GLOBAL"
          ? "Global"
          : getLocalizedCountryName(option.value, "en");
      countries.push({
        ...option,
        flag: option.flag ?? countryFlag(option.value),
        searchText:
          option.searchText ?? `${option.label} ${english} ${option.value}`,
      });
    } else {
      leading.push(option);
    }
  }
  countries.sort((left, right) =>
    left.label.localeCompare(right.label, language),
  );
  return [...leading, ...countries];
}

/** Filter country options by localized name, English name, or ISO code. */
export function filterCountryOptions(
  options: readonly CountryComboboxOption[],
  query: string,
): CountryComboboxOption[] {
  const needle = normalizeQuery(query);
  if (!needle) {
    return [...options];
  }
  const exactOrPrefix: CountryComboboxOption[] = [];
  const substring: CountryComboboxOption[] = [];
  for (const option of options) {
    const haystack = normalizeQuery(
      option.searchText ?? `${option.label} ${option.value}`,
    );
    const labelNorm = normalizeQuery(option.label);
    const codeNorm = normalizeQuery(option.value);
    if (
      codeNorm === needle ||
      labelNorm.startsWith(needle) ||
      labelNorm.split(/[\s-]+/).some((word) => word.startsWith(needle))
    ) {
      exactOrPrefix.push(option);
    } else if (haystack.includes(needle)) {
      substring.push(option);
    }
  }
  return [...exactOrPrefix, ...substring];
}

export interface CountryComboboxProps {
  locale: CountryLanguage;
  options: readonly CountryComboboxOption[];
  value: string | undefined;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  id?: string;
  triggerRef?: RefCallback<{ focus: () => void }>;
  className?: string;
  /** Wrap the trigger button in FormControl when rendered inside a FormField. */
  useFormControl?: boolean;
}

export function CountryCombobox({
  locale,
  options,
  value,
  onChange,
  placeholder,
  disabled = false,
  name,
  id,
  triggerRef,
  className,
  useFormControl = false,
}: CountryComboboxProps): JSX.Element {
  const { t: uiT } = uiScopedTranslation.scopedT(locale);
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selectedOption = useMemo(
    () => options.find((option) => option.value === value),
    [options, value],
  );
  const filteredOptions = useMemo(
    () => filterCountryOptions(options, query),
    [options, query],
  );

  const triggerButton = (
    <Button
      id={id}
      name={name}
      ref={triggerRef}
      type="button"
      variant="outline"
      role="combobox" // oxlint-disable-line jsx-a11y/prefer-tag-over-role -- Searchable combobox trigger opens a Popover Command list.
      aria-expanded={open}
      aria-controls={open ? listboxId : undefined}
      disabled={disabled}
      className={cn(
        "flex h-10 w-full items-center justify-between gap-2 px-3 font-normal",
        !selectedOption && "text-muted-foreground",
        className,
      )}
    >
      <Span className="flex min-w-0 items-center gap-2 truncate">
        {selectedOption?.flag && (
          <Span className="shrink-0 text-base leading-none">
            {selectedOption.flag}
          </Span>
        )}
        <Span className="truncate">
          {selectedOption?.label ??
            placeholder ??
            uiT("common.searchCountries")}
        </Span>
      </Span>
      <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
    </Button>
  );

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setQuery("");
        }
      }}
    >
      <PopoverTrigger asChild>
        {useFormControl ? (
          <FormControl>{triggerButton}</FormControl>
        ) : (
          triggerButton
        )}
      </PopoverTrigger>
      <PopoverContent
        className="w-80 max-w-[calc(100vw-2rem)] p-0"
        align="start"
      >
        <Command id={listboxId} shouldFilter={false}>
          <CommandInput
            placeholder={uiT("common.searchCountries")}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-72">
            {filteredOptions.length === 0 ? (
              <CommandEmpty>{uiT("common.noCountryFound")}</CommandEmpty>
            ) : (
              <CommandGroup>
                {filteredOptions.map((option) => {
                  const isSelected = option.value === value;
                  return (
                    <CommandItem
                      key={option.value}
                      value={option.value}
                      disabled={option.disabled}
                      onSelect={() => {
                        onChange(option.value);
                        setOpen(false);
                        setQuery("");
                      }}
                      className="flex items-center justify-between gap-2"
                    >
                      <Span className="flex min-w-0 items-center gap-2 truncate">
                        {option.flag && (
                          <Span className="shrink-0 text-base leading-none">
                            {option.flag}
                          </Span>
                        )}
                        <Span className="truncate">{option.label}</Span>
                      </Span>
                      {isSelected && (
                        <Check className="h-4 w-4 shrink-0 text-primary" />
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
