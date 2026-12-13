/**
 * Provider Costs Repository: settles recorded OpenRouter and NanoGPT attempts.
 *
 * Every OpenRouter chat-completion attempt is recorded at the fetch layer
 * (provider_generation_attempts, see providers/openrouter/generation-attempts).
 * Most carry the cost OpenRouter streamed (`usage.cost`). Attempts that ended
 * before their usage chunk (stop, client gone, stream error, guard resend,
 * process killed) do not: for those this task asks OpenRouter's generation
 * stats (GET /api/v1/generation?id=), staggered and with backoff, and fills
 * provider_cost_usd. A generation that answers 404 on every try was never
 * billed (cost 0).
 *
 * It also marks whether a ledger row (credit_transactions) carries the
 * generation id: unledgered attempts are cost we absorb. Users are never
 * charged from here (Max 2026-12-06: absorb the gap).
 */

import "server-only";

import { and, asc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { EndpointLogger } from "next-vibe/logger/types";

import { creditTransactions } from "@/credits/db";
import { CreditTransactionType } from "@/credits/enum";

import { ApiProvider } from "../../models/models";
import {
  type CutOffCostResult,
  reconcileCutOffStepCost,
} from "../repository/errors/cut-off-cost";
import {
  PROVIDER_ATTEMPT_JITTER_MS,
  PROVIDER_ATTEMPT_LOOKUP_GAP_MS,
  PROVIDER_ATTEMPT_RETRY_DELAYS_MS,
} from "./constants";
import {
  type NewProviderGenerationAttempt,
  type ProviderGenerationAttemptRow,
  providerGenerationAttempts,
} from "./db";
import type {
  ProviderCostsPostRequestOutput,
  ProviderCostsPostResponseOutput,
} from "./definition";
import { scopedTranslation } from "./i18n";
import {
  lookupNanoGptReceipt,
  nanoGptReceiptExpired,
  nextNanoGptLookup,
} from "./nano-gpt-receipts";

/** A claimed row is left alone by other runs (other HA node) for this long. */
const CLAIM_LEASE_MS = 15 * 60_000;
/** A ledger row is written after its attempts; look this far before them. */
const LEDGER_LOOKBACK_MS = 60 * 60_000;
/** Vendor allows 60 per minute per key, including overlapping settle runs. */
const NANO_GPT_LOOKUP_GAP_MS = 2100;
/** Leave time for OpenRouter within the shared five-minute job. */
const NANO_GPT_LOOKUPS_PER_RUN = 60;
const NANO_GPT_PROVIDER_ID: string = ApiProvider.NANO_GPT;

/** Injectable for tests (no live OpenRouter calls). */
export interface ProviderCostsDeps {
  lookup: (generationId: string) => Promise<CutOffCostResult>;
  lookupNanoGpt: typeof lookupNanoGptReceipt;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  random: () => number;
}

const defaultDeps: ProviderCostsDeps = {
  lookup: (generationId) =>
    reconcileCutOffStepCost({
      apiProvider: ApiProvider.OPENROUTER,
      generationId,
      // One call per run; the backoff lives in next_lookup_at.
      delaysMs: [0],
    }),
  lookupNanoGpt: lookupNanoGptReceipt,
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
  now: () => Date.now(),
  random: Math.random,
};

type RowUpdate = Partial<
  Pick<
    NewProviderGenerationAttempt,
    | "providerCostUsd"
    | "costSource"
    | "upstreamProvider"
    | "lookupState"
    | "lookupAttempts"
    | "nextLookupAt"
    | "lastLookupFailure"
    | "ledgered"
    | "settledAt"
    | "endedAt"
  >
>;

/** A request OpenRouter refused with a 4xx never became a billed generation. */
export function isUnbilledHttpRejection(
  row: Pick<ProviderGenerationAttemptRow, "endedBy" | "httpStatus">,
): boolean {
  return (
    row.endedBy === "http-error" &&
    row.httpStatus !== null &&
    row.httpStatus >= 400 &&
    row.httpStatus < 500
  );
}

/** What one lookup result does to a row (pure, tested). */
export function applyLookupResult(
  row: Pick<
    ProviderGenerationAttemptRow,
    "lookupAttempts" | "upstreamProvider"
  >,
  result: CutOffCostResult,
  now: Date,
  random: () => number,
): RowUpdate {
  const lookupAttempts = row.lookupAttempts + 1;
  if (result.kind === "reconciled") {
    return {
      providerCostUsd: result.costUsd,
      costSource: "generation-lookup",
      upstreamProvider: row.upstreamProvider ?? result.upstreamProvider,
      lookupState: "settled",
      lookupAttempts,
      lastLookupFailure: null,
      settledAt: now,
    };
  }
  switch (result.reason) {
    case "lookup-disabled-outside-production":
      return { lookupState: "lookup-disabled", settledAt: now };
    case "no-generation-id":
      return { lookupState: "no-id", settledAt: now };
    case "provider-has-no-cost-lookup":
    case "no-api-key":
      return {
        lookupState: "failed",
        lastLookupFailure: result.reason,
        settledAt: now,
      };
    case "stats-not-ready":
    case "lookup-failed": {
      const delay = PROVIDER_ATTEMPT_RETRY_DELAYS_MS[lookupAttempts - 1];
      const failure =
        result.reason === "stats-not-ready"
          ? "HTTP 404"
          : (result.lastFailure ?? result.reason);
      if (delay === undefined) {
        // 404 on every try: OpenRouter has no billed generation by that id.
        return result.reason === "stats-not-ready"
          ? {
              lookupState: "not-found",
              providerCostUsd: 0,
              costSource: "generation-lookup",
              lookupAttempts,
              lastLookupFailure: failure,
              settledAt: now,
            }
          : {
              lookupState: "failed",
              lookupAttempts,
              lastLookupFailure: failure,
              settledAt: now,
            };
      }
      return {
        lookupAttempts,
        lastLookupFailure: failure,
        nextLookupAt: new Date(
          now.getTime() +
            delay +
            Math.floor(random() * PROVIDER_ATTEMPT_JITTER_MS),
        ),
      };
    }
    default: {
      const exhaustive: never = result.reason;
      return exhaustive;
    }
  }
}

export class ProviderCostsRepository {
  static deps: ProviderCostsDeps = defaultDeps;

  static async settle(
    data: ProviderCostsPostRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<ProviderCostsPostResponseOutput>> {
    const deps = ProviderCostsRepository.deps;
    const startTime = deps.now();
    try {
      const rows = await ProviderCostsRepository.claimDue(
        data.batchSize,
        data.dryRun,
        new Date(startTime),
      );
      const ledgeredIds = await ProviderCostsRepository.findLedgeredIds(rows);

      let settled = 0;
      let lookedUp = 0;
      let retrying = 0;
      let notFound = 0;
      let failed = 0;
      let ledgered = 0;
      let absorbedCostUsd = 0;
      let nanoLookups = 0;
      let nextNanoGptCallAt = 0;
      const failures = new Set<string>();
      const failedRows: string[] = [];

      for (const row of rows) {
        const isNanoGpt = row.apiProvider === NANO_GPT_PROVIDER_ID;
        const isLedgered =
          row.absorptionReason === null &&
          row.generationId !== null &&
          ledgeredIds.get(row.apiProvider)?.has(row.generationId) === true;
        let update: RowUpdate;
        if (row.providerCostUsd !== null || row.generationId === null) {
          update = {
            lookupState: row.generationId === null ? "no-id" : "settled",
            settledAt: new Date(deps.now()),
          };
        } else if (isNanoGpt && isLedgered) {
          // A customer debit already carries the receipt id and its cost.
          update = { lookupState: "settled", settledAt: new Date(deps.now()) };
        } else if (!isNanoGpt && isUnbilledHttpRejection(row)) {
          // A 4xx answer produced no generation: nothing to look up and
          // nothing billed (prod 2026-12-09: three 403 attempts spent five
          // lookups each on ids OpenRouter never stored, then gave up).
          update = {
            lookupState: "not-found",
            providerCostUsd: 0,
            lastLookupFailure: `HTTP ${row.httpStatus} rejection, never billed`,
            settledAt: new Date(deps.now()),
          };
        } else if (data.dryRun) {
          continue;
        } else if (isNanoGpt) {
          if (nanoLookups >= NANO_GPT_LOOKUPS_PER_RUN) {
            // The claim lease makes this row available for a later run.
            continue;
          }
          const wait = nextNanoGptCallAt - deps.now();
          if (wait > 0) {
            await deps.sleep(wait);
          }
          nextNanoGptCallAt = deps.now() + NANO_GPT_LOOKUP_GAP_MS;
          update = await ProviderCostsRepository.settleNanoGpt(
            row,
            row.generationId,
            deps,
          );
          if (update.lookupAttempts !== undefined) {
            nanoLookups += 1;
            lookedUp += 1;
          }
        } else {
          if (lookedUp > 0) {
            await deps.sleep(PROVIDER_ATTEMPT_LOOKUP_GAP_MS);
          }
          lookedUp += 1;
          const result = await deps.lookup(row.generationId);
          update = applyLookupResult(
            row,
            result,
            new Date(deps.now()),
            deps.random,
          );
        }
        update.ledgered =
          row.generationId === null && row.absorptionReason === null
            ? null
            : isLedgered;

        const finalState = update.lookupState ?? row.lookupState;
        const cost = update.providerCostUsd ?? row.providerCostUsd;
        if (finalState === "settled") {
          settled += 1;
        } else if (finalState === "not-found") {
          notFound += 1;
        } else if (finalState === "failed") {
          failed += 1;
          failures.add(update.lastLookupFailure ?? "unknown");
          failedRows.push(
            `${row.generationId ?? row.id}:${row.endedBy ?? "open"}:${row.httpStatus ?? "-"}:${row.modelId ?? "-"}`,
          );
        } else if (finalState === "pending") {
          retrying += 1;
        }
        if (isLedgered) {
          ledgered += 1;
        } else if (finalState === "settled" && cost !== null) {
          absorbedCostUsd += cost;
        }
        if (data.dryRun) {
          continue;
        }
        await db
          .update(providerGenerationAttempts)
          .set(update)
          .where(eq(providerGenerationAttempts.id, row.id));
      }

      if (absorbedCostUsd > 0) {
        logger.info(
          "[ProviderCosts] Provider requests billed outside the ledger",
          {
            absorbedCostUsd: Math.round(absorbedCostUsd * 1e6) / 1e6,
            rows: rows.length,
            ledgered,
            notFound,
          },
        );
      }
      if (failed > 0) {
        logger.error("[ProviderCosts] Generation cost lookups gave up", {
          failed,
          failures: [...failures].join(","),
          failedRows: failedRows.slice(0, 10).join(","),
        });
      }

      return success({
        claimed: rows.length,
        settled,
        lookedUp,
        retrying,
        notFound,
        failed,
        ledgered,
        absorbedCostUsd: Math.round(absorbedCostUsd * 1e6) / 1e6,
        executionTimeMs: deps.now() - startTime,
      });
    } catch (error) {
      logger.error("[ProviderCosts] Settling generation attempts failed", {
        error: parseError(error).message,
      });
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("errors.failed", { error: parseError(error).message }),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }

  private static async settleNanoGpt(
    row: ProviderGenerationAttemptRow,
    generationId: string,
    deps: ProviderCostsDeps,
  ): Promise<RowUpdate> {
    const now = new Date(deps.now());
    if (nanoGptReceiptExpired(row.startedAt, now)) {
      return {
        lookupState: "failed",
        lastLookupFailure: "NanoGPT receipt window expired",
        settledAt: now,
      };
    }
    const result = await deps.lookupNanoGpt(generationId);
    const lookupAttempts = row.lookupAttempts + 1;
    if (result.kind === "disabled") {
      return { lookupState: "lookup-disabled", settledAt: now };
    }
    if (result.kind === "receipt") {
      return {
        lookupState: "settled",
        providerCostUsd: result.usd,
        costSource: "generation-lookup",
        endedAt: result.accountedAt,
        lookupAttempts,
        lastLookupFailure: null,
        settledAt: now,
      };
    }
    if (result.kind === "retry") {
      const next = nextNanoGptLookup(
        row.startedAt,
        new Date(deps.now()),
        result.retryAt,
        lookupAttempts,
        deps.random,
      );
      if (next !== null) {
        return {
          nextLookupAt: next,
          lookupAttempts,
          lastLookupFailure: result.reason,
        };
      }
    }
    // A missing NanoGPT receipt is unresolved. The API does not assert free usage.
    return {
      lookupState: "failed",
      lookupAttempts,
      lastLookupFailure: result.reason,
      settledAt: now,
    };
  }

  /**
   * Due pending rows, oldest first. Claimed by pushing next_lookup_at out by
   * a lease, so the other HA node's run skips them (SKIP LOCKED + lease).
   */
  private static async claimDue(
    batchSize: number,
    dryRun: boolean,
    now: Date,
  ): Promise<ProviderGenerationAttemptRow[]> {
    const due = and(
      eq(providerGenerationAttempts.lookupState, "pending"),
      lte(providerGenerationAttempts.nextLookupAt, now),
    );
    if (dryRun) {
      return db
        .select()
        .from(providerGenerationAttempts)
        .where(due)
        .orderBy(asc(providerGenerationAttempts.nextLookupAt))
        .limit(batchSize);
    }
    return db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(providerGenerationAttempts)
        .where(due)
        .orderBy(asc(providerGenerationAttempts.nextLookupAt))
        .limit(batchSize)
        .for("update", { skipLocked: true });
      if (rows.length > 0) {
        await tx
          .update(providerGenerationAttempts)
          .set({ nextLookupAt: new Date(now.getTime() + CLAIM_LEASE_MS) })
          .where(
            inArray(
              providerGenerationAttempts.id,
              rows.map((row) => row.id),
            ),
          );
      }
      return rows;
    });
  }

  /** Generation ids of `rows` that a usage ledger row carries. */
  private static async findLedgeredIds(
    rows: readonly ProviderGenerationAttemptRow[],
  ): Promise<Map<string, Set<string>>> {
    const ids = [
      ...new Set(
        rows
          .map((row) => row.generationId)
          .filter((id): id is string => id !== null),
      ),
    ];
    if (ids.length === 0) {
      return new Map();
    }
    const earliest = Math.min(...rows.map((row) => row.startedAt.getTime()));
    const idArray = sql`array[${sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    )}]::text[]`;
    const matches = await db
      .select({
        apiProvider: sql<
          string | null
        >`${creditTransactions.metadata}->>'apiProvider'`,
        providerJobId: creditTransactions.providerJobId,
        providerJobIds: sql<
          string[] | null
        >`${creditTransactions.metadata}->'providerJobIds'`,
      })
      .from(creditTransactions)
      .where(
        and(
          eq(creditTransactions.type, CreditTransactionType.USAGE),
          sql`${creditTransactions.amount} < 0`,
          gte(
            creditTransactions.createdAt,
            new Date(earliest - LEDGER_LOOKBACK_MS),
          ),
          or(
            inArray(creditTransactions.providerJobId, ids),
            sql`(${creditTransactions.metadata}->'providerJobIds') ?| ${idArray}`,
          ),
        ),
      );
    const wanted = new Set(ids);
    const found = new Map<string, Set<string>>();
    for (const match of matches) {
      // Older OpenRouter rows can predate the apiProvider stamp.
      const apiProvider = match.apiProvider ?? ApiProvider.OPENROUTER;
      const providerIds = found.get(apiProvider) ?? new Set<string>();
      for (const id of [match.providerJobId, ...(match.providerJobIds ?? [])]) {
        if (id && wanted.has(id)) {
          providerIds.add(id);
        }
      }
      found.set(apiProvider, providerIds);
    }
    return found;
  }
}
