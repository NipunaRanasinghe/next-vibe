import { Text } from "ink";
import * as React from "react";

import type { SpanProps, SpanRefObject } from "../../web/components/span";
import { parseClassesToInkProps } from "./tailwind-to-ink";
import { TextStyleProvider, useResolvedTextStyle } from "./text-style-context";

// Terminals have no DOM refs; accept RefAttributes so callers with ref type-check unchanged.
export function Span({
  className,
  children,
}: SpanProps & React.RefAttributes<SpanRefObject>): React.JSX.Element | null {
  const { text, hidden } = parseClassesToInkProps(className);
  // Own classes merged over whatever an ancestor Div/Span published; empty on
  // MCP so agents get plain text. See text-style-context.tsx.
  const style = useResolvedTextStyle(text);

  if (hidden) {
    return null;
  }

  // Also publish downward: a nested Span or icon inherits this Span's style,
  // so `<Span class="font-bold"><Icon/><Span class="text-blue-500">x</Span></Span>`
  // renders bold icon + bold-blue text, matching chalk.bold(chalk.blue(...)).
  return (
    <Text {...style}>
      <TextStyleProvider style={text}>{children}</TextStyleProvider>
    </Text>
  );
}

Span.displayName = "Span";
