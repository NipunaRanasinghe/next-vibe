import { describe, expect, it } from "bun:test";
import { ContentLevel, IntelligenceLevel } from "next-vibe/agent/skills/enum";
import type { AllowanceRefusal } from "next-vibe/core/route/response.schema";

import {
  findLighterStudioModel,
  isStudioRefusalBlocked,
} from "./studio-allowance";
import type { StudioModel } from "./studio-types";

function makeModel(overrides: Partial<StudioModel> & { id: string; name: string; rate: number }): StudioModel {
  return {
    detailPath: null,
    content: ContentLevel.UNCENSORED,
    requiresConsent: false,
    isTokenPriced: false,
    requiresImage: false,
    acceptsImage: false,
    providerRate: overrides.rate,
    providerApi: null,
    icon: "sparkles",
    provider: "Test",
    intelligence: IntelligenceLevel.SMART,
    fast: false,
    addedAt: null,
    ...overrides,
  };
}

const resetsAt = "2026-12-14T00:00:00.000Z";

describe("findLighterStudioModel", () => {
  const imageModels: StudioModel[] = [
    makeModel({ id: "qwen-edit", name: "Qwen Edit", rate: 6.5 }),
    makeModel({ id: "chroma", name: "Chroma", rate: 1.7 }),
    makeModel({ id: "z-image-base", name: "Z-Image Base", rate: 0.8 }),
    makeModel({
      id: "edit-only",
      name: "Edit Only",
      rate: 0.4,
      requiresImage: true,
    }),
  ];

  it("returns null when no studio image model fits the tapered 0.5-credit ceiling", () => {
    const pick = findLighterStudioModel({
      kind: "image",
      models: imageModels,
      currentModel: imageModels[0],
      cost: 6.5,
      remaining: 0.5,
    });
    expect(pick).toBeNull();
  });

  it("picks the strongest image model that fits the remaining allowance without requiring an image", () => {
    const pick = findLighterStudioModel({
      kind: "image",
      models: imageModels,
      currentModel: imageModels[0],
      cost: 6.5,
      remaining: 2.0,
    });
    expect(pick?.id).toBe("chroma");
  });

  it("uses exact estimateModelCost quotes for video models", () => {
    const videoModels: StudioModel[] = [
      makeModel({ id: "grok-video", name: "Grok Video", rate: 3.76 }),
      makeModel({ id: "fast-video", name: "Fast Video", rate: 1.5 }),
    ];
    expect(
      findLighterStudioModel({
        kind: "video",
        models: videoModels,
        currentModel: videoModels[0],
        cost: 18.8,
        remaining: 0.5,
        estimateModelCost: (m) => m.rate * 5,
      }),
    ).toBeNull();
    expect(
      findLighterStudioModel({
        kind: "video",
        models: videoModels,
        currentModel: videoModels[0],
        cost: 18.8,
        remaining: 8,
        estimateModelCost: (m) => m.rate * 5,
      })?.id,
    ).toBe("fast-video");
  });
});

describe("isStudioRefusalBlocked", () => {
  const poolAllowance: AllowanceRefusal = {
    scope: "pool",
    remaining: 0.5,
    requestedCredits: 6.5,
    resetsAt,
  };

  it("blocks signed-in repeat submits while the selected model exceeds the refused allowance ceiling", () => {
    for (const cost of [6.5, 1.7, 0.8, 18.8]) {
      expect(
        isStudioRefusalBlocked({
          outOfCredits: true,
          isGuest: false,
          allowance: poolAllowance,
          cost,
          refusedCost: undefined,
          hasPaidCredits: false,
        }),
      ).toBe(true);
    }
  });

  it("unblocks when switching to a setup within the remaining allowance or after buying paid credits", () => {
    expect(
      isStudioRefusalBlocked({
        outOfCredits: true,
        isGuest: false,
        allowance: poolAllowance,
        cost: 0.5,
        refusedCost: undefined,
        hasPaidCredits: false,
      }),
    ).toBe(false);
    expect(
      isStudioRefusalBlocked({
        outOfCredits: true,
        isGuest: false,
        allowance: poolAllowance,
        cost: 18.8,
        refusedCost: undefined,
        hasPaidCredits: true,
      }),
    ).toBe(false);
  });

  it("never blocks inFlight allowance refusals and preserves guest wallet refusal blocking", () => {
    expect(
      isStudioRefusalBlocked({
        outOfCredits: true,
        isGuest: false,
        allowance: { scope: "inFlight", remaining: 0, resetsAt },
        cost: 1.7,
        refusedCost: undefined,
        hasPaidCredits: false,
      }),
    ).toBe(false);
    expect(
      isStudioRefusalBlocked({
        outOfCredits: true,
        isGuest: true,
        allowance: undefined,
        cost: 2,
        refusedCost: 2,
        hasPaidCredits: false,
      }),
    ).toBe(true);
    expect(
      isStudioRefusalBlocked({
        outOfCredits: true,
        isGuest: true,
        allowance: undefined,
        cost: 1,
        refusedCost: 2,
        hasPaidCredits: false,
      }),
    ).toBe(false);
  });
});
