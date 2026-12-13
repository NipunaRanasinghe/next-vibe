/**
 * Pure helpers for Media Studio daily-allowance refusals: picking a cheaper
 * model on the same Studio surface when one fits the server-reported ceiling,
 * and blocking repeat submits that still exceed the refused ceiling.
 */

import { hasVariableSttPrice } from "next-vibe/agent/speech-to-text/models";
import type { AllowanceRefusal } from "next-vibe/core/route/response.schema";

import type { CreateKind } from "./create-kinds";
import type { StudioModel } from "./studio-types";

export function findLighterStudioModel({
  kind,
  models,
  currentModel,
  cost,
  remaining,
  estimateModelCost,
}: {
  kind: CreateKind;
  models: readonly StudioModel[];
  currentModel: StudioModel | undefined;
  cost: number | undefined;
  remaining: number;
  estimateModelCost?: (candidate: StudioModel) => number | undefined;
}): StudioModel | null {
  if (!(remaining > 0)) {
    return null;
  }
  let best: { model: StudioModel; estimated: number } | null = null;
  for (const candidate of models) {
    if (
      candidate.id === currentModel?.id ||
      (candidate.requiresImage && !currentModel?.requiresImage)
    ) {
      continue;
    }
    const estimated = estimateStudioCandidateCost({
      kind,
      candidate,
      currentModel,
      cost,
      estimateModelCost,
    });
    if (estimated === undefined || !(estimated > 0) || estimated > remaining) {
      continue;
    }
    if (!best || estimated > best.estimated) {
      best = { model: candidate, estimated };
    }
  }
  return best?.model ?? null;
}

function estimateStudioCandidateCost({
  kind,
  candidate,
  currentModel,
  cost,
  estimateModelCost,
}: {
  kind: CreateKind;
  candidate: StudioModel;
  currentModel: StudioModel | undefined;
  cost: number | undefined;
  estimateModelCost?: (candidate: StudioModel) => number | undefined;
}): number | undefined {
  if (estimateModelCost) {
    return estimateModelCost(candidate);
  }
  if (kind === "image" || kind === "music") {
    return candidate.rate;
  }
  if (kind === "sound" || kind === "speech" || kind === "transcribe") {
    if (
      !currentModel ||
      !(currentModel.rate > 0) ||
      cost === undefined ||
      hasVariableSttPrice(candidate.id, candidate.providerApi ?? undefined)
    ) {
      return undefined;
    }
    return candidate.rate * (cost / currentModel.rate);
  }
  return undefined;
}

export function isStudioRefusalBlocked({
  outOfCredits,
  isGuest,
  allowance,
  cost,
  refusedCost,
  hasPaidCredits,
}: {
  outOfCredits: boolean;
  isGuest: boolean;
  allowance: AllowanceRefusal | undefined;
  cost: number | undefined;
  refusedCost: number | undefined;
  hasPaidCredits: boolean;
}): boolean {
  if (!outOfCredits) {
    return false;
  }
  if (allowance) {
    // A running reply frees its held credits shortly; keep retry available.
    if (allowance.scope === "inFlight" || hasPaidCredits) {
      return false;
    }
    if (cost !== undefined) {
      return cost > allowance.remaining;
    }
    return allowance.remaining <= 0;
  }
  return (
    isGuest &&
    cost !== undefined &&
    refusedCost !== undefined &&
    cost >= refusedCost
  );
}
