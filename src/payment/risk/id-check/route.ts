import "server-only";

import { Methods } from "next-vibe/core/definition/enums";
import { endpointsHandler } from "next-vibe/core/route/multi";

import endpoint from "./definition";
import { setManualIdCheck } from "./repository";

export const { POST, tools } = endpointsHandler({
  endpoint,
  [Methods.POST]: {
    handler: async ({ data, user, logger, t }) =>
      await setManualIdCheck(data, user, logger, t),
  },
});
