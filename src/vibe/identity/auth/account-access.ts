import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { uaFingerprintSql } from "@/leads/analytics/bot-sql";

import { isPrivateAddress } from "../../core/utils/ssrf-guard";
import { db } from "../../database";
import type { EndpointLogger } from "../../logger/types";
import { leads, userLeadLinks } from "../lead/db";
import { ipPoolKey } from "../lead/ip-key";
import { users } from "../user/db";
import type { JwtPayloadType } from "./types";

const uuid = z.uuid();

export async function isAccountSuspended(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ isBanned: users.isBanned, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return !row || row.isBanned || !row.isActive;
}

/**
 * Directly linked guest identities stay blocked while an account is banned.
 * A fresh guest identity needs both the same IP pool and browser fingerprint
 * as a recently observed lead of a banned account. Shared IPs alone are weak.
 */
export async function isBannedGuestLead(leadId: string): Promise<boolean> {
  if (!uuid.safeParse(leadId).success) {
    return false;
  }
  const guestIp = sql<
    string | null
  >`coalesce(${leads.ipAddress}, ${leads.metadata}->>'ipAddress', ${leads.metadata}->>'signupIp')`;
  const guestFingerprint = uaFingerprintSql(
    sql`coalesce(${leads.userAgent}, ${leads.metadata}->>'userAgent')`,
  );
  const [guest] = await db
    .select({ ip: guestIp, fingerprint: guestFingerprint })
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);
  const guestPool = ipPoolKey(guest?.ip);
  const recent = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const linkedLead = alias(leads, "banned_lead");
  const peerIps = sql<
    string | null
  >`coalesce(${linkedLead.ipAddress}, ${linkedLead.metadata}->>'ipAddress', ${linkedLead.metadata}->>'signupIp')`;
  const linkedFingerprint = uaFingerprintSql(
    sql`coalesce(${linkedLead.userAgent}, ${linkedLead.metadata}->>'userAgent')`,
  );
  const mayMatchDevice = Boolean(
    guestPool && guest?.ip && !isPrivateAddress(guest.ip) && guest.fingerprint,
  );
  const linked = await db
    .select({ id: linkedLead.id, ip: peerIps })
    .from(users)
    .innerJoin(userLeadLinks, eq(userLeadLinks.userId, users.id))
    .innerJoin(linkedLead, eq(linkedLead.id, userLeadLinks.leadId))
    .where(
      and(
        eq(users.isBanned, true),
        sql`(${linkedLead.id} = ${leadId} OR (
        ${mayMatchDevice} AND ${linkedFingerprint} = ${guest?.fingerprint ?? null}
        AND greatest(${linkedLead.updatedAt}, ${userLeadLinks.linkedAt}, ${users.updatedAt}) >= ${recent}
      ))`,
      ),
    );
  return linked.some(
    (peer) => peer.id === leadId || ipPoolKey(peer.ip) === guestPool,
  );
}

export function isAgentAccessSuspended(user: JwtPayloadType): Promise<boolean> {
  return user.isPublic
    ? isBannedGuestLead(user.leadId)
    : isAccountSuspended(user.id);
}

function unrefTimer(handle: number | { unref?: () => void }): void {
  if (typeof handle !== "number") {
    handle.unref?.();
  }
}

/** Recheck access while work is in flight, including runs on other nodes. */
export function watchForAccessRevocation(
  check: () => Promise<boolean>,
  cancel: () => void,
  logger: EndpointLogger,
): () => void {
  let stopped = false;
  let checking = false;
  const timer = setInterval(() => {
    if (checking) {
      return;
    }
    checking = true;
    void (async (): Promise<void> => {
      try {
        if ((await check()) && !stopped) {
          stop();
          cancel();
        }
      } catch (error) {
        logger.error("Account access recheck failed", {
          code: error instanceof Error ? error.name : typeof error,
        });
      } finally {
        checking = false;
      }
    })();
  }, 5_000);
  unrefTimer(timer);
  function stop(): void {
    stopped = true;
    clearInterval(timer);
  }
  return stop;
}
