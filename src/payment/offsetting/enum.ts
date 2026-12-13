/**
 * Mutual AR/AP Offsetting client-safe enums & option lists.
 *
 * Never import Drizzle table definitions from db.ts here so definitions and
 * client widgets stay cleanly decoupled from server-only database code.
 */

import { createEnumOptions } from "next-vibe/unified-ui/_shared/enum";

import { type MutualOffsetTranslationKey, scopedTranslation } from "./i18n";

export const MUTUAL_OFFSET_STATUSES = ["DRAFT", "POSTED", "REVERSED"] as const;

export type MutualOffsetStatus = (typeof MUTUAL_OFFSET_STATUSES)[number];

export const MUTUAL_OFFSET_SIDES = ["RECEIVABLE", "PAYABLE"] as const;

export type MutualOffsetSide = (typeof MUTUAL_OFFSET_SIDES)[number];

export const MUTUAL_OFFSET_POST_ACTIONS = ["POST", "REVERSE"] as const;

export type MutualOffsetPostAction =
  (typeof MUTUAL_OFFSET_POST_ACTIONS)[number];

export const {
  enum: MutualOffsetStatusEnum,
  options: MutualOffsetStatusLabelOptions,
  Value: MutualOffsetStatusLabelValue,
} = createEnumOptions(scopedTranslation, {
  DRAFT: "enums.offsetStatus.DRAFT",
  POSTED: "enums.offsetStatus.POSTED",
  REVERSED: "enums.offsetStatus.REVERSED",
} as const);

export const {
  enum: MutualOffsetSideEnum,
  options: MutualOffsetSideLabelOptions,
  Value: MutualOffsetSideLabelValue,
} = createEnumOptions(scopedTranslation, {
  RECEIVABLE: "enums.offsetSide.RECEIVABLE",
  PAYABLE: "enums.offsetSide.PAYABLE",
} as const);

export const {
  enum: MutualOffsetPostActionEnum,
  options: MutualOffsetPostActionLabelOptions,
  Value: MutualOffsetPostActionLabelValue,
} = createEnumOptions(scopedTranslation, {
  POST: "enums.postAction.POST",
  REVERSE: "enums.postAction.REVERSE",
} as const);

export const MutualOffsetStatusOptions: Array<{
  value: MutualOffsetStatus;
  label: MutualOffsetTranslationKey;
}> = [
  { value: "DRAFT", label: "enums.offsetStatus.DRAFT" },
  { value: "POSTED", label: "enums.offsetStatus.POSTED" },
  { value: "REVERSED", label: "enums.offsetStatus.REVERSED" },
];

export const MutualOffsetPostActionOptions: Array<{
  value: MutualOffsetPostAction;
  label: MutualOffsetTranslationKey;
}> = [
  { value: "POST", label: "enums.postAction.POST" },
  { value: "REVERSE", label: "enums.postAction.REVERSE" },
];

const MUTUAL_OFFSET_STATUS_LABEL_KEYS: Record<
  MutualOffsetStatus,
  MutualOffsetTranslationKey
> = {
  DRAFT: "enums.offsetStatus.DRAFT",
  POSTED: "enums.offsetStatus.POSTED",
  REVERSED: "enums.offsetStatus.REVERSED",
};

export function mutualOffsetStatusLabelKey(
  status: MutualOffsetStatus,
): MutualOffsetTranslationKey {
  return MUTUAL_OFFSET_STATUS_LABEL_KEYS[status];
}

const MUTUAL_OFFSET_SIDE_LABEL_KEYS: Record<
  MutualOffsetSide,
  MutualOffsetTranslationKey
> = {
  RECEIVABLE: "enums.offsetSide.RECEIVABLE",
  PAYABLE: "enums.offsetSide.PAYABLE",
};

export function mutualOffsetSideLabelKey(
  side: MutualOffsetSide,
): MutualOffsetTranslationKey {
  return MUTUAL_OFFSET_SIDE_LABEL_KEYS[side];
}

const MUTUAL_OFFSET_STATUS_VARIANTS: Record<
  MutualOffsetStatus,
  "default" | "success" | "warning" | "danger" | "info" | "muted"
> = {
  DRAFT: "warning",
  POSTED: "success",
  REVERSED: "danger",
};

export function mutualOffsetStatusVariant(
  status: MutualOffsetStatus,
): "default" | "success" | "warning" | "danger" | "info" | "muted" {
  return MUTUAL_OFFSET_STATUS_VARIANTS[status];
}
