/**
 * Per-request credit holds for the turn loop.
 *
 * A turn bills its model usage once, at the end. Before holds, each request
 * was bounded only by the balance at turn start minus this turn's own spend,
 * so requests running against one pool at the same time (parallel turns,
 * sub-agents, a second tab) each saw the whole balance and the later
 * settlement was capped: an under-charge (prod 2026-11-27, threads 9924860c
 * and bdf189b9 of one free pool settled 13 + 26 credits against 27.54).
 *
 * Every provider call of the turn now reserves its worst-case cost first
 * (CreditRepository.reserveModelRequest: pool-wide, under the pool's lock,
 * counting every live hold). A grant below the request's minimum refuses it
 * (402 on the first request, end of the loop on a later one); a smaller grant
 * never caps the request's output (StreamLoop.stepOutputBudget). The next request
 * settles the previous hold to that request's actual cost, the turn's model
 * charge deletes the turn's holds inside its debit (settlesTurnHolds), and
 * the loop releases whatever is left when it exits.
 */

import "server-only";

import { eq, inArray } from "drizzle-orm";
import type { TranslatedKeyType } from "next-vibe/core/i18n/core/scoped-translation";
import {
  type ErrorResponseType,
  ErrorResponseTypes,
  fail,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import type { CoreTool } from "next-vibe/platforms/ai/tools-loader";

import { creditHolds } from "@/credits/db";
import {
  CREDIT_HOLD_KEEPALIVE_MS,
  type CreditHoldHolder,
  CreditRepository,
} from "@/credits/repository";

import type { ChatModelOption } from "../../models";
import { worstCaseInputCredits } from "../core/input-cost-gate";
import {
  NATIVE_OVERHEAD_INPUT_TOKENS,
  type NativeRunMeter,
} from "../core/native-run-meter";
import {
  computeOutputCap,
  minAffordableOutputTokens,
  type OutputCap,
  worstCaseOutputCredits,
  worstCaseOutputTokenCost,
} from "../core/output-cost-cap";
import { stepOutputTokenLimit } from "../core/output-token-limit";
import type { StreamLoopState } from "./state";
import { TokenAccumulator } from "./token-accumulator";

/** An output cap the request can run with. */
export type AffordableCap = Exclude<OutputCap, { kind: "unaffordable" }>;

/**
 * Streamed characters per output token when sizing a request's hold at its
 * tool phase: deliberately low (real text is ~4), so the estimate errs high.
 */
const CONSERVATIVE_CHARS_PER_TOKEN = 2;

/** Invoices round up to a tenth of a credit (see computeOutputCap). */
function ceilTenth(credits: number): number {
  return Math.ceil(credits * 10 - 1e-9) / 10;
}

/**
 * Credits one prepared request may cost: `desired` = worst case under its
 * output cap (the whole remaining context when uncapped), `minimum` = the
 * smallest output worth starting it with. 0 for a free model (no hold).
 */
export function requestHoldCredits(params: {
  model: ChatModelOption;
  modelCost: number;
  inputTokens: number;
  cap: AffordableCap;
}): { desired: number; minimum: number } {
  const { model, modelCost, inputTokens, cap } = params;
  if (modelCost === 0) {
    return { desired: 0, minimum: 0 };
  }
  if (typeof model.creditCost === "number") {
    // Flat-priced: every request costs the full fee, whatever its length.
    return { desired: modelCost, minimum: modelCost };
  }
  const inputCredits = worstCaseInputCredits(model, inputTokens);
  const outputPrice = worstCaseOutputTokenCost(model, inputTokens);
  if (outputPrice === null || outputPrice <= 0) {
    return { desired: inputCredits, minimum: inputCredits };
  }
  const maxOutput =
    cap.kind === "capped"
      ? cap.maxOutputTokens
      : (stepOutputTokenLimit(model, inputTokens) ??
        Math.max(0, model.contextWindow - inputTokens));
  const minOutput = Math.min(minAffordableOutputTokens(model), maxOutput);
  return {
    desired: ceilTenth(
      inputCredits + worstCaseOutputCredits(model, maxOutput, inputTokens),
    ),
    minimum: ceilTenth(
      inputCredits + worstCaseOutputCredits(model, minOutput, inputTokens),
    ),
  };
}

export type RequestHoldOutcome =
  /** Reserved: run the request with this cap (tighter when held elsewhere). */
  | { kind: "granted"; cap: AffordableCap; inferenceMaxOutputTokens?: number }
  /** Other requests of the pool hold the credits this one needs. */
  | {
      kind: "refused";
      reservationDecision: "no-hold" | "insufficient-grant-released";
      requiredCredits: number;
      availableCredits: number;
      spendable: number;
      reserved: number;
      /** Total live holds when the reservation returned a refusal. */
      activeHolderCount?: number;
      /** Live holds refreshed within one keepalive tick (all, not sampled). */
      freshHolderCount?: number;
      freshHeldCredits?: number;
      /** A bounded sample of the pool's live holds, largest first. */
      holders: CreditHoldHolder[];
    }
  /** The hold could not be read or written (fail closed). */
  | {
      kind: "failed";
      message: TranslatedKeyType;
      inferenceRefusal?: ErrorResponseType;
    };

/**
 * A native run renews its grant in chunks of at least this many credits, so
 * a long agent turn takes a few pool locks instead of one per usage report.
 */
export const NATIVE_GRANT_CHUNK_CREDITS = 20;

/**
 * Smallest grant a native turn starts (or keeps running) with: ONE hidden
 * request at worst case: the prompt plus the CLI's own system prompt and
 * tools, uncached, and the model's minimum output.
 */
export function nativeRequestMinimumCredits(
  model: ChatModelOption,
  modelCost: number,
  inputTokens: number,
): number {
  if (modelCost === 0) {
    return 0;
  }
  const prompt = inputTokens + NATIVE_OVERHEAD_INPUT_TOKENS;
  return ceilTenth(
    worstCaseInputCredits(model, prompt) +
      worstCaseOutputCredits(model, minAffordableOutputTokens(model), prompt),
  );
}

/** Outcome of a native run grant check after a usage update. */
export type NativeGrantStop =
  /** The pool refused (or failed) the renewal the next request needs. */
  | { kind: "refused"; requiredCredits: number; availableCredits: number }
  /** The turn's own credit ceiling cannot pay another request. */
  | { kind: "ceiling"; requiredCredits: number; remainingCredits: number }
  /** Measured spend passed the ceiling: the CLI did not stop in time. */
  | { kind: "overrun"; spentCredits: number; ceilingCredits: number };

/** One reservation attempt of a native run grant. */
export type NativeChunkResult =
  | { kind: "granted"; granted: number }
  | {
      kind: "refused";
      outcome: Exclude<RequestHoldOutcome, { kind: "granted" }>;
    };

/** What the grant reads from the run's meter. */
export interface NativeGrantMeter {
  readonly turnEnded: boolean;
  liveCredits(): number;
  onUpdate(listener: () => void): void;
  stop(): void;
}

/**
 * Turn-wide credit grant of a native agent run: a first chunk before the CLI
 * starts, renewed (pool lock, reserveModelRequest) as the meter reports
 * spend, never above `ceiling` (the turn budget). When no grant can pay the
 * next hidden request, the run stops: `meter.stop()` asks the provider to
 * interrupt the CLI and `onStop` records the budget stop. The turn's charge
 * settles every hold (settlesTurnHolds); releaseAll frees the rest.
 */
export class NativeRunGrant {
  /** Credits held by this run (sum of its grants). */
  private held = 0;
  private readonly chunk: number;
  private operations = Promise.resolve();
  private checking = false;
  private stopped = false;
  private closing = false;
  private settlement?: Promise<number | undefined>;
  private readonly gatewayCalls = new Set<string>();
  private usedGateway = false;
  /** A sibling result may already have let the CLI start another request. */
  private gatewayContinued = false;

  constructor(
    private readonly deps: {
      meter: NativeGrantMeter;
      ceiling: number;
      /** One hidden request at worst case. */
      minimum: number;
      reserve: (desired: number, minimum: number) => Promise<NativeChunkResult>;
      shrink: (keepCredits: number) => Promise<number | null>;
      onStop: (stop: NativeGrantStop) => void;
    },
  ) {
    this.chunk = Math.max(NATIVE_GRANT_CHUNK_CREDITS, 4 * deps.minimum);
  }

  /** Reserve the first chunk; refused = the CLI never starts. */
  async start(): Promise<RequestHoldOutcome> {
    const { ceiling, minimum, meter } = this.deps;
    if (ceiling + 1e-9 < minimum) {
      return {
        kind: "refused",
        reservationDecision: "no-hold",
        requiredCredits: minimum,
        availableCredits: ceiling,
        spendable: ceiling,
        reserved: 0,
        holders: [],
      };
    }
    const first = await this.deps.reserve(
      Math.min(ceiling, this.chunk),
      minimum,
    );
    if (first.kind !== "granted") {
      return first.outcome;
    }
    this.held = first.granted;
    meter.onUpdate(() => this.check());
    return { kind: "granted", cap: { kind: "uncapped" } };
  }

  /** Credits currently held by the run. */
  heldCredits(): number {
    return this.held;
  }

  /** Stop mutating holds before settlement or release. */
  async close(): Promise<void> {
    this.closing = true;
    await this.operations;
  }

  /** A gateway call can reach a paid route even when its outer tool is free. */
  async startGatewayCall(id: string): Promise<boolean> {
    if (this.closing || this.stopped) {
      return false;
    }
    this.gatewayCalls.add(id);
    return this.enqueue(async () => {
      if (this.closing || this.stopped) {
        return false;
      }
      const spent = this.deps.meter.liveCredits();
      if (!this.gatewayContinued && this.held > spent) {
        const held = await this.deps.shrink(spent);
        if (held === null) {
          return false;
        }
        this.held = held;
      }
      this.usedGateway = true;
      // A usage report may have arrived while the shrink ran.
      return !this.closing && (await this.ensureCoverage(0));
    });
  }

  /** Reacquire one request before letting the CLI consume a persisted result. */
  async finishGatewayCall(id: string, stopping: boolean): Promise<void> {
    if (!this.gatewayCalls.has(id)) {
      return;
    }
    await this.enqueue(async () => {
      if (!this.gatewayCalls.delete(id)) {
        return;
      }
      if (this.gatewayCalls.size === 0) {
        this.gatewayContinued = false;
      } else if (!stopping) {
        this.gatewayContinued = true;
      }
      if (!this.closing && !this.stopped) {
        await this.ensureCoverage(stopping ? 0 : this.deps.minimum);
      }
    });
  }

  /**
   * Try to cover final usage reported during shutdown. A yielded turn can
   * collect only what it can still reserve without taking another call's hold.
   */
  settle(): Promise<number | undefined> {
    this.closing = true;
    this.settlement ??= this.enqueue(async () => {
      if (!this.usedGateway) {
        return undefined;
      }
      const missing = this.deps.meter.liveCredits() - this.held;
      if (missing > 1e-9) {
        const result = await this.deps.reserve(missing, 0.000001);
        if (result.kind === "granted") {
          this.held += result.granted;
        }
      }
      return this.held;
    });
    return this.settlement;
  }

  /** Usage updates and gateway boundaries share one queue of hold mutations. */
  check(): void {
    if (this.stopped || this.closing) {
      return;
    }
    let checked = this.deps.meter.liveCredits();
    const { ceiling } = this.deps;
    if (checked > ceiling + 1e-9) {
      this.stop({
        kind: "overrun",
        spentCredits: checked,
        ceilingCredits: ceiling,
      });
      return;
    }
    if (this.checking) {
      return;
    }
    this.checking = true;
    void this.enqueue(async () => {
      checked = this.deps.meter.liveCredits();
      if (this.stopped || this.closing) {
        return;
      }
      if (this.gatewayCalls.size > 0) {
        await this.ensureCoverage(
          this.gatewayContinued ? this.deps.minimum : 0,
        );
        return;
      }
      const { minimum } = this.deps;
      if (this.held - checked + 1e-9 >= minimum + this.chunk / 2) {
        return;
      }
      const room = ceiling - this.held;
      await this.ensureCoverage(
        minimum,
        Math.min(this.chunk, Math.max(0, room)),
      );
    }).finally(() => {
      this.checking = false;
      if (this.deps.meter.liveCredits() > checked + 1e-9) {
        this.check();
      }
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const pending = this.operations.then(operation);
    this.operations = pending.then(
      () => undefined,
      () => undefined,
    );
    return pending;
  }

  private async ensureCoverage(
    headroom: number,
    desired = 0,
  ): Promise<boolean> {
    while (!this.closing && !this.stopped) {
      const { ceiling, meter } = this.deps;
      const spent = meter.liveCredits();
      if (spent > ceiling + 1e-9) {
        this.stop({
          kind: "overrun",
          spentCredits: spent,
          ceilingCredits: ceiling,
        });
        return false;
      }
      // A terminal usage report is an invoice; the CLI cannot start another
      // request. Settlement collects it without reserving continuation credit.
      if (meter.turnEnded) {
        return true;
      }
      if (ceiling - spent + 1e-9 < headroom) {
        this.stop({
          kind: "ceiling",
          requiredCredits: headroom,
          remainingCredits: Math.max(0, ceiling - spent),
        });
        return false;
      }
      const needed = Math.max(0, spent + headroom - this.held);
      const target = Math.min(ceiling - this.held, Math.max(needed, desired));
      if (target < 0.000001 && needed <= 1e-9) {
        return true;
      }
      const result = await this.deps.reserve(
        target,
        needed > 0 ? needed : Math.min(target, 0.1),
      );
      if (result.kind === "granted" && result.granted > 0) {
        this.held += result.granted;
        desired = 0;
      } else if (meter.turnEnded || needed <= 1e-9) {
        desired = 0;
      } else {
        this.stop({
          kind: "refused",
          requiredCredits: needed,
          availableCredits:
            result.kind === "refused" && result.outcome.kind === "refused"
              ? result.outcome.availableCredits
              : 0,
        });
        return false;
      }
    }
    return false;
  }

  private stop(stop: NativeGrantStop): void {
    if (this.stopped || this.closing) {
      return;
    }
    this.stopped = true;
    this.deps.meter.stop();
    this.deps.onStop(stop);
  }
}

/** The holds of one StreamLoop run (ids live on the turn's db writer). */
export class TurnCreditHolds {
  /** Hold of the request in flight, and the turn's model charge before it. */
  private current: {
    holdId: string;
    spentBefore: number;
    granted: number;
    inputTokens: number;
    budgetModel: ChatModelOption;
    /** Output characters streamed by this request so far. */
    streamedChars: number;
    /** Lowered once at the tool phase (toolPhaseStarted). */
    shrunk: boolean;
  } | null = null;
  /** In-flight tool-phase shrink: settled before the next reservation. */
  private pendingShrink: Promise<void> | null = null;
  /** Re-extends the turn's live holds while the loop runs (releaseAll stops it). */
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  /** Native run grant: one turn-wide reservation renewed as the meter climbs. */
  private native: NativeRunGrant | null = null;
  private nativeHoldIds: string[] = [];

  constructor(
    private readonly state: {
      p: Pick<
        StreamLoopState["p"],
        | "ctx"
        | "model"
        | "modelConfig"
        | "modelCost"
        | "user"
        | "locale"
        | "logger"
        | "nativeMeter"
        | "streamAbortController"
        | "t"
        | "threadId"
      >;
    },
  ) {}

  /**
   * Reserve the next provider call before it is sent. Settles the previous
   * request's hold to its actual cost in the same transaction.
   */
  async reserve(params: {
    inputTokens: number;
    cap: AffordableCap;
    budgetModel: ChatModelOption;
  }): Promise<RequestHoldOutcome> {
    const { ctx, modelConfig, modelCost, model, user, locale, logger } =
      this.state.p;
    const { budgetModel, inputTokens } = params;
    const { desired, minimum } = requestHoldCredits({
      model: budgetModel,
      modelCost,
      inputTokens,
      cap: params.cap,
    });
    if (desired <= 0) {
      return { kind: "granted", cap: params.cap };
    }
    // A late shrink must never undercut the settled actual cost below.
    await this.pendingShrink;
    this.pendingShrink = null;
    const holds = ctx.dbWriter.creditHoldIds;
    const spentNow = TokenAccumulator.spentCredits(ctx, modelConfig);
    const previous = this.current;
    const result = await CreditRepository.reserveModelRequest(
      {
        user,
        model,
        desired,
        minimum,
        settle:
          previous && holds.includes(previous.holdId)
            ? {
                holdId: previous.holdId,
                amount: spentNow - previous.spentBefore,
              }
            : undefined,
        keepAlive: [...holds],
      },
      logger,
      ctx.dbWriter.deps.creditsT,
      locale,
    );
    if (!result.success) {
      return {
        kind: "failed",
        message: result.message,
        inferenceRefusal: result.inferenceAccess ? result : undefined,
      };
    }
    const { holdId, granted, available, spendable, reserved } = result.data;
    const holders = result.data.holders ?? [];
    if (holdId === null) {
      return {
        kind: "refused",
        reservationDecision: "no-hold",
        requiredCredits: minimum,
        availableCredits: available,
        spendable,
        reserved,
        activeHolderCount: result.data.activeHolderCount,
        freshHolderCount: result.data.freshHolderCount,
        freshHeldCredits: result.data.freshHeldCredits,
        holders,
      };
    }
    holds.push(holdId);
    this.startKeepAlive();
    this.current = {
      holdId,
      spentBefore: spentNow,
      granted,
      inputTokens,
      budgetModel,
      streamedChars: 0,
      shrunk: false,
    };
    if (granted + 1e-9 >= desired) {
      return {
        kind: "granted",
        cap: params.cap,
        inferenceMaxOutputTokens:
          result.data.inferenceLimited && params.cap.kind === "capped"
            ? params.cap.maxOutputTokens
            : undefined,
      };
    }
    // Other in-flight requests of the pool hold the rest: this request runs
    // inside its own grant, never on credits another request reserved.
    const cap = computeOutputCap({
      model: budgetModel,
      modelCost,
      remainingCredits: granted,
      inputTokens,
    });
    if (cap.kind === "unaffordable") {
      await this.release(holdId);
      return {
        kind: "refused",
        reservationDecision: "insufficient-grant-released",
        requiredCredits: cap.requiredCredits,
        availableCredits: available,
        spendable,
        reserved,
        holders,
      };
    }
    logger.debug("[AI Stream] Request hold below its worst-case cost", {
      model,
      desiredCredits: desired,
      grantedCredits: granted,
      maxOutputTokens: cap.kind === "capped" ? cap.maxOutputTokens : null,
    });
    return {
      kind: "granted",
      cap,
      inferenceMaxOutputTokens:
        result.data.inferenceLimited && cap.kind === "capped"
          ? cap.maxOutputTokens
          : undefined,
    };
  }

  /**
   * Reserve a native agent turn (one SDK request with many hidden requests)
   * as a turn-wide grant: a first chunk now, renewed under the pool lock as
   * the meter reports spend, never above `ceilingCredits` (the turn budget).
   * A renewal the pool refuses, or a ceiling that cannot pay another request,
   * stops the run through `onStop` (the loop interrupts the CLI). Billing is
   * the meter's measured usage, settled by the turn charge (settlesTurnHolds).
   */
  async reserveNativeRun(params: {
    meter: NativeRunMeter;
    inputTokens: number;
    ceilingCredits: number;
    onStop: (stop: NativeGrantStop) => void;
  }): Promise<RequestHoldOutcome> {
    const { meter, inputTokens, onStop } = params;
    const { modelConfig, modelCost } = this.state.p;
    if (modelCost === 0) {
      return { kind: "granted", cap: { kind: "uncapped" } };
    }
    const ceiling = Math.max(0, params.ceilingCredits);
    meter.setSpendCap(ceiling);
    const grant = new NativeRunGrant({
      meter,
      ceiling,
      minimum: nativeRequestMinimumCredits(modelConfig, modelCost, inputTokens),
      reserve: (desired, minimum): Promise<NativeChunkResult> =>
        this.reserveNativeChunk(desired, minimum),
      shrink: (keepCredits): Promise<number | null> =>
        this.shrinkNativeHolds(keepCredits),
      onStop,
    });
    const outcome = await grant.start();
    if (outcome.kind === "granted") {
      this.native = grant;
    }
    return outcome;
  }

  private async reserveNativeChunk(
    desired: number,
    minimum: number,
  ): Promise<NativeChunkResult> {
    const { ctx, model, user, locale, logger } = this.state.p;
    const holds = ctx.dbWriter.creditHoldIds;
    const result = await CreditRepository.reserveModelRequest(
      { user, model, desired, minimum, keepAlive: [...holds] },
      logger,
      ctx.dbWriter.deps.creditsT,
      locale,
    );
    if (!result.success) {
      return {
        kind: "refused",
        outcome: { kind: "failed", message: result.message },
      };
    }
    const { holdId, granted, available, spendable, reserved } = result.data;
    if (holdId === null) {
      return {
        kind: "refused",
        outcome: {
          kind: "refused",
          reservationDecision: "no-hold",
          requiredCredits: minimum,
          availableCredits: available,
          spendable,
          reserved,
          activeHolderCount: result.data.activeHolderCount,
          freshHolderCount: result.data.freshHolderCount,
          freshHeldCredits: result.data.freshHeldCredits,
          holders: result.data.holders ?? [],
        },
      };
    }
    holds.push(holdId);
    this.nativeHoldIds.push(holdId);
    this.startKeepAlive();
    logger.debug("[AI Stream] Native run credit grant", {
      model,
      desiredCredits: desired,
      grantedCredits: granted,
    });
    return { kind: "granted", granted };
  }

  /** Run after gateway validation and approval, before the route reserves its own credits. */
  wrapNativeGatewayTool(tool: CoreTool): CoreTool {
    const execute = tool.execute;
    if (!execute || !this.native) {
      return tool;
    }
    return {
      ...tool,
      execute: async (input, options) => {
        const { t, nativeMeter, streamAbortController } = this.state.p;
        const cancelled = (): boolean =>
          options.abortSignal?.aborted === true ||
          streamAbortController.signal.aborted;
        const declined = (): ReturnType<typeof fail> =>
          fail({
            message: t("errors.userDeclinedTool"),
            errorType: ErrorResponseTypes.BAD_REQUEST,
          });
        if (cancelled()) {
          return declined();
        }
        nativeMeter?.noteGatewayToolStarted();
        const ready = await this.native?.startGatewayCall(options.toolCallId);
        if (cancelled()) {
          if (!streamAbortController.signal.aborted) {
            await this.finishNativeGatewayTool(options.toolCallId, false);
          }
          return declined();
        }
        if (!ready) {
          return fail({
            message: t("errors.toolExecutionFailed"),
            errorType: ErrorResponseTypes.INTERNAL_ERROR,
          });
        }
        return await execute(input, options);
      },
    };
  }

  async finishNativeGatewayTool(id: string, stopping: boolean): Promise<void> {
    await this.native?.finishGatewayCall(
      id,
      stopping || this.state.p.streamAbortController.signal.aborted,
    );
  }

  async settleNativeRun(): Promise<number | undefined> {
    const reserved = await this.native?.settle();
    const measured = this.state.p.nativeMeter?.liveCredits() ?? 0;
    if (reserved !== undefined && reserved + 1e-9 < measured) {
      const { logger, model, threadId } = this.state.p;
      logger.warn(
        "[AI Stream] Native run usage exceeded its final reservation",
        {
          model,
          threadId,
          measuredCredits: measured,
          reservedCredits: reserved,
          uncollectedCredits: measured - reserved,
        },
      );
    }
    return reserved;
  }

  /** Only decreases the parent's own holds, atomically across all chunks. */
  private async shrinkNativeHolds(keepCredits: number): Promise<number | null> {
    const { logger } = this.state.p;
    try {
      const result = await db.transaction(async (tx) => {
        const now = new Date();
        const rows = await tx
          .select({
            id: creditHolds.id,
            amount: creditHolds.amount,
            expiresAt: creditHolds.expiresAt,
          })
          .from(creditHolds)
          .where(inArray(creditHolds.id, this.nativeHoldIds))
          .orderBy(creditHolds.createdAt, creditHolds.id)
          .for("update");
        let retained = 0;
        const released = new Set(this.nativeHoldIds);
        for (const { id, amount, expiresAt } of rows) {
          const keep = Math.min(amount, keepCredits - retained);
          if (keep <= 0 || expiresAt <= now) {
            continue;
          }
          if (keep + 1e-9 < amount) {
            await tx
              .update(creditHolds)
              .set({ amount: keep })
              .where(eq(creditHolds.id, id));
          }
          released.delete(id);
          retained += keep;
        }
        if (released.size > 0) {
          await tx
            .delete(creditHolds)
            .where(inArray(creditHolds.id, [...released]));
        }
        return { retained, released };
      });
      const { creditHoldIds } = this.state.p.ctx.dbWriter;
      for (const id of result.released) {
        const index = creditHoldIds.indexOf(id);
        if (index >= 0) {
          creditHoldIds.splice(index, 1);
        }
      }
      this.nativeHoldIds = this.nativeHoldIds.filter(
        (id) => !result.released.has(id),
      );
      return result.retained;
    } catch (error) {
      logger.error(
        "[AI Stream] Failed to resize native run credit holds before a gateway call",
        parseError(error),
      );
      return null;
    }
  }

  /** Output characters (text, reasoning, tool input) of the request in flight. */
  noteOutput(chars: number): void {
    if (this.current) {
      this.current.streamedChars += chars;
    }
  }

  /**
   * Free unused output capacity before handing control to tools. A nested
   * model call can need the same pool while this turn is waiting for it.
   * Keep the original minimum and price the completed output conservatively
   * when the provider did not report usage. The next request settles the
   * hold to the real cost.
   */
  toolPhaseStarted(usage?: {
    inputTokens?: number;
    outputTokens?: number;
    outputChars: number;
  }): Promise<void> | undefined {
    const current = this.current;
    if (!current || current.shrunk) {
      return this.pendingShrink ?? undefined;
    }
    current.shrunk = true;
    const { modelCost, logger } = this.state.p;
    const { budgetModel } = current;
    const { minimum } = requestHoldCredits({
      model: budgetModel,
      modelCost,
      inputTokens: current.inputTokens,
      cap: { kind: "uncapped" },
    });
    if (minimum + 1e-9 >= current.granted) {
      return undefined;
    }
    const inputTokens = Math.max(current.inputTokens, usage?.inputTokens ?? 0);
    const outputChars = Math.max(
      current.streamedChars,
      usage?.outputChars ?? 0,
    );
    const outputTokens =
      usage?.outputTokens && usage.outputTokens > 0
        ? usage.outputTokens
        : Math.ceil(outputChars / CONSERVATIVE_CHARS_PER_TOKEN) +
          minAffordableOutputTokens(budgetModel);
    const estimate = Math.max(
      minimum,
      ceilTenth(
        worstCaseInputCredits(budgetModel, inputTokens) +
          worstCaseOutputCredits(budgetModel, outputTokens, inputTokens),
      ),
    );
    if (estimate + 1e-9 >= current.granted) {
      return undefined;
    }
    this.pendingShrink = CreditRepository.shrinkCreditHold(
      current.holdId,
      estimate,
      logger,
    );
    return this.pendingShrink;
  }

  /** Free every hold the turn did not settle (the loop is exiting). */
  async releaseAll(): Promise<void> {
    const { ctx, logger } = this.state.p;
    await this.pendingShrink;
    this.pendingShrink = null;
    this.current = null;
    if (this.native) {
      // A renewal still in flight must not leave a hold behind.
      await this.native.close();
      this.native = null;
    }
    this.stopKeepAlive();
    await CreditRepository.releaseCreditHolds(
      ctx.dbWriter.creditHoldIds.splice(0),
      logger,
    );
  }

  /**
   * Holds expire after a short TTL so a killed process cannot block its pool
   * for long; a live turn (long reasoning, slow tools, a sub-agent) keeps its
   * holds by re-extending them on a timer until releaseAll.
   */
  private startKeepAlive(): void {
    if (this.keepAliveTimer) {
      return;
    }
    const { ctx, logger } = this.state.p;
    this.keepAliveTimer = setInterval(() => {
      void CreditRepository.extendCreditHolds(
        [...ctx.dbWriter.creditHoldIds],
        logger,
      );
    }, CREDIT_HOLD_KEEPALIVE_MS);
    // Never keeps the process alive on its own (shutdown drain).
    unrefTimer(this.keepAliveTimer);
  }

  private stopKeepAlive(): void {
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  private async release(holdId: string): Promise<void> {
    const { ctx, logger } = this.state.p;
    const holds = ctx.dbWriter.creditHoldIds;
    const index = holds.indexOf(holdId);
    if (index >= 0) {
      holds.splice(index, 1);
    }
    if (this.current?.holdId === holdId) {
      this.current = null;
    }
    await CreditRepository.releaseCreditHolds([holdId], logger);
  }
}

/**
 * Node/Bun timers are objects with unref(). Taken as a parameter so the union
 * survives (a typed const narrows to whichever setInterval overload the active
 * lib picked).
 */
function unrefTimer(handle: number | { unref?: () => void }): void {
  if (typeof handle === "object") {
    handle.unref?.();
  }
}
