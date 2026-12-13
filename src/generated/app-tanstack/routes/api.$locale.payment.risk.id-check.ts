// AUTO-GENERATED from src/payment/risk/id-check/route.ts. Add "use custom" to this file to preserve customizations.
import { createFileRoute } from "@tanstack/react-router";

import { wrapNextApiRoute } from "../nextjs-compat-wrapper";

export const Route = createFileRoute("/api/$locale/payment/risk/id-check")({
  server: {
    handlers: wrapNextApiRoute(
      () => import("@/payment/risk/id-check/route"),
    ),
  },
});
