import "server-only";

import { Methods } from "next-vibe/core/definition/enums";
import { endpointsHandler } from "next-vibe/core/route/multi";

import definitions from "./definition";
import { RefundAppealReviewRepository } from "./repository";

export const { GET, POST, tools } = endpointsHandler({
  endpoint: definitions,
  [Methods.GET]: {
    handler: async ({ user, data, logger, t }) =>
      await RefundAppealReviewRepository.list(user, data, logger, t),
  },
  [Methods.POST]: {
    handler: async ({ user, data, logger, t }) =>
      await RefundAppealReviewRepository.decide(user, data, logger, t),
  },
});
