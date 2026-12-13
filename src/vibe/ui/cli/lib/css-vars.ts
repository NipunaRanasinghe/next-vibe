export function getDocumentLang(): string {
  return "";
}

export const setDocumentLang: (
  lang: string,
  dir?: "ltr" | "rtl",
) => void = (): void => undefined;

export const getRootCssVar: (name: string) => string = (): string => "";

export const setRootCssVar: (name: string, value: string) => void = (): void =>
  undefined;

export const removeRootCssVar: (name: string) => void = (): void => undefined;

export const rootHasClass: (className: string) => boolean = (): boolean =>
  false;

export const addRootClass: (className: string) => void = (): void => undefined;

export const removeRootClass: (className: string) => void = (): void =>
  undefined;
