/**
 * Direct-HTTP transport leg — the synchronous control-plane POST to the peer's
 * execute-tool endpoint (result IS the response). AI tool dispatch never rides
 * this: it uses the tool-execute-request event protocol on every transport.
 */
import "server-only";

import { z } from "zod";

import {
  BEARER_LEAD_ID_SEPARATOR,
  REQUEST_ID_HEADER_NAME,
} from "@/env/constants";

import { errorResponseSchema } from "../../../core/route/error-response.schema";
import type { ResponseType } from "../../../core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
  translatedMessageSchema,
} from "../../../core/route/response.schema";
import type { WidgetData } from "../../../core/utils/json";
import { parseError } from "../../../core/utils/parse-error";
import { mintRequestId } from "../../../logger/with-log-context";
import type { AiT } from "../../../platforms/ai/i18n";
import { RemoteTransport } from "../../../remote-connection/transport";
import {
  REMOTE_ORIGIN_INSTANCE_HEADER,
  REMOTE_TOOL_CONFIRMED_HEADER,
} from "../../constants";
import type { RouteExecuteResponseOutput } from "../../definition";
import executeDefinition from "../../definition";
import type { RouteExecuteContext } from "../types";

const RemoteErrorBodySchema = z.object({
  message: z.string().optional(),
  errorType: z.object({ errorKey: z.string().optional() }).optional(),
  cause: z
    .object({
      errorType: z.object({ errorKey: z.string().optional() }).optional(),
    })
    .optional(),
});

const RemoteSuccessBodySchema = z.object({
  success: z.literal(true),
  data: executeDefinition.POST.responseSchema,
  isErrorResponse: z.literal(true).optional(),
  performance: z.record(translatedMessageSchema, z.number()).optional(),
});

/**
 * Synchronous direct-http remote call: POST the target tool to the peer's
 * execute-tool endpoint and return its response. Wire plumbing only — it does
 * NOT re-enter the local execute() dispatch (which would recurse). Used solely
 * by the direct-http WAIT/END_LOOP leg.
 */
