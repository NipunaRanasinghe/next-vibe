// CLI: icon picker has no terminal equivalent - return null

import type { IconPickerProps } from "../../web/components/icon-picker";

export type { IconPickerProps } from "../../web/components/icon-picker";

export const IconPicker: ((props: IconPickerProps) => null) & {
  displayName?: string;
} = (): null => null;
IconPicker.displayName = "IconPicker";
