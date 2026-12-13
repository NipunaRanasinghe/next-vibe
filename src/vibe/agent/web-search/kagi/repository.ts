/**
 * Kagi Search Repository
 * Static implementation with FastGPT API support
 */

import "server-only";

import type { ToolExecutionContext } from "next-vibe/core/execution-context";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { createFixtureFetch } from "../../ai-stream/testing/fetch-cache";
import { agentEnv } from "../../env";
import { PROVIDER_SETUP_INSTRUCTIONS } from "../../env-availability";
import type {
  KagiSearchGetRequestOutput,
  KagiSearchGetResponseOutput,
} from "./definition";
import type { KagiT } from "./i18n";

interface KagiFastGPTReference {
  title: string;
  url: string;
  snippet?: string;
}
interface KagiFastGPTResponse {
  data?: { output: string; references: KagiFastGPTReference[] };
  error?: { code: number; msg: string }[];
}

const kagiFastGPTResponseSchema: z.ZodType<KagiFastGPTResponse> = z.object({
  data: z
    .object({
      output: z.string(),
      references: z.array(
        z.object({
          title: z.string(),
          url: z.string(),
          snippet: z.string().optional(),
        }),
      ),
    })
    .optional(),
  error: z
    .array(
      z.object({
        code: z.number(),
        msg: z.string(),
      }),
    )
    .optional(),
});

/**
 * Kagi Search Repository Implementation
 */
export class KagiSearchRepository {
  private static readonly TIMEOUT = 30000; // 30 seconds for FastGPT
  private static readonly MAX_QUERY_LENGTH = 400;

  /**
   * Search with Kagi FastGPT
   */
  static async search(
    data: KagiSearchGetRequestOutput,
    logger: EndpointLogger,
    t: KagiT,
    user: JwtPayloadType,
    toolExecutionContext: ToolExecutionContext,
  ): Promise<ResponseType<KagiSearchGetResponseOutput>> {
    // Guard: key not configured
    if (!agentEnv.KAGI_API_KEY) {
      const { envKey, url, label } = PROVIDER_SETUP_INSTRUCTIONS.kagiSearch;
      return fail({
        message: t("get.errors.notConfigured.title", { label, envKey, url }),
        errorType: ErrorResponseTypes.BAD_REQUEST,
      });
    }

    // Validate query
    if (
      !data.query ||
      typeof data.query !== "string" ||
      data.query.trim() === ""
    ) {
      return fail({
        message: t("get.errors.queryEmpty.title"),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    if (data.query.length > this.MAX_QUERY_LENGTH) {
      return fail({
        message: t("get.errors.queryTooLong.title", {
          maxLength: this.MAX_QUERY_LENGTH,
        }),
        errorType: ErrorResponseTypes.VALIDATION_ERROR,
      });
    }

    const fetchResult = await this.fetchFastGPT(
      data.query,
      logger,
      t,
      createFixtureFetch(toolExecutionContext, logger),
    );

    if (!fetchResult.success) {
      return fetchResult;
    }

    const toolMessageId = toolExecutionContext?.currentToolMessageId;
    if (toolMessageId && !user.isPublic) {
      const userId = user.id;
      const month = new Date().toISOString().slice(0, 7);
      const slug = `${data.query
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/g, "-")
        .replaceAll(/^-|-$/g, "")
        .slice(0, 60)}-${toolMessageId}`;
      void Promise.all([
        import("../../cortex/mounts/searches"),
        import("../../cortex/embeddings/sync-virtual"),
      ])
        .then(([{ readSearchPath }, { syncVirtualNodeToEmbedding }]) => {
          const path = `/searches/${month}/${slug}.md`;
          return readSearchPath(userId, path)
            .then(
              (result) =>
                result &&
                syncVirtualNodeToEmbedding(
                  userId,
                  path,
                  result.content,
                  toolExecutionContext,
                  logger,
                ),
            )
            .catch(() => undefined);
        })
        .catch(() => undefined);
    }

    return success({
      success: true,
      output: fetchResult.data.output,
      references: fetchResult.data.references,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Fetch results from Kagi FastGPT API
   */
  private static async fetchFastGPT(
    query: string,
    logger: EndpointLogger,
    t: KagiT,
    fetchImpl: typeof globalThis.fetch,
  ): Promise<
    ResponseType<{ output: string; references: KagiFastGPTReference[] }>
  > {
    const url = "https://kagi.com/api/v0/fastgpt";

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, this.TIMEOUT);

    try {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Bot ${agentEnv.KAGI_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorParsed = kagiFastGPTResponseSchema.safeParse(
          await response.json().catch(() => null),
        );
        const errorMsg =
          (errorParsed.success
            ? errorParsed.data.error?.[0]?.msg
            : undefined) ?? `HTTP ${response.status}`;
        logger.error("Kagi Search API error", { error: errorMsg, query });
        return fail({
          message: t("get.errors.searchFailed.title"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }

      const parsedData = kagiFastGPTResponseSchema.safeParse(
        await response.json(),
      );
      if (!parsedData.success) {
        logger.error("Kagi API returned invalid response", { query });
        return fail({
          message: t("get.errors.searchFailed.title"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }
      const data = parsedData.data;

      if (data.error && data.error.length > 0) {
        const errorMsg = data.error[0]?.msg;
        logger.error("Kagi API returned error", { error: errorMsg, query });
        return fail({
          message: t("get.errors.searchFailed.title"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }

      if (!data.data) {
        logger.error("Kagi API returned no data", { query });
        return fail({
          message: t("get.errors.searchFailed.title"),
          errorType: ErrorResponseTypes.INTERNAL_ERROR,
        });
      }

      return success({
        output: data.data.output,
        references: data.data.references.map((ref) => ({
          title: this.sanitizeText(ref.title),
          url: ref.url,
          snippet: ref.snippet ? this.sanitizeText(ref.snippet) : undefined,
        })),
      });
    } catch (error) {
      clearTimeout(timeoutId);
      const isTimeout = error instanceof Error && error.name === "AbortError";
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";
      logger.error("Kagi fetch error", { error: errorMessage });
      if (isTimeout) {
        return fail({
          message: t("get.errors.timeout.title"),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }
      return fail({
        message: t("get.errors.searchFailed.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  /**
   * Sanitize text by removing HTML tags and normalizing whitespace
   */
  private static sanitizeText(text: string): string {
    return text
      .replaceAll(/<[^>]*>/g, "")
      .replaceAll(/\s+/g, " ")
      .trim();
  }
}
