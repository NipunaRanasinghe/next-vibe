export const scrollToTop: (behavior?: ScrollBehavior) => void = (): void =>
  undefined;

export function getScrollX(): number {
  return 0;
}

export function getScrollY(): number {
  return 0;
}

export const scrollToPosition: (
  x: number,
  y: number,
  behavior?: ScrollBehavior,
) => void = (): void => undefined;

export function triggerPrint(): void {
  process.stdout.write("\u001B[?1049h");
}

export function getReferrer(): string {
  return "";
}

export function getDocumentScrollHeight(): number {
  return 0;
}

export function getDocumentBody(): null {
  return null;
}

export function getCurrentScript(): null {
  return null;
}

export const getElementById: (id: string) => null = (): null => null;

export const querySelector: <T extends Element = Element>(
  selector: string,
  guard?: (el: Element) => el is T,
) => T | null = (): null => null;

export const addDocumentListener: <K extends keyof DocumentEventMap>(
  event: K,
  handler: (e: DocumentEventMap[K]) => void,
) => () => void = (): (() => void) => (): void => undefined;

export const addWindowListener: <K extends keyof WindowEventMap>(
  event: K,
  handler: (e: WindowEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
) => () => void = (): (() => void) => (): void => undefined;

export function getVisibilityState(): DocumentVisibilityState {
  return "visible";
}

export function getReadyState(): DocumentReadyState {
  return "complete";
}

export function onDOMReady(fn: () => void): void {
  fn();
}

export const createElement: <K extends keyof HTMLElementTagNameMap>(
  tag: K,
) => HTMLElementTagNameMap[K] | null = (): null => null;

export const appendToBody: (el: HTMLElement) => void = (): void => undefined;

export const observeRootMutations: (
  callback: MutationCallback,
  options: MutationObserverInit,
) => () => void = (): (() => void) => (): void => undefined;
