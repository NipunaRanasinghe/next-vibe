import { Box, Text } from "ink";
import type { JSX } from "react";

import { useIsMcp } from "../../../unified-ui/_shared/use-widget-context";
import type {
  BreadcrumbEllipsisProps,
  BreadcrumbItemProps,
  BreadcrumbLinkProps,
  BreadcrumbListProps,
  BreadcrumbPageProps,
  BreadcrumbProps,
  BreadcrumbSeparatorProps,
} from "../../web/components/breadcrumb";

export type {
  BreadcrumbEllipsisProps,
  BreadcrumbItemProps,
  BreadcrumbLinkProps,
  BreadcrumbListProps,
  BreadcrumbPageProps,
  BreadcrumbProps,
  BreadcrumbSeparatorProps,
} from "../../web/components/breadcrumb";

export function Breadcrumb({ children }: BreadcrumbProps): JSX.Element {
  return <Box>{children}</Box>;
}
Breadcrumb.displayName = "Breadcrumb";

export function BreadcrumbList({ children }: BreadcrumbListProps): JSX.Element {
  return <Box flexDirection="row">{children}</Box>;
}
BreadcrumbList.displayName = "BreadcrumbList";

export function BreadcrumbItem({ children }: BreadcrumbItemProps): JSX.Element {
  return <Box>{children}</Box>;
}
BreadcrumbItem.displayName = "BreadcrumbItem";

export function BreadcrumbLink({ children }: BreadcrumbLinkProps): JSX.Element {
  const isMcp = useIsMcp();

  if (isMcp) {
    return <Text>{children}</Text>;
  }

  return <Text color="cyan">{children}</Text>;
}
BreadcrumbLink.displayName = "BreadcrumbLink";

export function BreadcrumbPage({ children }: BreadcrumbPageProps): JSX.Element {
  return <Text bold>{children}</Text>;
}
BreadcrumbPage.displayName = "BreadcrumbPage";

export function BreadcrumbSeparator({
  children,
}: BreadcrumbSeparatorProps): JSX.Element {
  const isMcp = useIsMcp();

  if (isMcp) {
    return <Text> {">"} </Text>;
  }

  return <Text dimColor> {children ?? ">"} </Text>;
}
BreadcrumbSeparator.displayName = "BreadcrumbSeparator";

export const BreadcrumbEllipsis: ((
  props: BreadcrumbEllipsisProps,
) => JSX.Element) & { displayName?: string } = (): JSX.Element => (
  <Text dimColor>{"..."}</Text>
);
BreadcrumbEllipsis.displayName = "BreadcrumbEllipsis";
