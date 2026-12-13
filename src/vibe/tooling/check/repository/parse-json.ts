import { parse } from "jsonc-parser";
import { z } from "zod";

import type { ResponseType } from "../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  failInline,
} from "../../../core/route/response.schema";

/**
 * JSON Parser with Comment Support
 * Handles JSON files with comments (like tsconfig.json)
 * Uses jsonc-parser which properly handles comments and trailing commas
 */

interface JsonWithComments {
  [key: string]:
    | string
    | number
    | boolean
    | null
    | undefined
    | JsonWithComments
    | JsonWithComments[];
}

const jsonWithCommentsSchema = z.custom<JsonWithComments>(
  (val) => typeof val === "object" && val !== null,
);

/**
 * Parse JSON with support for comments and trailing commas
 *
 * @param jsonString - JSON string potentially containing comments
 * @returns Parsed JSON object or error response
 */
export function parseJsonWithComments(
  jsonString: string,
): ResponseType<JsonWithComments> {
  try {
    const parsed = jsonWithCommentsSchema.safeParse(parse(jsonString));
    if (!parsed.success) {
      return failInline({
        message: "Invalid JSON: expected an object",
        errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
      });
    }
    return {
      success: true,
      data: parsed.data,
    };
  } catch (error) {
    return failInline({
      message: `Invalid JSON: ${
        error instanceof Error ? error.message : String(error)
      }`,
      errorType: ErrorResponseTypes.INVALID_FORMAT_ERROR,
    });
  }
}
