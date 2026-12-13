// CLI: no structured data in terminal

import type { JsonLdProps } from "../../web/components/json-ld";

export type {
  JsonLdNode,
  JsonLdProps,
  JsonLdValue,
} from "../../web/components/json-ld";
export { serializeJsonLd } from "../../web/components/json-ld";

export const JsonLd: (props: JsonLdProps) => null = (): null => null;
