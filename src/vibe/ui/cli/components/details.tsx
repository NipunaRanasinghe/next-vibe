import type { JSX } from "react";

import type { DetailsProps } from "../../web/components/details";

export type { DetailsProps } from "../../web/components/details";

// CLI: always expanded (no toggle) - render children, ignore open/closed state
export function Details({ children }: DetailsProps): JSX.Element {
  return <>{children}</>;
}
