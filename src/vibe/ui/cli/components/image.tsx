// CLI: images cannot be rendered in a terminal - return null

import type { ImageProps } from "../../web/components/image";

export type { ImageProps } from "../../web/components/image";

export const Image: (props: ImageProps) => null = (): null => null;
