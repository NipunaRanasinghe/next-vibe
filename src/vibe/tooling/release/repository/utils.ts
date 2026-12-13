/**
 * Release Tool Utilities
 * Type guards, retry logic, and helper functions
 */

import { z } from "zod";

import type { WidgetData } from "../../../core/utils/json";
import type { parseError } from "../../../core/utils/parse-error";
import type { PackageJson, ParsedVersion, ReleaseConfig } from "../definition";

// ============================================================================
// Type Definitions for Type Guards
// ============================================================================

/**
 * Error type from catch blocks - can be any value
 */
type CatchError =
  | Error
  | {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      status?: number;
      message?: string;
    };

// ============================================================================
// Type Guards
// ============================================================================

const stringRecordSchema = z.record(z.string(), z.string());

const packageJsonSchema = z.object({
  name: z.string(),
  version: z.string(),
  scripts: stringRecordSchema.optional(),
  dependencies: stringRecordSchema.optional(),
  devDependencies: stringRecordSchema.optional(),
  peerDependencies: stringRecordSchema.optional(),
  optionalDependencies: stringRecordSchema.optional(),
  updateIgnoreDependencies: z.array(z.string()).nullable().optional(),
});

const widgetDataSchema = z.custom<WidgetData>(() => true);
const widgetDataRecordSchema = z.record(z.string(), widgetDataSchema);

const execSyncErrorSchema = z.object({
  stdout: z.union([z.string(), z.instanceof(Buffer)]).optional(),
  stderr: z.union([z.string(), z.instanceof(Buffer)]).optional(),
  status: z.number().optional(),
  message: z.string().optional(),
});

/**
 * Check if a parsed JSON value is a valid PackageJson
 * Returns the value typed as PackageJson if valid, otherwise undefined
 */
