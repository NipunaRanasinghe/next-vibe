import * as React from "react";

export type {
  AreaProps,
  AxisProps,
  BarProps,
  ChartBaseProps,
  ChartConfig,
  ChartContainerBaseProps,
  ChartContainerProps,
  ChartContextProps,
  ChartDataPoint,
  ChartLegendContentProps,
  ChartLegendProps,
  ChartProps,
  ChartStyleProps,
  ChartTooltipContentProps,
  ChartTooltipProps,
  LineProps,
  PayloadItem,
  PieProps,
  ThemeKeys,
} from "../../web/components/chart";

export function useChart(): ChartContextProps {
  // CLI stub - chart context is never used in terminal rendering
  return { config: {} };
}

import type {
  AreaProps,
  AxisProps,
  BarProps,
  ChartContainerProps,
  ChartContextProps,
  ChartDataPoint,
  ChartLegendContentProps,
  ChartProps,
  ChartTooltipContentProps,
  LineProps,
  PieProps,
} from "../../web/components/chart";

export function ChartContainer<TData extends ChartDataPoint = ChartDataPoint>({
  children,
}: ChartContainerProps<TData>): React.JSX.Element | null {
  return <>{children}</>;
}

export function ChartTooltip(): null {
  return null;
}

export function ChartLegend(): null {
  return null;
}

export function ChartTooltipContent({
  children,
}: ChartTooltipContentProps): React.JSX.Element | null {
  return <>{children}</>;
}

export function ChartLegendContent({
  children,
}: ChartLegendContentProps): React.JSX.Element | null {
  return <>{children}</>;
}

// Charts have no terminal rendering. These accept the full web prop surface so
// callers type-check unchanged, and discard it.
export const Chart: (props: ChartProps) => null = (): null => null;

export const Line: (props: LineProps) => null = (): null => null;

export const Bar: (props: BarProps) => null = (): null => null;

export const Area: (props: AreaProps) => null = (): null => null;

export const Pie: (props: PieProps) => null = (): null => null;

export const Axis: (props: AxisProps) => null = (): null => null;

export const Theme: Record<string, Record<string, string | number>> = {};
