import { createHash } from "node:crypto";

import { inArray } from "drizzle-orm";
import { expect, it, spyOn } from "bun:test";

import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { db } from "next-vibe/database";
import type { JwtPrivatePayloadType } from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { operationalOutcomeHourly } from "next-vibe/logger/error-monitor/db";
import { createEndpointLogger } from "next-vibe/logger/server";

import {
  createWebToolObserver,
  sensitiveWebToolDomain,
} from "./web-tool-abuse";

it("groups sensitive surfaces across subdomains while ignoring ordinary pages", () => {
  expect(
    sensitiveWebToolDomain(new URL("https://portal.example.co.uk/catalog")),
  ).toBeNull();
  expect(
    sensitiveWebToolDomain(new URL("https://admin.portal.example.co.uk/")),
  ).toBe("example.co.uk");
  expect(
    sensitiveWebToolDomain(
      new URL("https://portal.example.co.uk/api/items?key=fixture"),
    ),
  ).toBe("example.co.uk");
});

it("alerts once for a shared account burst without logging URL paths or keys", async () => {
  const account: JwtPrivatePayloadType = {
    id: crypto.randomUUID(),
    leadId: crypto.randomUUID(),
    isPublic: false,
    roles: [UserPermissionRole.CUSTOMER],
  };
  const other = { ...account, id: crypto.randomUUID() };
  const logger = createEndpointLogger(false, defaultLocale);
  const logged = spyOn(logger, "error").mockImplementation(() => undefined);
  const domain = "example.co.uk";
  const authTarget = new URL(`https://auth.${domain}/session?key=fixture-key`);
  const scheduled = new URL(`https://api.${domain}/cron/fixture-path`);
  const outcomes = [account, other].map(
    ({ id }) =>
      `web-tool-security:${createHash("sha256").update(id).update("\0").update(domain).digest("hex")}`,
  );
  try {
    for (let count = 0; count < 19; count++) {
      const observe = createWebToolObserver(account, "fetch", logger);
      await observe(authTarget);
      await observe(scheduled);
    }
    await createWebToolObserver(other, "browser", logger)(scheduled);
    expect(logged).not.toHaveBeenCalled();
    await createWebToolObserver(account, "browser", logger)(scheduled);
    await createWebToolObserver(account, "fetch", logger)(authTarget);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(
      "[Security] Web tool request burst against a sensitive surface",
      {
        accountId: account.id,
        leadId: null,
        domain,
        tool: "browser",
        occurrences: 20,
      },
    );
  } finally {
    logged.mockRestore();
    await db
      .delete(operationalOutcomeHourly)
      .where(inArray(operationalOutcomeHourly.outcome, outcomes));
  }
});
