import { Box, Text } from "ink";
import type { JSX } from "react";
import * as React from "react";

import { useIsMcp } from "../../../unified-ui/_shared/use-widget-context";
import type {
  TableBodyProps,
  TableCaptionProps,
  TableCellProps,
  TableFooterProps,
  TableHeaderProps,
  TableHeadProps,
  TableProps,
  TableRowProps,
} from "../../web/components/table";
import { useSeparatorLine } from "../hooks/use-separator-width";
import {
  parseClassesToBoxProps,
  parseClassesToTextProps,
} from "./tailwind-to-ink";

// Re-export types from web version
export type {
  TableBodyProps,
  TableCaptionProps,
  TableCellProps,
  TableFooterProps,
  TableHeaderProps,
  TableHeadProps,
  TableProps,
  TableRowProps,
} from "../../web/components/table";

const CELL_DIVIDER = " | ";

export function Table({ className, children }: TableProps): JSX.Element {
  const boxProps = parseClassesToBoxProps(className);
  return (
    <Box flexDirection="column" {...boxProps}>
      {children}
    </Box>
  );
}
Table.displayName = "Table";

export function TableHeader({
  className,
  children,
}: TableHeaderProps): JSX.Element {
  const boxProps = parseClassesToBoxProps(className);
  return (
    <Box flexDirection="column" {...boxProps}>
      {children}
    </Box>
  );
}
TableHeader.displayName = "TableHeader";

export function TableBody({
  className,
  children,
}: TableBodyProps): JSX.Element {
  const boxProps = parseClassesToBoxProps(className);
  return (
    <Box flexDirection="column" {...boxProps}>
      {children}
    </Box>
  );
}
TableBody.displayName = "TableBody";

export function TableFooter({
  className,
  children,
}: TableFooterProps): JSX.Element {
  const boxProps = parseClassesToBoxProps(className);
  return (
    <Box flexDirection="column" {...boxProps}>
      {children}
    </Box>
  );
}
TableFooter.displayName = "TableFooter";

export function TableRow({ className, children }: TableRowProps): JSX.Element {
  const isMcp = useIsMcp();
  const boxProps = parseClassesToBoxProps(className);
  const separator = useSeparatorLine();

  if (isMcp) {
    const cells: React.ReactNode[] = [];
    React.Children.forEach(children, (child, i) => {
      if (i > 0) {
        cells.push(<Text key={`sep-${i}`}>{CELL_DIVIDER}</Text>);
      }
      cells.push(child);
    });
    return (
      <Box flexDirection="row" {...boxProps}>
        {cells}
      </Box>
    );
  }

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={2} {...boxProps}>
        {children}
      </Box>
      <Box>
        <Text dimColor>{separator}</Text>
      </Box>
    </Box>
  );
}
TableRow.displayName = "TableRow";

export function TableHead({
  className,
  children,
}: TableHeadProps): JSX.Element {
  const textProps = parseClassesToTextProps(className);
  return (
    <Text bold {...textProps}>
      {children}
    </Text>
  );
}
TableHead.displayName = "TableHead";

export function TableCell({
  className,
  children,
}: TableCellProps): JSX.Element {
  const textProps = parseClassesToTextProps(className);
  return <Text {...textProps}>{children}</Text>;
}
TableCell.displayName = "TableCell";

export function TableCaption({
  className,
  children,
}: TableCaptionProps): JSX.Element {
  const textProps = parseClassesToTextProps(className);
  return (
    <Text dimColor {...textProps}>
      {children}
    </Text>
  );
}
TableCaption.displayName = "TableCaption";
