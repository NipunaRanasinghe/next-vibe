/**
 * File utilities for incognito mode
 * Handles file conversion to base64 for storage in message metadata
 */

import { downscaleIncognitoImage } from "./downscale-image";

export interface IncognitoAttachment {
  id: string;
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  data: string; // base64
}

/**
 * Allowed file types for chat attachments
 */
const ALLOWED_MIME_TYPES = [
  // Images
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  // Audio
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/webm",
  "audio/mp4",
  "audio/flac",
  // Video
  "video/mp4",
  "video/webm",
  "video/ogg",
  "video/quicktime",
  // Documents
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "text/x-c",
  // Office documents
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;

/**
 * Validate file type
 */
export function isAllowedFileType(mimeType: string): boolean {
  const mediaType = mimeType.split(";", 1)[0]?.trim().toLowerCase();
  return ALLOWED_MIME_TYPES.some((allowed) => allowed === mediaType);
}

const BASE64_CHUNK_BYTES = 0x8000;

/**
 * Encode raw bytes to base64 without FileReader (some mobile browsers /
 * restricted WebViews omit global FileReader, throwing ReferenceError).
 */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_BYTES) {
    const chunk = bytes.subarray(offset, offset + BASE64_CHUNK_BYTES);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Convert a File (or a re-encoded Blob) to a base64 string
 */
export async function fileToBase64(file: Blob): Promise<string> {
  if (typeof FileReader !== "function") {
    return bytesToBase64(new Uint8Array(await file.arrayBuffer()));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("FileReader returned no data URL"));
        return;
      }
      const delimiter = result.indexOf(",");
      if (delimiter === -1) {
        reject(new Error("FileReader returned a malformed data URL"));
        return;
      }
      resolve(result.slice(delimiter + 1));
    });
    reader.addEventListener("error", () =>
      reject(reader.error ?? new Error("FileReader failed to read attachment")),
    );
    reader.addEventListener("abort", () =>
      reject(new DOMException("Attachment read aborted", "AbortError")),
    );
    reader.readAsDataURL(file);
  });
}

/**
 * Convert files to incognito attachments
 */
export async function convertFilesToIncognitoAttachments(
  files: File[],
): Promise<IncognitoAttachment[]> {
  const attachments: IncognitoAttachment[] = [];

  for (const file of files) {
    if (!isAllowedFileType(file.type)) {
      // Skip invalid files instead of throwing
      continue;
    }

    // The stored copy is resent with every later turn of the thread
    // (see downscale-image.ts), so oversized photos are stored at model size.
    const downscaled = await downscaleIncognitoImage(file);
    const stored = downscaled?.blob ?? file;
    const base64Data = await fileToBase64(stored);

    attachments.push({
      id: crypto.randomUUID(),
      url: "", // Will be generated from base64 when displaying
      filename: file.name,
      mimeType: downscaled?.mimeType ?? file.type,
      size: stored.size,
      data: base64Data,
    });
  }

  return attachments;
}

/**
 * Convert base64 string to File object
 */
export function base64ToFile(
  base64: string,
  filename: string,
  mimeType: string,
): File {
  const byteString = atob(base64);
  const arrayBuffer = new ArrayBuffer(byteString.length);
  const uint8Array = new Uint8Array(arrayBuffer);

  for (let i = 0; i < byteString.length; i++) {
    uint8Array[i] = byteString.charCodeAt(i);
  }

  const blob = new Blob([arrayBuffer], { type: mimeType });
  return new File([blob], filename, { type: mimeType });
}

/**
 * Download file from URL and convert to File object
 * Used for branching/editing messages in private mode where attachments are stored as S3 URLs
 * Returns null if download fails
 */
export async function urlToFile(
  url: string,
  filename: string,
  mimeType: string,
  /** Fixture-aware fetch when called inside a stream; defaults to live fetch. */
  // oxlint-disable-next-line restricted/restricted-syntax -- live-fetch default for callers without a fixture chain
  fetchImpl: typeof globalThis.fetch = fetch,
): Promise<File | null> {
  try {
    const response = await fetchImpl(url);
    if (!response.ok) {
      return null;
    }
    const blob = await response.blob();
    return new File([blob], filename, { type: mimeType });
  } catch {
    return null;
  }
}
