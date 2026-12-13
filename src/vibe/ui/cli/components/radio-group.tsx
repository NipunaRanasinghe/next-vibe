import { Box, Text } from "ink";
import type { JSX } from "react";

import type {
  RadioGroupItemProps,
  RadioGroupRootProps,
} from "../../web/components/radio-group";

export type {
  RadioGroupItemProps,
  RadioGroupRootProps,
} from "../../web/components/radio-group";

// Radio button marker - non-translatable terminal symbol
const RADIO_MARKER = "(\u00A0)";

// CLI: show selected value as plain text
export function RadioGroup({
  value,
  children,
}: RadioGroupRootProps): JSX.Element {
  if (value) {
    return <Text>{value}</Text>;
  }
  return <Box flexDirection="column">{children}</Box>;
}
RadioGroup.displayName = "RadioGroup";

// CLI: show each radio item with a simple marker
export function RadioGroupItem({
  value,
  children,
}: RadioGroupItemProps): JSX.Element {
  return (
    <Box gap={1}>
      <Text>{RADIO_MARKER}</Text>
      <Text>
        {value}
        {children ? <> {children}</> : null}
      </Text>
    </Box>
  );
}
RadioGroupItem.displayName = "RadioGroupItem";