export async function callToolDirect(params: {
  connectionId?: string;
  instanceId: string;
  originInstanceId: string | undefined;
  remoteUrl: string;
  token: string;
  leadId: string;
  toolName: string;
  input: Record<string, WidgetData> | null;
  locale: string;
  logger: RouteExecuteContext["logger"];
  t: AiT;
  toolTimeoutMs?: number;
  /** The caller already cleared the target's confirmation gate (see
   *  REMOTE_TOOL_CONFIRMED_HEADER). */
  confirmed: boolean;
}): Promise<ResponseType<RouteExecuteResponseOutput>> {
  const {
    connectionId,
    instanceId,
    originInstanceId,
    remoteUrl,
    token,
    leadId,
    toolName,
    input,
    locale,
    logger,
    t,
    confirmed,
  } = params;
  const url = `${remoteUrl}/api/${locale}/${executeDefinition.POST.path.join("/")}`;
  const timeoutMs =
    params.toolTimeoutMs === 0 ? 600_000 : (params.toolTimeoutMs ?? 90_000);
  // The dev HTTP layer (vite/nitro) flakily drops multi-MB request bodies
  // ("socket closed unexpectedly" while reading) and answers with its
  // pre-handler {"unhandled":true} 500 — the handler never ran, so a retry is
  // side-effect free. ONLY that exact marker is retried; handler errors never.
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const remoteRequestId = mintRequestId();
    try {
      // This IS the direct-http dispatch primitive that runInProcessTyped/execute()
      // sits on top of — it POSTs the tool to the peer's execute-tool endpoint and
      // must NOT re-enter execute() (would recurse). The one place raw fetch is the
      // irreducible wire for cross-instance dispatch.
      // oxlint-disable-next-line restricted/no-raw-fetch -- cross-instance dispatch primitive
      const resp = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}${BEARER_LEAD_ID_SEPARATOR}${leadId}`,
          [REQUEST_ID_HEADER_NAME]: remoteRequestId,
          ...(originInstanceId
            ? {
                [REMOTE_ORIGIN_INSTANCE_HEADER]:
                  encodeURIComponent(originInstanceId),
              }
            : {}),
          ...(confirmed ? { [REMOTE_TOOL_CONFIRMED_HEADER]: "1" } : {}),
          // Keepalive socket reuse corrupts multi-MB bodies between Bun's
          // fetch and the peer's HTTP layer (measured: 3/6 uploads of a 5MB
          // JSON body stall ~12s and die with "socket closed unexpectedly";
          // with Connection: close it is 0/6). A fresh connection per
          // dispatch costs one localhost/LAN handshake and makes delivery
          // deterministic.
          Connection: "close",
        },
        body: JSON.stringify({
          toolName,
          input: input ?? {},
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) {
        // Surface the peer's real error (e.g. "Read-Only" from a forbidden cortex
        // write) instead of collapsing every failure into an opaque local error —
        // the AI/caller needs the actual reason to react correctly.
        let remoteMessage: string | undefined;
        let preHandlerFailure = false;
        let remoteErrorKey: string | undefined;
        let remoteCauseKey: string | undefined;
        try {
          const errorBody = z.json().safeParse(await resp.json());
          const structured = errorResponseSchema.safeParse(errorBody.data);
          if (structured.success && structured.data.inferenceAccess) {
            return structured.data;
          }
          const parsedErr = RemoteErrorBodySchema.safeParse(errorBody.data);
          if (parsedErr.success) {
            remoteMessage = parsedErr.data.message;
            remoteErrorKey = parsedErr.data.errorType?.errorKey;
            remoteCauseKey = parsedErr.data.cause?.errorType?.errorKey;
            // A non-JSON or unhandled pre-handler error (Vite/Nitro 500 with
            // {unhandled:true}) won't parse as ErrorResponseType — catch handles it.
            preHandlerFailure = remoteMessage === undefined;
          } else {
            remoteMessage = undefined;
            preHandlerFailure = true;
          }
        } catch {
          remoteMessage = undefined;
          // A response whose body isn't even JSON (dev proxy HTML error page,
          // empty 400/431 after a truncated multi-MB upload) never came from
          // a handler — our handlers always answer JSON with a message. The
          // handler had no valid input, so it provably never ran.
          preHandlerFailure = true;
        }
        // 405 = the dev router rejected the METHOD while its route tree was
        // (re)building — the handler PROVABLY never ran, so this is retriable
        // for every tool, including non-idempotent (timeoutMs:0) ones.
        const routerNotReady = resp.status === 405;
        // Pre-handler failures are retried for EVERY tool: the body never
        // parsed, so the handler provably never ran and no side effects
        // exist — the retry is the FIRST real delivery.
        if ((routerNotReady || preHandlerFailure) && attempt < maxAttempts) {
          logger.warn(
            "[RouteExecute] callToolDirect pre-handler failure — retrying",
            {
              toolName,
              instanceId,
              remoteRequestId,
              status: resp.status,
              attempt,
            },
          );
          // The dev HTTP layer drops large bodies in bursts — an immediate
          // resend hits the same stressed socket pool and fails identically.
          // A short backoff lets the proxy recover before the retry.
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 750 * attempt);
          });
          continue;
        }
        const refusalDetail = {
          responseBoundary: preHandlerFailure ? "pre-handler" : "endpoint",
          peerRequestIdMatches:
            resp.headers.get(REQUEST_ID_HEADER_NAME) === remoteRequestId,
          peerRequestIdPresent: resp.headers.has(REQUEST_ID_HEADER_NAME),
          remoteErrorKey,
          remoteCauseKey,
          remoteMessage,
        };
        if (
          connectionId &&
          RemoteTransport.isSessionRejected(resp.status, remoteMessage)
        ) {
          const { RemoteConnectionRepository } =
            await import("../../../remote-connection/repository");
          const marked = await RemoteConnectionRepository.markSessionRejected({
            id: connectionId,
            remoteUrl,
            token,
            leadId,
          });
          if (marked) {
            logger.warn(
              "[RouteExecute] Remote session rejected; connection marked inactive",
              {
                toolName,
                instanceId,
                remoteRequestId,
                status: resp.status,
                attempt,
                refusalDetail,
              },
            );
          } else {
            logger.debug(
              "[RouteExecute] Remote session already marked inactive",
              {
                toolName,
                instanceId,
                remoteRequestId,
                status: resp.status,
                attempt,
              },
            );
          }
          return fail({
            message: remoteMessage
              ? t("executeTool.post.errors.remoteFailed.title", {
                  message: remoteMessage,
                })
              : t("executeTool.post.errors.notFound.title"),
            errorType: ErrorResponseTypes.UNAUTHORIZED,
          });
        }
        logger.warn("[RouteExecute] callToolDirect HTTP error", {
          toolName,
          instanceId,
          remoteRequestId,
          status: resp.status,
          attempt,
          refusalDetail,
        });
        return fail({
          message: remoteMessage
            ? t("executeTool.post.errors.remoteFailed.title", {
                message: remoteMessage,
              })
            : t("executeTool.post.errors.notFound.title"),
          errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
        });
      }
      const RemoteResponseBodySchema = z.union([
        RemoteSuccessBodySchema,
        RemoteErrorBodySchema,
      ]);
      const parsedBody = RemoteResponseBodySchema.safeParse(await resp.json());
      if (parsedBody.success && "success" in parsedBody.data) {
        return success(parsedBody.data.data, {
          ...(parsedBody.data.isErrorResponse && { isErrorResponse: true }),
          ...(parsedBody.data.performance && {
            performance: parsedBody.data.performance,
          }),
        });
      }
      const failureMessage =
        parsedBody.success && "message" in parsedBody.data
          ? parsedBody.data.message
          : undefined;
      return fail({
        message: failureMessage
          ? t("executeTool.post.errors.remoteFailed.title", {
              message: failureMessage,
            })
          : t("executeTool.post.errors.notFound.title"),
        errorType: ErrorResponseTypes.INVALID_RESPONSE_ERROR,
      });
    } catch (err) {
      // Bare "fetch failed" says nothing - parseError appends the cause
      // (ECONNREFUSED / ENOTFOUND / socket reset / timeout) and the peer origin
      // tells WHICH instance was unreachable.
      logger.warn("[RouteExecute] callToolDirect network error", {
        toolName,
        instanceId,
        remoteRequestId,
        peer: remoteUrl,
        attempt,
        timedOut: err instanceof Error && err.name === "TimeoutError",
        error: parseError(err).message,
      });
      return fail({
        message: t("executeTool.post.errors.network.title"),
        errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
      });
    }
  }
  return fail({
    message: t("executeTool.post.errors.network.title"),
    errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
  });
}
