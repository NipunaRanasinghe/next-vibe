import type { EndpointLogger } from "../../../logger/types";

export const getScreenWidth: (logger: EndpointLogger) => number = (): number =>
  0; // use useWindowDimensions() hook instead

export const getScreenHeight: (logger: EndpointLogger) => number = (): number =>
  0; // use useWindowDimensions() hook instead

export function getViewportLabel(): string | null {
  return null; // use useWindowDimensions() hook instead
}
