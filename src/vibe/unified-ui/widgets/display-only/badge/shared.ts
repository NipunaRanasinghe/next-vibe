/**
 * Badge Widget Shared Logic
 * Platform-agnostic data extraction and processing for badge widget
 */

import type { TranslatedKeyType } from "../../../../core/i18n/core/scoped-translation";
import type { TParams } from "../../../../core/i18n/core/static-types";
import { resolveEnumTone } from "../../../_shared/enum";
import { ENUM_TONE_CLASS } from "../../../_shared/tone";
import type { BadgeEnumOption } from "./types";

export type BadgeValue = string | number | boolean | null | undefined;

/**
 * Tone class for a badge value: the matching option's explicit tone, else
 * the default derived from an enum key value ("enums.x.paid" -> success).
 * Plain text values (no key path) get no tone.
 */
export function findEnumToneClass<TKey extends string>(
  value: BadgeValue,
  enumOptions: BadgeEnumOption<TKey>[] | undefined,
): string | undefined {
  if (typeof value !== "string" || !value.includes(".")) {
    return undefined;
  }
  const option = enumOptions?.find((candidate) => candidate.value === value);
  const tone = resolveEnumTone(value, option?.tone);
  return tone ? ENUM_TONE_CLASS[tone] : undefined;
}

/**
 * Find matching enum option label for a value
 */
export function findEnumLabel<TKey extends string>(
  value: BadgeValue,
  enumOptions: BadgeEnumOption<TKey>[],
  t: (key: TKey, params?: TParams) => TranslatedKeyType,
): string | null {
  for (const option of enumOptions) {
    if (option.value === value) {
      return t(option.label);
    }
  }

  return null;
}
