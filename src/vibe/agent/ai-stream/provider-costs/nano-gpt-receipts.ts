import "server-only";

import { coreEnv } from "next-vibe/core/env";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db, trackPendingDbWork } from "next-vibe/database";
import { Environment } from "next-vibe/env/env-util";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { agentEnv } from "../../env";
import { ApiProvider } from "../../models/models";
import {
  PROVIDER_ATTEMPT_JITTER_MS,
  PROVIDER_ATTEMPT_RETRY_DELAYS_MS,
} from "./constants";
import { providerGenerationAttempts } from "./db";
import { firstLookupAt } from "./recorder";

const requestIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
const receiptSchema = z.object({
  object: z.literal("request_billing"),
  request_id: requestIdSchema,
  created_at: z.iso.datetime({ offset: true }),
  cost: z
    .string()
    .regex(/^\d{1,80}(?:\.\d{1,40})?$/)
    .transform(Number),
  currency: z.literal("USD"),
  cost_scope: z.literal("primary_charge"),
});
const RECEIPT_WINDOW_MS = 24 * 60 * 60_000;

export function readNanoGptRequestId(value: string | null): string | undefined {
  const parsed = requestIdSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Save the lookup key as soon as the provider accepts the request. */
export function recordNanoGptRequest(
  generationId: string,
  modelId: string | undefined,
  providerModel: string,
  httpStatus: number,
  startedAt: Date,
  logger: EndpointLogger,
): void {
  if (coreEnv.NODE_ENV !== Environment.PRODUCTION) {
    return;
  }
  const pending = db
    .insert(providerGenerationAttempts)
    .values({
      id: crypto.randomUUID(),
      apiProvider: ApiProvider.NANO_GPT,
      generationId,
      modelId,
      providerModel,
      httpStatus,
      startedAt,
      nextLookupAt: firstLookupAt(new Date()),
    })
    .execute()
    .then(() => undefined)
    .catch((error) => {
      logger.error("[ProviderCosts] Failed to record NanoGPT request receipt", {
        generationId,
        providerModel,
        error: parseError(error).message,
      });
    });
  trackPendingDbWork(pending);
}

type NanoGptReceiptResult =
  | { kind: "receipt"; usd: number; accountedAt: Date }
  | { kind: "retry"; reason: string; retryAt: number }
  | { kind: "failed"; reason: string }
  | { kind: "disabled" };

export async function lookupNanoGptReceipt(
  id: string,
  options?: { apiKey: string; fetchImpl: typeof globalThis.fetch },
): Promise<NanoGptReceiptResult> {
  if (!options && coreEnv.NODE_ENV !== Environment.PRODUCTION) {
    return { kind: "disabled" };
  }
  const apiKey = options?.apiKey ?? agentEnv.NANO_GPT_API_KEY;
  if (!apiKey || !readNanoGptRequestId(id)) {
    return {
      kind: "failed",
      reason: apiKey ? "invalid-request-id" : "no-api-key",
    };
  }
  // oxlint-disable-next-line restricted/restricted-syntax -- external NanoGPT billing API
  const fetchImpl = options?.fetchImpl ?? fetch;
  try {
    // oxlint-disable-next-line restricted/no-raw-fetch -- external NanoGPT billing API
    const response = await fetchImpl(
      `https://api.nano-gpt.com/api/v1/usage/requests/${encodeURIComponent(id)}`,
      { headers: { "x-api-key": apiKey }, signal: AbortSignal.timeout(3000) },
    );
    if (response.ok) {
      const parsed = receiptSchema.safeParse(await response.json());
      return parsed.success && parsed.data.request_id === id
        ? {
            kind: "receipt",
            usd: parsed.data.cost,
            accountedAt: new Date(parsed.data.created_at),
          }
        : { kind: "failed", reason: "invalid-or-non-USD-receipt" };
    }
    await response.body?.cancel();
    const reason = `HTTP ${response.status}`;
    if ([404, 429, 503].includes(response.status)) {
      const retryAfter = response.headers.get("retry-after") ?? "";
      const seconds = Number.parseFloat(retryAfter);
      const retryAt = /^\d+$/.test(retryAfter)
        ? Date.now() + seconds * 1000
        : Date.parse(retryAfter);
      return { kind: "retry", reason, retryAt };
    }
    return { kind: "failed", reason };
  } catch {
    return { kind: "retry", reason: "receipt-transport-error", retryAt: NaN };
  }
}

export function nanoGptReceiptExpired(startedAt: Date, now: Date): boolean {
  return now.getTime() >= startedAt.getTime() + RECEIPT_WINDOW_MS;
}

export function nextNanoGptLookup(
  startedAt: Date,
  now: Date,
  retryAt: number,
  attempts: number,
  random: () => number,
): Date | null {
  const next = new Date(
    Math.max(
      now.getTime() +
        (PROVIDER_ATTEMPT_RETRY_DELAYS_MS[attempts - 1] ?? RECEIPT_WINDOW_MS),
      Number.isFinite(retryAt) ? retryAt : 0,
    ) + Math.floor(random() * PROVIDER_ATTEMPT_JITTER_MS),
  );
  return nanoGptReceiptExpired(startedAt, next) ? null : next;
}