export function parsePackageJson(
  value: WidgetData | undefined,
): PackageJson | undefined {
  const parsed = packageJsonSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Safe JSON parse that returns WidgetData type
 */
export function safeJsonParse(text: string): WidgetData | undefined {
  try {
    const parsed = widgetDataSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Safe JSON parse that returns a plain record (guaranteed not array or primitive)
 */
export function safeJsonParseObject(
  text: string,
): Record<string, WidgetData> | undefined {
  try {
    const parsed = widgetDataRecordSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Type guard for ReleaseConfig modules
 */
export function isReleaseConfigModule(
  module: Parameters<typeof parseError>[0],
): module is { default: ReleaseConfig } {
  if (typeof module !== "object" || module === null) {
    return false;
  }
  if (!("default" in module) || module.default === undefined) {
    return false;
  }
  const defaultExport = module.default;
  if (typeof defaultExport !== "object" || defaultExport === null) {
    return false;
  }
  if (!("packages" in defaultExport)) {
    return false;
  }
  return Array.isArray(defaultExport.packages);
}

/**
 * Convert catch error to typed error
 * Accepts any value from catch block and converts to CatchError
 */
export function toCatchError(
  err: Parameters<typeof parseError>[0],
): CatchError {
  if (
    typeof err === "object" &&
    err !== null &&
    ("stdout" in err || "stderr" in err || "status" in err)
  ) {
    const parsed = execSyncErrorSchema.safeParse(err);
    if (parsed.success) {
      return parsed.data;
    }
  }
  if (err instanceof Error) {
    return err;
  }
  if (typeof err === "string") {
    return new Error(err);
  }
  const parsed = execSyncErrorSchema.safeParse(err);
  if (parsed.success) {
    return parsed.data;
  }
  return new Error(String(err));
}

/**
 * Type guard for errors with stdout
 */
export function hasStdout(
  error: CatchError,
): error is CatchError & { stdout: string | Buffer } {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (
    "stdout" in error &&
    error.stdout !== undefined &&
    (typeof error.stdout === "string" || Buffer.isBuffer(error.stdout))
  );
}

/**
 * Type guard for errors with stderr
 */
export function hasStderr(
  error: CatchError,
): error is CatchError & { stderr: string | Buffer } {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (
    "stderr" in error &&
    error.stderr !== undefined &&
    (typeof error.stderr === "string" || Buffer.isBuffer(error.stderr))
  );
}

// ============================================================================
// Time and Duration Helpers
// ============================================================================

/**
 * Sleep for a specified duration
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Format a duration in milliseconds to a human-readable string
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`;
  }

  const seconds = Math.floor(ms / 1000);
  const remainingMs = ms % 1000;

  if (seconds < 60) {
    return remainingMs > 0
      ? `${seconds}.${Math.floor(remainingMs / 100)}s`
      : `${seconds}s`;
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  if (minutes < 60) {
    return remainingSeconds > 0
      ? `${minutes}m ${remainingSeconds}s`
      : `${minutes}m`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}

// ============================================================================
// String Helpers
// ============================================================================

/**
 * Truncate a string to a maximum length with ellipsis
 */
export function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) {
    return str;
  }
  return `${str.slice(0, maxLength - 3)}...`;
}

// ============================================================================
// Version Helpers
// ============================================================================

/**
 * Parse a semantic version string into components
 */
function parseVersion(version: string): ParsedVersion {
  const regex =
    /^(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9.-]+))?(?:\+([a-zA-Z0-9.-]+))?$/;
  const match = version.match(regex);

  if (!match) {
    return {
      major: 0,
      minor: 0,
      patch: 0,
      prerelease: null,
      prereleaseNumber: null,
      buildMetadata: null,
    };
  }

  const prerelease = match[4] ?? null;
  let prereleaseNumber: number | null = null;

  if (prerelease) {
    const preMatch = prerelease.match(/\.(\d+)$/);
    if (preMatch) {
      prereleaseNumber = parseInt(preMatch[1] ?? "0", 10);
    }
  }

  return {
    major: parseInt(match[1] ?? "0", 10),
    minor: parseInt(match[2] ?? "0", 10),
    patch: parseInt(match[3] ?? "0", 10),
    prerelease,
    prereleaseNumber,
    buildMetadata: match[5] ?? null,
  };
}

/**
 * Compare two semantic version strings
 * Returns: -1 if a < b, 0 if a == b, 1 if a > b
 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const va = parseVersion(a);
  const vb = parseVersion(b);

  // Compare major.minor.patch
  if (va.major !== vb.major) {
    return va.major > vb.major ? 1 : -1;
  }
  if (va.minor !== vb.minor) {
    return va.minor > vb.minor ? 1 : -1;
  }
  if (va.patch !== vb.patch) {
    return va.patch > vb.patch ? 1 : -1;
  }

  // Handle prerelease comparison
  if (va.prerelease === null && vb.prerelease === null) {
    return 0;
  }
  if (va.prerelease === null) {
    return 1; // Release > prerelease
  }
  if (vb.prerelease === null) {
    return -1;
  }

  // Compare prerelease identifiers
  const comparison = va.prerelease.localeCompare(vb.prerelease);
  return comparison === 0 ? 0 : comparison > 0 ? 1 : -1;
}

// ============================================================================
// Array Helpers
// ============================================================================

/**
 * Chunk an array into smaller arrays of specified size
 */
export function chunk<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

/**
 * Remove duplicate items from an array
 */
export function unique<T>(array: T[]): T[] {
  return [...new Set(array)];
}

// ============================================================================
// Object Helpers
// ============================================================================

/**
 * Pick specific keys from an object
 */
export function pick<T extends Record<string, WidgetData>, K extends keyof T>(
  obj: T,
  keys: K[],
): Partial<Pick<T, K>> {
  const result: Partial<Pick<T, K>> = {};
  for (const key of keys) {
    if (key in obj) {
      result[key] = obj[key];
    }
  }
  return result;
}

/**
 * Omit specific keys from an object
 */
export function omit<T extends Record<string, WidgetData>, K extends keyof T>(
  obj: T,
  keys: K[],
): Omit<T, K> {
  const result = { ...obj };
  for (const key of keys) {
    delete result[key];
  }
  return result;
}

// ============================================================================
// Path Helpers
// ============================================================================

/**
 * Normalize path separators to forward slashes
 */
export function normalizePath(path: string): string {
  return path.replaceAll("\\", "/");
}
