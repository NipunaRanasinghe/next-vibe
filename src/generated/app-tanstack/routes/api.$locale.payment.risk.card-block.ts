// AUTO-GENERATED from src/payment/risk/card-block/route.ts. Add "use custom" to this file to preserve customizations.
import { createFileRoute } from "@tanstack/react-router";

import { wrapNextApiRoute } from "../nextjs-compat-wrapper";

export const Route = createFileRoute("/api/$locale/payment/risk/card-block")({
  server: {
    handlers: wrapNextApiRoute(
      () => import("@/payment/risk/card-block/route"),
    ),
  },
});
