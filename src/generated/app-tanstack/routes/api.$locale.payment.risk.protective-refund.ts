// AUTO-GENERATED from src/payment/risk/protective-refund/route.ts. Add "use custom" to this file to preserve customizations.
import { createFileRoute } from "@tanstack/react-router";

import { wrapNextApiRoute } from "../nextjs-compat-wrapper";

export const Route = createFileRoute(
  "/api/$locale/payment/risk/protective-refund",
)({
  server: {
    handlers: wrapNextApiRoute(
      () => import("@/payment/risk/protective-refund/route"),
    ),
  },
});
