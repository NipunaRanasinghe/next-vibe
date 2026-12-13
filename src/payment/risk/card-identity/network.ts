import "server-only";

import {
  and,
  between,
  eq,
  inArray,
  isNotNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { isPrivateAddress } from "next-vibe/core/utils/ssrf-guard";
import { db } from "next-vibe/database";
import { leads, userLeadLinks } from "next-vibe/identity/lead/db";
import {
  IP_LINK_EXEMPT_METADATA_KEY,
  ipSubnetKey,
} from "next-vibe/identity/lead/ip-key";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { uaFingerprintSql } from "@/leads/analytics/bot-sql";
import { hostingIdentityLookup } from "@/leads/geo/asn/lookup";

const HOUR_MS = 60 * 60_000;

/**
 * Conservative bounded windows for card-checkout network and device anchors:
 * - Shared exact signup lead (same browser cookie) matches within 24 hours.
 * - IPv4 signup /24 matches within 24 hours (covers rotating IPs on one /24
 *   without letting mobile-carrier / CGNAT reuse accumulate over days).
 * - Shared hosting/VPN ASN matches require an exact browser/device fingerprint
 *   within a tighter 4-hour window so a VPN ASN or common UA alone never grows
 *   the block.
 */
export const SHARED_SIGNUP_LEAD_WINDOW_MS = 24 * HOUR_MS;
export const IPV4_SUBNET_LINK_WINDOW_MS = 24 * HOUR_MS;
export const HOSTING_DEVICE_LINK_WINDOW_MS = 4 * HOUR_MS;

const uuid = z.uuid();

const signupIp = sql<
  string | null
>`coalesce(nullif(btrim(${leads.metadata}->>'signupIp'), ''), nullif(btrim(${leads.ipAddress}), ''), nullif(btrim(${leads.metadata}->>'ipAddress'), ''))`;

const fingerprint = uaFingerprintSql(
  sql`coalesce(nullif(btrim(${leads.userAgent}), ''), nullif(btrim(${leads.metadata}->>'userAgent'), ''))`,
);

const notIpLinkExempt = sql`${leads.metadata}->>${IP_LINK_EXEMPT_METADATA_KEY} is distinct from 'true'`;

export interface PaymentNetworkIdentity {
  id: string;
  createdAt: Date;
  ip: string | null;
  fingerprint: string | null;
}

export type HostingAsnLookup = (ip: string | null | undefined) => number | null;
export type PaymentNetworkLinkKind = "ipv4_subnet" | "hosting_device";

function publicIp(ip: string | null): ip is string {
  return Boolean(ip && ipSubnetKey(ip) && !isPrivateAddress(ip));
}

function ipv4SubnetKey(ip: string | null): string | null {
  if (!publicIp(ip)) {
    return null;
  }
  const subnet = ipSubnetKey(ip);
  return subnet?.endsWith("/24") ? subnet : null;
}

/** Direct one-hop match between two accounts' signup network/device identities. */
export function classifyPaymentNetworkLink(
  subject: PaymentNetworkIdentity,
  peer: PaymentNetworkIdentity,
  hostingLookup: HostingAsnLookup | null,
): PaymentNetworkLinkKind | null {
  if (subject.id === peer.id || !publicIp(subject.ip) || !publicIp(peer.ip)) {
    return null;
  }
  const gapMs = Math.abs(
    subject.createdAt.getTime() - peer.createdAt.getTime(),
  );
  const subjectSubnet = ipv4SubnetKey(subject.ip);
  if (
    subjectSubnet !== null &&
    gapMs <= IPV4_SUBNET_LINK_WINDOW_MS &&
    ipv4SubnetKey(peer.ip) === subjectSubnet
  ) {
    return "ipv4_subnet";
  }
  if (
    hostingLookup !== null &&
    gapMs <= HOSTING_DEVICE_LINK_WINDOW_MS &&
    subject.fingerprint !== null &&
    subject.fingerprint === peer.fingerprint
  ) {
    const subjectAsn = hostingLookup(subject.ip);
    if (subjectAsn !== null && hostingLookup(peer.ip) === subjectAsn) {
      return "hosting_device";
    }
  }
  return null;
}

/**
 * Load other owned app account IDs linked to `userId` by a shared exact signup
 * lead, bounded signup IPv4 /24, or short-window hosting ASN + exact
 * browser/device evidence. Includes banned accounts as anchor evidence and
 * requires both the subject and matched peers to exist by `observedAt` so
 * historical backtests avoid future data.
 */
export async function loadPaymentNetworkAnchors(
  userId: string,
  logger: EndpointLogger,
  observedAt: Date = new Date(),
): Promise<string[]> {
  if (!uuid.safeParse(userId).success) {
    return [];
  }
  const [subjectUser] = await db
    .select({ id: users.id, createdAt: users.createdAt })
    .from(users)
    .where(and(eq(users.id, userId), lte(users.createdAt, observedAt)))
    .limit(1);
  if (!subjectUser) {
    return [];
  }
  const linkVisibleAtObservation = or(
    eq(userLeadLinks.linkReason, "signup"),
    lte(userLeadLinks.linkedAt, observedAt),
  );
  const subjectLinks = await db
    .select({
      leadId: userLeadLinks.leadId,
      linkReason: userLeadLinks.linkReason,
      ip: signupIp,
      fingerprint,
    })
    .from(userLeadLinks)
    .innerJoin(leads, eq(leads.id, userLeadLinks.leadId))
    .where(
      and(
        eq(userLeadLinks.userId, userId),
        notIpLinkExempt,
        linkVisibleAtObservation,
      ),
    )
    .orderBy(
      sql`CASE WHEN ${userLeadLinks.linkReason} = 'signup' THEN 0 ELSE 1 END`,
      userLeadLinks.createdAt,
      userLeadLinks.leadId,
    );
  if (subjectLinks.length === 0) {
    return [];
  }
  const signupLeadIds = [
    ...new Set(
      subjectLinks
        .filter((link) => link.linkReason === "signup")
        .map((link) => link.leadId),
    ),
  ];
  const primaryLead = subjectLinks.find((link) => link.ip !== null);
  const subject: PaymentNetworkIdentity | null =
    primaryLead && publicIp(primaryLead.ip)
      ? {
          id: subjectUser.id,
          createdAt: subjectUser.createdAt,
          ip: primaryLead.ip,
          fingerprint: primaryLead.fingerprint,
        }
      : null;
  const subjectSubnet = subject ? ipv4SubnetKey(subject.ip) : null;
  const hostingLookup = subject?.fingerprint
    ? await hostingIdentityLookup(logger, false)
    : null;
  const subjectHostingAsn =
    subject && hostingLookup ? hostingLookup(subject.ip) : null;
  const hasNetworkKey = subjectSubnet !== null || subjectHostingAsn !== null;
  if (signupLeadIds.length === 0 && !hasNetworkKey) {
    return [];
  }

  const sharedLeadStart = new Date(
    subjectUser.createdAt.getTime() - SHARED_SIGNUP_LEAD_WINDOW_MS,
  );
  const sharedLeadEnd = new Date(
    Math.min(
      subjectUser.createdAt.getTime() + SHARED_SIGNUP_LEAD_WINDOW_MS,
      observedAt.getTime(),
    ),
  );
  const maxNetworkWindowMs =
    subjectSubnet !== null
      ? IPV4_SUBNET_LINK_WINDOW_MS
      : HOSTING_DEVICE_LINK_WINDOW_MS;
  const networkStart = new Date(
    subjectUser.createdAt.getTime() - maxNetworkWindowMs,
  );
  const networkEnd = new Date(
    Math.min(
      subjectUser.createdAt.getTime() + maxNetworkWindowMs,
      observedAt.getTime(),
    ),
  );

  const [sharedLeadPeers, networkCandidates] = await Promise.all([
    signupLeadIds.length > 0 && sharedLeadEnd >= sharedLeadStart
      ? db
          .selectDistinct({ id: users.id })
          .from(userLeadLinks)
          .innerJoin(users, eq(users.id, userLeadLinks.userId))
          .where(
            and(
              inArray(userLeadLinks.leadId, signupLeadIds),
              eq(userLeadLinks.linkReason, "signup"),
              ne(userLeadLinks.userId, userId),
              between(users.createdAt, sharedLeadStart, sharedLeadEnd),
            ),
          )
      : Promise.resolve([]),
    hasNetworkKey && networkEnd >= networkStart
      ? db
          .selectDistinctOn([users.id], {
            id: users.id,
            createdAt: users.createdAt,
            ip: signupIp,
            fingerprint,
          })
          .from(users)
          .innerJoin(userLeadLinks, eq(userLeadLinks.userId, users.id))
          .innerJoin(leads, eq(leads.id, userLeadLinks.leadId))
          .where(
            and(
              ne(users.id, userId),
              between(users.createdAt, networkStart, networkEnd),
              isNotNull(signupIp),
              notIpLinkExempt,
              linkVisibleAtObservation,
            ),
          )
          .orderBy(
            users.id,
            sql`CASE WHEN ${userLeadLinks.linkReason} = 'signup' THEN 0 ELSE 1 END`,
            userLeadLinks.createdAt,
            userLeadLinks.leadId,
          )
      : Promise.resolve([]),
  ]);

  const matched = new Set<string>();
  let sharedSignupLeadMatches = 0;
  let subnetMatches = 0;
  let hostingDeviceMatches = 0;
  for (const peer of sharedLeadPeers) {
    if (!matched.has(peer.id)) {
      matched.add(peer.id);
      sharedSignupLeadMatches += 1;
    }
  }
  if (subject && hasNetworkKey) {
    const activeHostingLookup =
      subjectHostingAsn !== null ? hostingLookup : null;
    for (const peer of networkCandidates) {
      const kind = classifyPaymentNetworkLink(
        subject,
        peer,
        activeHostingLookup,
      );
      if (kind !== null && !matched.has(peer.id)) {
        matched.add(peer.id);
        if (kind === "ipv4_subnet") {
          subnetMatches += 1;
        } else {
          hostingDeviceMatches += 1;
        }
      }
    }
  }
  if (matched.size > 0) {
    logger.debug("Payment network anchors matched related accounts", {
      matchedAccounts: matched.size,
      sharedSignupLeadMatches,
      subnetMatches,
      hostingDeviceMatches,
    });
  }
  return [...matched];
}
