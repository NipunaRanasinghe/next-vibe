import "server-only";

import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";
import { coreEnv } from "next-vibe/core/env";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { isDevCommand } from "next-vibe/env/detect";
import type { JwtPayloadType } from "next-vibe/identity/auth/types";
import { isErrorLogAlertEnabled } from "next-vibe/logger/error-monitor/alert/task-runner";
import { operationalOutcomeHourly } from "next-vibe/logger/error-monitor/db";
import { OUTCOME_HOUR_MS } from "next-vibe/logger/error-monitor/operational-outcome-counter";
import type { EndpointLogger } from "next-vibe/logger/types";
import { getDomain } from "tldts";

const BURST_THRESHOLD = 20;

const SENSITIVE_HOST =
  /(?:^|[.-])(?:auth|admin|api|internal|staging|stage|k8s|kube|kubernetes)(?:[.-]|$)/i;
const SENSITIVE_PATH =
  /(?:^|\/)(?:auth|oauth2?|login|admin|api|internal|staging|cron|rest\/v\d+)(?:\/|$)/i;

export function sensitiveWebToolDomain(target: URL): string | null {
  if (
    !SENSITIVE_HOST.test(target.hostname) &&
    !SENSITIVE_PATH.test(target.pathname)
  ) {
    return null;
  }
  const domain = getDomain(target.hostname, { allowPrivateDomains: true });
  const ownHost = URL.parse(coreEnv.NEXT_PUBLIC_APP_URL)?.hostname;
  const ownDomain =
    ownHost && getDomain(ownHost, { allowPrivateDomains: true });
  return domain && domain !== ownDomain ? domain : null;
}

/**
 * Count a tool invocation once per registrable domain across application
 * processes. Only a fixed prefix and hash enter the hourly counter.
 */
export function createWebToolObserver(
  user: JwtPayloadType,
  tool: "fetch" | "browser",
  logger: EndpointLogger,
): (target: URL) => Promise<void> {
  const seen = new Set<string>();
  const accountId = user.isPublic ? null : user.id;
  const leadId = user.isPublic ? user.leadId : null;
  const actorId = accountId ?? leadId;
  return async (target) => {
    if (
      !actorId ||
      (target.protocol !== "http:" && target.protocol !== "https:")
    ) {
      return;
    }
    const domain = sensitiveWebToolDomain(target);
    if (domain && !seen.has(domain)) {
      seen.add(domain);
      await recordBurst(domain, tool, actorId, accountId, leadId, logger);
    }
  };
}

async function recordBurst(
  domain: string,
  tool: "fetch" | "browser",
  actorId: string,
  accountId: string | null,
  leadId: string | null,
  logger: EndpointLogger,
): Promise<void> {
  try {
    const now = new Date();
    const hour = new Date(
      Math.floor(now.getTime() / OUTCOME_HOUR_MS) * OUTCOME_HOUR_MS,
    );
    const digest = createHash("sha256")
      .update(actorId)
      .update("\0")
      .update(domain)
      .digest("hex");
    const outcome = `web-tool-security:${digest}`;
    const [row] = await db
      .insert(operationalOutcomeHourly)
      .values({ hour, outcome, occurrences: 1 })
      .onConflictDoUpdate({
        target: [
          operationalOutcomeHourly.hour,
          operationalOutcomeHourly.outcome,
        ],
        set: { occurrences: sql`${operationalOutcomeHourly.occurrences} + 1` },
      })
      .returning({ occurrences: operationalOutcomeHourly.occurrences });
    if (row?.occurrences !== BURST_THRESHOLD) {
      return;
    }
    logger.error(
      "[Security] Web tool request burst against a sensitive surface",
      {
        accountId,
        leadId,
        domain,
        tool,
        occurrences: row.occurrences,
      },
    );
    if (
      isErrorLogAlertEnabled(
        coreEnv.NODE_ENV,
        coreEnv.IS_PREVIEW_MODE,
        isDevCommand,
        coreEnv.NEXT_PUBLIC_APP_URL,
      )
    ) {
      const { sendOperationalAlert } =
        await import("next-vibe/logger/error-monitor/alert/repository");
      void sendOperationalAlert(
        outcome,
        now,
        "Security alert: web tool request burst",
        [
          `${row.occurrences} tool calls targeted a sensitive web surface in the current UTC hour.`,
          `Account ID: ${accountId ?? "guest"}`,
          ...(leadId ? [`Lead ID: ${leadId}`] : []),
          `Target domain: ${domain}`,
        ].join("\n"),
        logger,
      ).catch((error: Error) => {
        logger.error("Web tool security alert mail failed", parseError(error));
      });
    }
  } catch (error) {
    logger.error("Web tool security telemetry failed", parseError(error));
  }
}
