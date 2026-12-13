/**
 * Enum Helper Utilities
 *
 * These utilities help create type-safe enums with proper i18n integration
 * and Zod schema generation for the data-driven UI system.
 */

import type { ExtractScopedTranslationKey } from "../../core/i18n/core/scoped-translation";

/**
 * Wrapper function that creates enum-like object where keys map to their values
 * This ensures the enum object maps keys to the values passed in (KEY -> enumMap[KEY])
 * For PostgreSQL enums, we handle this differently in the DB layer
 */
function createEnumObjectWithKeyValues<T extends Record<string, string>>(
  enumMap: T,
): { readonly [K in keyof T]: T[K] } {
  const result: { [K in keyof T]: T[K] } = { ...enumMap };
  Object.freeze(result);
  return result;
}

/**
 * Semantic colour of an enum value wherever it shows as a badge:
 * neutral = draft grey, info = in flight (open/sent/confirmed, blue),
 * success = done (paid/received/completed, green), warning = partly done
 * (amber), danger = needs attention (overdue/failed, red), muted = no longer
 * relevant (cancelled/void, faded and struck).
 */
export type EnumTone =
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "danger"
  | "muted";

export interface EnumOption<TValue extends string> {
  value: TValue;
  label: TValue;
  /** Explicit colour; wins over the default derived from the value. */
  tone?: EnumTone;
}

interface EnumResult<T extends Record<string, string>> {
  enum: { readonly [K in keyof T]: T[K] };
  options: Array<EnumOption<T[keyof T]>>;
  Value: T[keyof T];
}

/** Last key segment, lowercased, letters only ("enums.x.PARTIALLY_PAID" -> "partiallypaid"). */
function toneWord(value: string): string {
  const segment = value.split(".").at(-1) ?? value;
  return segment.toLowerCase().replace(/[^a-z]/g, "");
}

const TONE_BY_WORD: Readonly<Record<string, EnumTone>> = {
  // Not started yet
  draft: "neutral",
  new: "neutral",
  todo: "neutral",
  proposed: "neutral",
  planned: "neutral",
  notstarted: "neutral",
  // In flight
  open: "info",
  sent: "info",
  confirmed: "info",
  submitted: "info",
  approved: "info",
  issued: "info",
  ordered: "info",
  scheduled: "info",
  processing: "info",
  inprogress: "info",
  running: "info",
  syncing: "info",
  // Done
  paid: "success",
  done: "success",
  received: "success",
  completed: "success",
  complete: "success",
  succeeded: "success",
  success: "success",
  delivered: "success",
  posted: "success",
  exported: "success",
  billed: "success",
  invoiced: "success",
  settled: "success",
  reconciled: "success",
  closed: "success",
  accepted: "success",
  converted: "success",
  published: "success",
  active: "success",
  healthy: "success",
  connected: "success",
  synced: "success",
  won: "success",
  // Waiting on someone
  pending: "warning",
  pendingapproval: "warning",
  review: "warning",
  underreview: "warning",
  onhold: "warning",
  paused: "warning",
  degraded: "warning",
  retrying: "warning",
  unclear: "warning",
  // Needs attention
  overdue: "danger",
  late: "danger",
  pastdue: "danger",
  unpaid: "danger",
  failed: "danger",
  error: "danger",
  rejected: "danger",
  refused: "danger",
  declined: "danger",
  disputed: "danger",
  bounced: "danger",
  uncollectible: "danger",
  unhealthy: "danger",
  disconnected: "danger",
  timeout: "danger",
  lost: "danger",
  // No longer relevant
  cancelled: "muted",
  canceled: "muted",
  void: "muted",
  voided: "muted",
  reversed: "muted",
  archived: "muted",
  inactive: "muted",
  removed: "muted",
  deleted: "muted",
  expired: "muted",
  skipped: "muted",
  retired: "muted",
  unsubscribed: "muted",
};

/**
 * Colour for an enum value: the explicit tone if the enum declares one,
 * otherwise derived from the value's last key segment. Returns undefined for
 * descriptive values (source, country, kind) that carry no status meaning.
 */
export function resolveEnumTone(
  value: string,
  explicit?: EnumTone,
): EnumTone | undefined {
  if (explicit) {
    return explicit;
  }
  const word = toneWord(value);
  if (Object.hasOwn(TONE_BY_WORD, word)) {
    return TONE_BY_WORD[word];
  }
  if (word.startsWith("partial") || word.startsWith("partly")) {
    return "warning";
  }
  if (word.startsWith("requires") || word.startsWith("warning")) {
    return "warning";
  }
  return undefined;
}

export function createEnumOptions<
  const TScopeObj extends { ScopedTranslationKey: string },
  const T extends Record<string, ExtractScopedTranslationKey<TScopeObj>>,
>(
  // oxlint-disable-next-line no-unused-vars
  scope: TScopeObj,
  enumMap: T,
  /** Optional colour per key; values without one get the derived default. */
  tones?: { readonly [K in keyof T]?: EnumTone },
): EnumResult<T> {
  const enumObj = createEnumObjectWithKeyValues(enumMap);

  const optionsArray: Array<EnumOption<T[keyof T]>> = [];
  for (const key in enumMap) {
    const translationValue = enumMap[key];
    const tone = tones?.[key];
    optionsArray.push(
      tone
        ? { value: translationValue, label: translationValue, tone }
        : { value: translationValue, label: translationValue },
    );
  }

  const emptyValues: Array<T[keyof T]> = [];
  return {
    enum: enumObj,
    options: optionsArray,
    // Compile-time only type placeholder; resolves to undefined at runtime.
    Value: emptyValues[0],
  };
}

/**
 * Check if a value is a valid enum value
 */
export function isValidEnumValue<T extends Record<string, string | number>>(
  enumObject: T,
  value: string | number | boolean,
): value is T[keyof T] {
  const enumValues: Array<string | number | boolean> =
    Object.values(enumObject);
  return enumValues.includes(value);
}
