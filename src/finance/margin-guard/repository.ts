/**
 * Provider margin guard repository: reads the wallet hours of the last closed
 * UTC day, the ledger rows and the absorbed generation attempts of the same
 * day, evaluates them (logic.ts) and mails hi@ with thea@ in copy when a
 * provider or model is below 30% net. Every provider gets a reconcile line
 * over the actual wallet intervals with spend evidence. The model check
 * keeps its UTC-day window. Read-only on finance, ledger and attempt data.
 */

import "server-only";

import {
  and,
  gt,
  gte,
  inArray,
  isNotNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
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
import { notSignupCarryover } from "@/credits/usage-filter";
import {
  PLATFORM_SENDER,
  sendViaPlatformMailer,
} from "@/messenger/system-mailbox/platform-send";
import { absorbedCostGroups } from "@/vibe/agent/ai-stream/provider-costs/absorbed";
import { providerGenerationAttempts } from "@/vibe/agent/ai-stream/provider-costs/db";
import { imageGenModelDefinitions } from "@/vibe/agent/image-generation/models";
import {
  ApiProvider,
  getProviderFundingFactor,
} from "@/vibe/agent/models/models";
import { musicGenModelDefinitions } from "@/vibe/agent/music-generation/models";
import { videoGenModelDefinitions } from "@/vibe/agent/video-generation/models";

import { FINANCE_CONFIG } from "../config";
import { listedCreditsToProviderCostUsd } from "../cost-providers";
import { financeProviderSnapshots } from "../db";
import type { FinanceT } from "../i18n";
import { startOfUtcDay } from "../logic";
import { PROVIDER_ADAPTERS } from "../sources/providers";
import type {
  FinanceMarginGuardRequest,
  FinanceMarginGuardResponse,
} from "./definition";
import {
  evaluateMargins,
  formatFinding,
  formatReconcile,
  type ModelWindowTotals,
  type ProviderWindowTotals,
  reconcileProvider,
  type WalletSpendPeriod,
  walletSpendPeriods,
} from "./logic";

const OPS_CC = "thea@unbottled.ai";
const OPS_LOCALE: CountryLanguage = "en-GLOBAL";
const WINDOW_HOURS = 24;

const MEDIA_MODEL_IDS: ReadonlySet<string> = new Set([
  ...Object.keys(imageGenModelDefinitions),
  ...Object.keys(videoGenModelDefinitions),
  ...Object.keys(musicGenModelDefinitions),
]);

/**
 * Cash per USD of wallet spend. OpenRouter's key counter is in OpenRouter
 * credits, bought with the card funding fee; the other wallets are cash USD.
 */
function walletCashFactor(apiProviders: readonly string[]): number {
  return apiProviders.includes(ApiProvider.OPENROUTER)
    ? getProviderFundingFactor(ApiProvider.OPENROUTER)
    : 1;
}

interface LedgerGroup {
  /** UTC hour of the rows, e.g. "2026-12-08T13". */
  hour: string;
  apiProvider: string;
  modelId: string | null;
  credits: number;
  costUsd: number;
  jobs: number;
}

/** Map key of one model at one provider. */
function modelKey(apiProvider: string, modelId: string): string {
  return `${apiProvider}\u0000${modelId}`;
}

interface AbsorbedGroup {
  /** UTC hour the attempts started, e.g. "2026-12-08T13". */
  hour: string;
  apiProvider: string;
  modelId: string | null;
  absorbedUsd: number;
  attempts: number;
}

interface WalletCoverage {
  apiProviders: readonly string[];
  periods: readonly WalletSpendPeriod[];
}

export class FinanceMarginGuardRepository {
  /** Model costs are grouped by model for the last closed UTC day. */
  static window(now: Date): { from: Date; to: Date } {
    const to = startOfUtcDay(now);
    return {
      from: new Date(to.getTime() - WINDOW_HOURS * FINANCE_CONFIG.hourMs),
      to,
    };
  }

  /** Absorbed attempt cost per UTC hour, provider and model in [from, to). */
  private static async absorbedGroups(
    from: Date,
    to: Date,
  ): Promise<AbsorbedGroup[]> {
    const rows = await absorbedCostGroups({ from, to, bucket: "hour" });
    return rows
      .filter((row) => row.attempts > 0)
      .map((row) => ({
        hour: row.day,
        apiProvider: row.apiProvider,
        modelId: row.modelId,
        absorbedUsd: row.absorbedUsd,
        attempts: row.attempts,
      }));
  }

  private static async ledgerGroups(
    from: Date,
    to: Date,
    coverage?: readonly WalletCoverage[],
  ): Promise<LedgerGroup[]> {
    const apiProvider = sql<string>`${creditTransactions.metadata}->>'apiProvider'`;
    const upstream = sql`(${creditTransactions.metadata}->>'upstreamCostUsd')::numeric`;
    const fallback = sql`(${creditTransactions.metadata}->>'fallbackCostUsd')::numeric`;
    const listedUsdPerCredit = listedCreditsToProviderCostUsd(1);
    const hour = sql<string>`to_char(date_trunc('hour', ${creditTransactions.createdAt}), 'YYYY-MM-DD"T"HH24')`;
    const rows = await db
      .select({
        hour,
        apiProvider,
        modelId: creditTransactions.modelId,
        credits: sql<string>`sum(-${creditTransactions.amount})`,
        costUsd: sql<string>`sum(case
          when ${apiProvider} = ${ApiProvider.VENICE_AI} and ${upstream} is null and ${fallback} is null
            then -${creditTransactions.amount} * ${listedUsdPerCredit}::numeric
          else coalesce(${upstream}, 0) + coalesce(${fallback}, 0)
        end)`,
        jobs: sql<string>`count(distinct coalesce(${creditTransactions.providerJobId}, ${creditTransactions.messageId}::text, ${creditTransactions.id}::text))`,
      })
      .from(creditTransactions)
      .where(
        and(
          sql`${creditTransactions.type} = ${CreditTransactionType.USAGE}`,
          coverage
            ? this.walletWindowCondition(
                apiProvider,
                sql`${creditTransactions.createdAt}`,
                coverage,
              )
            : and(
                gte(creditTransactions.createdAt, from),
                lt(creditTransactions.createdAt, to),
              ),
          lt(creditTransactions.amount, 0),
          notSignupCarryover,
          sql`${apiProvider} is not null`,
        ),
      )
      .groupBy(hour, apiProvider, creditTransactions.modelId);
    return rows.map((row) => ({
      hour: row.hour,
      apiProvider: row.apiProvider,
      modelId: row.modelId,
      credits: Number(row.credits),
      costUsd: Number(row.costUsd),
      jobs: Number(row.jobs),
    }));
  }

  private static walletWindowCondition(
    apiProvider: SQL,
    timestamp: SQL,
    coverage: readonly WalletCoverage[],
  ): SQL {
    return (
      or(
        ...coverage
          .filter(
            ({ apiProviders, periods }) =>
              apiProviders.length > 0 && periods.length > 0,
          )
          .map(({ apiProviders, periods }) =>
            and(
              inArray(apiProvider, apiProviders),
              or(
                ...periods.map(
                  ({ from, to }) =>
                    sql`${timestamp} >= ${from.toISOString()} and ${timestamp} < ${to.toISOString()}`,
                ),
              ),
            ),
          ),
      ) ?? sql`false`
    );
  }

  /** Wallet counters see a charge when the provider completes the attempt. */
  private static async walletAttemptCosts(
    coverage: readonly WalletCoverage[],
  ): Promise<Map<string, { absorbed: number; reported: number }>> {
    const attempts = providerGenerationAttempts;
    const rows = await db
      .select({
        provider: attempts.apiProvider,
        absorbed:
          sql`coalesce(sum(${attempts.providerCostUsd}) filter (where ${attempts.ledgered} = false), 0)`.mapWith(
            Number,
          ),
        reported:
          sql`coalesce(sum(${attempts.providerCostUsd}) filter (where ${attempts.costSource} in ('stream-usage', 'generation-lookup')), 0)`.mapWith(
            Number,
          ),
      })
      .from(attempts)
      .where(
        and(
          isNotNull(attempts.ledgered),
          isNotNull(attempts.providerCostUsd),
          this.walletWindowCondition(
            sql`${attempts.apiProvider}`,
            sql`coalesce(${attempts.endedAt}, ${attempts.startedAt})`,
            coverage,
          ),
        ),
      )
      .groupBy(attempts.apiProvider);
    return new Map(rows.map((row) => [row.provider, row]));
  }

  /**
   * Model totals: every media model with ledger rows, and every model with
   * absorbed attempts (its ledger rows of the day joined in).
   */
  static modelTotals(
    ledger: readonly LedgerGroup[],
    absorbed: readonly AbsorbedGroup[],
  ): ModelWindowTotals[] {
    const models = new Map<string, ModelWindowTotals>();
    const entry = (apiProvider: string, modelId: string): ModelWindowTotals => {
      const existing = models.get(modelKey(apiProvider, modelId));
      if (existing) {
        return existing;
      }
      const created: ModelWindowTotals = {
        modelId,
        apiProvider,
        jobs: 0,
        ledgerCostUsd: 0,
        absorbedCostUsd: 0,
        absorbedAttempts: 0,
        credits: 0,
        costCashFactor: getProviderFundingFactor(apiProvider),
      };
      models.set(modelKey(apiProvider, modelId), created);
      return created;
    };
    const absorbedModels = new Set(
      absorbed.flatMap((row) =>
        row.modelId === null ? [] : [modelKey(row.apiProvider, row.modelId)],
      ),
    );
    for (const row of ledger) {
      if (
        row.modelId === null ||
        (!MEDIA_MODEL_IDS.has(row.modelId) &&
          !absorbedModels.has(modelKey(row.apiProvider, row.modelId)))
      ) {
        continue;
      }
      const model = entry(row.apiProvider, row.modelId);
      model.jobs += row.jobs;
      model.ledgerCostUsd += row.costUsd;
      model.credits += row.credits;
    }
    for (const row of absorbed) {
      if (row.modelId === null) {
        continue;
      }
      const model = entry(row.apiProvider, row.modelId);
      model.absorbedCostUsd += row.absorbedUsd;
      model.absorbedAttempts += row.attempts;
    }
    return [...models.values()];
  }

  /**
   * Choose the buckets closing on the named day. Retain the actual captures
   * so credit and attempt timestamps are compared over the measured debits.
   */
  private static async walletTotals(
    from: Date,
    to: Date,
  ): Promise<
    Map<string, { usd: number; hours: number; periods: WalletSpendPeriod[] }>
  > {
    const rows = await db
      .select({
        provider: financeProviderSnapshots.provider,
        capturedAt: financeProviderSnapshots.capturedAt,
        elapsedHours: financeProviderSnapshots.elapsedHours,
        usd: financeProviderSnapshots.spendUsd,
      })
      .from(financeProviderSnapshots)
      .where(
        and(
          gt(financeProviderSnapshots.bucketAt, from),
          lte(financeProviderSnapshots.bucketAt, to),
          inArray(financeProviderSnapshots.spendEvidence, [
            "counter",
            "balance-delta",
          ]),
          isNotNull(financeProviderSnapshots.spendUsd),
        ),
      );
    const byProvider = new Map<
      string,
      {
        usd: number;
        buckets: { capturedAt: Date; elapsedHours: number | null }[];
      }
    >();
    for (const row of rows) {
      const entry = byProvider.get(row.provider) ?? { usd: 0, buckets: [] };
      entry.usd += row.usd ?? 0;
      entry.buckets.push({
        capturedAt: row.capturedAt,
        elapsedHours: row.elapsedHours,
      });
      byProvider.set(row.provider, entry);
    }
    return new Map(
      [...byProvider].map(([provider, entry]) => [
        provider,
        {
          usd: entry.usd,
          hours: entry.buckets.length,
          periods: walletSpendPeriods(entry.buckets),
        },
      ]),
    );
  }

  static async check(
    data: FinanceMarginGuardRequest,
    logger: EndpointLogger,
    t: FinanceT,
    now: Date = new Date(),
  ): Promise<ResponseType<FinanceMarginGuardResponse>> {
    try {
      const { from, to } = this.window(now);
      const wallets = await this.walletTotals(from, to);
      const adapters = PROVIDER_ADAPTERS.flatMap((adapter) => {
        const wallet = wallets.get(adapter.source);
        return adapter.spendBasis === "provider-api" && wallet
          ? [{ adapter, wallet }]
          : [];
      });
      const coverage = adapters.map(({ adapter, wallet }) => ({
        apiProviders: adapter.apiProviders,
        periods: wallet.periods,
      }));
      const [ledger, absorbed, walletLedger, attemptCosts] = await Promise.all([
        this.ledgerGroups(from, to),
        this.absorbedGroups(from, to),
        this.ledgerGroups(from, to, coverage),
        this.walletAttemptCosts(coverage),
      ]);

      const providers: ProviderWindowTotals[] = [];
      for (const { adapter, wallet } of adapters) {
        const rows = walletLedger.filter((row) =>
          adapter.apiProviders.includes(row.apiProvider),
        );
        const costs = adapter.apiProviders.map((api) => attemptCosts.get(api));
        const absorbedCostUsd = costs.reduce(
          (sum, cost) => sum + (cost?.absorbed ?? 0),
          0,
        );
        providers.push({
          label: adapter.label,
          walletUsd: wallet.usd,
          walletHours: wallet.hours,
          walletCashFactor: walletCashFactor(adapter.apiProviders),
          ledgerCostUsd: rows.reduce((sum, row) => sum + row.costUsd, 0),
          absorbedCostUsd,
          reportedAttemptCostUsd: costs.reduce(
            (sum, cost) => sum + (cost?.reported ?? 0),
            0,
          ),
          credits: rows.reduce((sum, row) => sum + row.credits, 0),
        });
      }

      const models = this.modelTotals(ledger, absorbed);

      const { checked, below } = evaluateMargins({ providers, models });
      const lines = below.map(formatFinding);
      const reconcile = providers
        .filter(
          (provider) => provider.walletUsd > 0 || provider.absorbedCostUsd > 0,
        )
        .map((provider) => formatReconcile(reconcileProvider(provider)));
      const absorbedLines = models
        .filter((model) => model.absorbedCostUsd > 0)
        .toSorted((a, b) => b.absorbedCostUsd - a.absorbedCostUsd)
        .map(
          (model) =>
            `Absorbed ${model.modelId} (${model.apiProvider}): $${model.absorbedCostUsd.toFixed(4)} over ${model.absorbedAttempts} attempts charged to no user`,
        );
      let alertsSent = 0;
      if (lines.length > 0 && !data.dryRun) {
        const sent = await sendViaPlatformMailer(
          {
            to: PLATFORM_SENDER,
            ccEmail: OPS_CC,
            subject: `[unbottled] ${below.length} below 30% net margin (24 h to ${to.toISOString().slice(0, 13)}:00 UTC)`,
            text: [
              `Window ${from.toISOString()} .. ${to.toISOString()} (UTC). Target: 30% net on paid usage.`,
              "",
              ...lines,
              "",
              ...reconcile,
              ...absorbedLines,
              "",
              "Provider lines compare wallet debits with credits charged between the same balance readings. Top-up intervals without measured debits are excluded from both sides. Model lines compare costs and credits per model for the UTC day. Absorbed attempts are provider charges with no corresponding debit in the credit ledger.",
              "Before repricing, rule out a provider refund or top-up inside the window and failed jobs the provider billed (error log). Price fixes go into the provider's factor in src/vibe/agent/models/models.ts, evidence into provider-margin.ts.",
            ].join("\n"),
          },
          logger,
          OPS_LOCALE,
        );
        if (!sent.ok) {
          logger.error("Margin guard alert mail failed", {
            below: below.length,
          });
          return fail({
            message: t("errors.server.title"),
            errorType: ErrorResponseTypes.EMAIL_ERROR,
          });
        }
        alertsSent = 1;
      }
      if (below.length > 0) {
        logger.info("Margin guard: below 30% net", { findings: lines });
      }
      return success({
        windowFrom: from.toISOString(),
        windowTo: to.toISOString(),
        providersChecked: checked.filter((f) => f.scope === "provider").length,
        modelsChecked: checked.filter((f) => f.scope === "model").length,
        alertsSent,
        belowTarget: lines.join("\n"),
        reconcile: [...reconcile, ...absorbedLines].join("\n"),
      });
    } catch (error) {
      logger.error("Margin guard check failed", parseError(error));
      return fail({
        message: t("errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
