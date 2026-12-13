import { Linking } from "react-native";

export const supportsTextFileDownload = false;

export const downloadFile: (
  filename: string,
  content: string,
  mimeType?: string,
) => void = (): void => undefined;

export const downloadBinaryFile: (
  filename: string,
  data: Uint8Array<ArrayBuffer>,
  mimeType?: string,
) => void = (): void => undefined;

export function downloadFromUrl(
  ...args: [filename: string, url: string]
): void {
  const [, url] = args;
  Linking.openURL(url).catch(() => undefined);
}
