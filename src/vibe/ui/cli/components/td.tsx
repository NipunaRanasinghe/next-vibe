import { Text } from "ink";
import type { JSX } from "react";

import type { TdProps } from "../../web/components/td";
import { parseClassesToTextProps } from "./tailwind-to-ink";

export type { TdProps } from "../../web/components/td";

export function Td({ className, children }: TdProps): JSX.Element {
  const textProps = parseClassesToTextProps(className);
  return <Text {...textProps}>{children}</Text>;
}
