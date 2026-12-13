import type * as React from "react";

import type {
  SlotHostProps,
  SlotPortalProps,
} from "../../web/components/slot-portal";

export type {
  SlotHostProps,
  SlotPortalProps,
  SlotTarget,
} from "../../web/components/slot-portal";

/** Slots exist only in the web /tools frame; this platform renders inline. */
export const SlotHost: ((props: SlotHostProps) => React.JSX.Element | null) & {
  displayName: string;
} = Object.assign((): React.JSX.Element | null => null, {
  displayName: "SlotHost",
});

export const SlotPortal: ((
  props: SlotPortalProps,
) => React.JSX.Element | null) & { displayName: string } = Object.assign(
  (): React.JSX.Element | null => null,
  {
    displayName: "SlotPortal",
  },
);
