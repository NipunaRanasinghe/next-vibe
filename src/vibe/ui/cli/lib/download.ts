import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const supportsTextFileDownload = true;

export const downloadFile: (
  filename: string,
  content: string,
  mimeType?: string,
) => void = (filename: string, content: string): void => {
  const dest = join(homedir(), "Downloads", filename);
  try {
    writeFileSync(dest, content, "utf8");
  } catch {
    writeFileSync(filename, content, "utf8");
  }
};

export const downloadBinaryFile: (
  filename: string,
  data: Uint8Array<ArrayBuffer>,
  mimeType?: string,
) => void = (filename: string, data: Uint8Array<ArrayBuffer>): void => {
  const dest = join(homedir(), "Downloads", filename);
  try {
    writeFileSync(dest, data);
  } catch {
    writeFileSync(filename, data);
  }
};

export const downloadFromUrl: (filename: string, url: string) => void = (
  filename: string,
): void => {
  process.stdout.write(
    `Download not supported in terminal. Save manually as: ${filename}\n`,
  );
};
