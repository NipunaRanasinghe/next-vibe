import { Box, Text } from "ink";
import { isValidElement, type JSX } from "react";

import type {
  DetailFieldProps,
  DetailGridProps,
} from "../../web/components/detail-grid";

export type {
  DetailFieldProps,
  DetailGridColumns,
  DetailGridProps,
} from "../../web/components/detail-grid";

export function DetailGrid({ children }: DetailGridProps): JSX.Element {
  return (
    <Box flexDirection="column" gap={0}>
      {children}
    </Box>
  );
}
DetailGrid.displayName = "DetailGrid";

function formatDetailValue(
  value: DetailFieldProps["value"],
): DetailFieldProps["value"] {
  if (value === undefined || value === null || value === false) {
    return "\u2014";
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }
  return value;
}

export function DetailField({ label, value }: DetailFieldProps): JSX.Element {
  return (
    <Box gap={1}>
      <Text dimColor>{label}:</Text>
      {isValidElement(value) ? value : <Text>{formatDetailValue(value)}</Text>}
    </Box>
  );
}
DetailField.displayName = "DetailField";
