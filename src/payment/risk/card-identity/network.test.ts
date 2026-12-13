import { gzipSync } from "node:zlib";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { leads, userLeadLinks } from "next-vibe/identity/lead/db";
import { LeadSource, LeadStatus } from "next-vibe/identity/lead/enum";
import { IP_LINK_EXEMPT_METADATA_KEY } from "next-vibe/identity/lead/ip-key";
import { users } from "next-vibe/identity/user/db";
import { createEndpointLogger } from "next-vibe/logger/server";

import { buildAsnTable, encodeAsnTable } from "@/leads/geo/asn/compact";
import type * as AsnLookup from "@/leads/geo/asn/lookup";
import { geoIpDatabases } from "@/leads/geo/db";

import type * as NetworkModule from "./network";

const pg = new PGlite();
const testDb = drizzle(pg);
void mock.module("next-vibe/database", () => ({ db: testDb }));

const logger = createEndpointLogger(false, defaultLocale);

const HOSTING_ASN_A = 64512;
const HOSTING_ASN_B = 64513;
const CARRIER_ASN = 64514;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const ASN_FIXTURE_CSV = [
  `192.0.2.0,192.0.2.255,${String(HOSTING_ASN_A)},"Fixture Cloud Hosting LLC"`,
  `198.51.100.0,198.51.100.255,${String(HOSTING_ASN_A)},"Fixture Cloud Hosting LLC"`,
  `203.0.113.0,203.0.113.255,${String(HOSTING_ASN_B)},"Fixture Datacenter VPS Ltd"`,
  `100.200.0.0,100.201.255.255,${String(CARRIER_ASN)},"Fixture Mobile Carrier Telecom"`,
].join("\n");

let network: typeof NetworkModule;
let asnLookup: typeof AsnLookup | undefined;

function atOffset(base: Date, offsetMs: number): Date {
  return new Date(base.getTime() + offsetMs);
}

async function seedAccount(params: {
  createdAt: Date;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
  isBanned?: boolean;
  isActive?: boolean;
  emailVerified?: boolean;
  linkReason?: "signup" | "login" | "merge" | "manual";
  linkedAt?: Date;
  extraLeads?: ReadonlyArray<{
    ipAddress?: string | null;
    userAgent?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
    linkReason: "signup" | "login" | "merge" | "manual";
    linkedAt?: Date;
    createdAt?: Date;
  }>;
}): Promise<string> {
  const userId = crypto.randomUUID();
  await testDb.insert(users).values({
    id: userId,
    email: `synthetic-${userId}@example.invalid`,
    password: "fixture-password",
    privateName: "Synthetic",
    publicName: "Synthetic",
    locale: defaultLocale,
    emailVerified: params.emailVerified ?? true,
    isActive: params.isActive ?? true,
    isBanned: params.isBanned ?? false,
    createdAt: params.createdAt,
    updatedAt: params.createdAt,
  });

  const attachLead = async (leadParams: {
    ipAddress?: string | null;
    userAgent?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
    linkReason: "signup" | "login" | "merge" | "manual";
    linkedAt?: Date;
    createdAt?: Date;
  }): Promise<void> => {
    const leadId = crypto.randomUUID();
    const ts = leadParams.createdAt ?? params.createdAt;
    await testDb.insert(leads).values({
      id: leadId,
      businessName: "",
      country: "GLOBAL",
      language: "en",
      status: LeadStatus.SIGNED_UP,
      source: LeadSource.WEBSITE,
      ipAddress: leadParams.ipAddress ?? null,
      userAgent: leadParams.userAgent ?? null,
      metadata: leadParams.metadata ?? {},
      createdAt: ts,
      updatedAt: ts,
    });
    await testDb.insert(userLeadLinks).values({
      userId,
      leadId,
      linkReason: leadParams.linkReason,
      linkedAt: leadParams.linkedAt ?? ts,
      createdAt: ts,
    });
  };

  await attachLead({
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: params.metadata,
    linkReason: params.linkReason ?? "signup",
    linkedAt: params.linkedAt,
    createdAt: params.createdAt,
  });
  for (const extra of params.extraLeads ?? []) {
    await attachLead(extra);
  }
  return userId;
}

beforeAll(async () => {
  // Intentionally omit lead_lead_links and free_pool_claims so every test
  // proves anchors resolve solely from users, user_lead_links, leads, and the
  // offline ASN table.
  await pg.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY,
      email text NOT NULL UNIQUE,
      password text NOT NULL,
      private_name text NOT NULL,
      public_name text NOT NULL,
      locale text NOT NULL,
      email_verified boolean NOT NULL DEFAULT false,
      email_verification_deferred_for text,
      pending_email text,
      is_active boolean NOT NULL DEFAULT true,
      marketing_consent boolean NOT NULL DEFAULT false,
      is_banned boolean NOT NULL DEFAULT false,
      banned_reason text,
      stripe_customer_id text,
      avatar_url text,
      creator_slug text,
      bio text,
      website_url text,
      twitter_url text,
      youtube_url text,
      instagram_url text,
      tiktok_url text,
      github_url text,
      discord_url text,
      facebook_url text,
      rumble_url text,
      odysee_url text,
      nostr_url text,
      gab_url text,
      tribe_url text,
      creator_accent_color text,
      creator_header_image_url text,
      uncensored_consent_at timestamp,
      uncensored_consent_version integer,
      uncensored_underage_at timestamp,
      two_factor_enabled boolean NOT NULL DEFAULT false,
      two_factor_secret text,
      two_factor_recovery_codes text,
      created_by uuid,
      updated_by uuid,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
    CREATE TABLE leads (
      id uuid PRIMARY KEY,
      email text UNIQUE,
      business_name text NOT NULL,
      contact_name text,
      phone text,
      website text,
      country text NOT NULL,
      language text NOT NULL,
      ip_address text,
      geo_country text,
      accept_language text,
      accept_languages text,
      user_agent text,
      device_type text,
      browser text,
      os text,
      is_bot boolean NOT NULL DEFAULT false,
      referral_code text,
      skill_id text,
      status text NOT NULL,
      source text NOT NULL,
      notes text,
      uncensored_consent_at timestamp,
      uncensored_consent_version integer,
      uncensored_underage_at timestamp,
      converted_user_id uuid REFERENCES users(id),
      converted_at timestamp,
      signed_up_at timestamp,
      subscription_confirmed_at timestamp,
      bounced_at timestamp,
      invalid_at timestamp,
      current_campaign_stage text,
      email_journey_variant text,
      campaign_started_at timestamp,
      emails_sent integer NOT NULL DEFAULT 0,
      last_email_sent_at timestamp,
      unsubscribed_at timestamp,
      emails_opened integer NOT NULL DEFAULT 0,
      emails_clicked integer NOT NULL DEFAULT 0,
      last_engagement_at timestamp,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
    CREATE TABLE user_lead_links (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lead_id uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      link_reason text NOT NULL,
      linked_at timestamp NOT NULL DEFAULT now(),
      created_at timestamp NOT NULL DEFAULT now(),
      UNIQUE (user_id, lead_id)
    );
    CREATE TABLE geo_ip_databases (
      id text PRIMARY KEY,
      version text NOT NULL,
      data text NOT NULL,
      v4_ranges integer NOT NULL,
      v6_ranges integer NOT NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  network = await import("./network");
  const loadedAsnLookup = await import("@/leads/geo/asn/lookup");
  asnLookup = loadedAsnLookup;

  const table = await buildAsnTable(ASN_FIXTURE_CSV);
  const encoded = gzipSync(Buffer.from(encodeAsnTable(table))).toString(
    "base64",
  );
  await testDb.insert(geoIpDatabases).values({
    id: loadedAsnLookup.ASN_SOURCE_ID,
    version: "synthetic-test-1",
    data: encoded,
    v4Ranges: table.v4Starts.length,
    v6Ranges: table.v6Hi.length,
  });
  loadedAsnLookup.invalidateAsnCache();
});

afterAll(async () => {
  asnLookup?.invalidateAsnCache();
  await pg.close();
});

describe("loadPaymentNetworkAnchors", () => {
  it("links distinct IPs on the same IPv4 /24 within 24h without lead_lead_links, includes banned peers, and respects observedAt", async () => {
    const base = new Date("2026-03-01T00:00:00Z");
    const bannedFirst = await seedAccount({
      createdAt: base,
      ipAddress: "100.200.10.12",
      userAgent: "FixtureBrowser/1.0",
      isBanned: true,
      isActive: false,
      emailVerified: false,
    });
    const secondAfter10h = await seedAccount({
      createdAt: atOffset(base, 10 * HOUR_MS + 12 * MINUTE_MS),
      ipAddress: "100.200.10.88",
      userAgent: "FixtureBrowser/2.0",
    });
    const mappedAt24h = await seedAccount({
      createdAt: atOffset(base, network.IPV4_SUBNET_LINK_WINDOW_MS),
      ipAddress: "::ffff:100.200.10.201",
      userAgent: "FixtureBrowser/3.0",
    });
    const expiredAfter24h = await seedAccount({
      createdAt: atOffset(base, network.IPV4_SUBNET_LINK_WINDOW_MS + MINUTE_MS),
      ipAddress: "100.200.10.240",
      userAgent: "FixtureBrowser/1.0",
    });

    // At 11h, the second account sees the earlier banned peer, not future signups.
    expect(
      await network.loadPaymentNetworkAnchors(
        secondAfter10h,
        logger,
        atOffset(base, 11 * HOUR_MS),
      ),
    ).toEqual([bannedFirst]);

    // At 30h, the first account sees peers up to 24h inclusive, not the 24h+1m peer.
    expect(
      (
        await network.loadPaymentNetworkAnchors(
          bannedFirst,
          logger,
          atOffset(base, 30 * HOUR_MS),
        )
      ).toSorted(),
    ).toEqual([secondAfter10h, mappedAt24h].toSorted());

    // At 1h, no future peer existed yet.
    expect(
      await network.loadPaymentNetworkAnchors(
        bannedFirst,
        logger,
        atOffset(base, HOUR_MS),
      ),
    ).toEqual([]);

    // The 24h+1m peer does not link back to the first account.
    const latePeers = await network.loadPaymentNetworkAnchors(
      expiredAfter24h,
      logger,
      atOffset(base, 30 * HOUR_MS),
    );
    expect(latePeers).not.toContain(bannedFirst);
    expect(latePeers).toContain(secondAfter10h);

    // Subject created after observedAt returns no anchors.
    expect(
      await network.loadPaymentNetworkAnchors(
        secondAfter10h,
        logger,
        atOffset(base, 5 * HOUR_MS),
      ),
    ).toEqual([]);
  });

  it("links two accounts sharing the exact same signup lead within 24h, even without an IP, and respects observedAt and window bounds", async () => {
    const base = new Date("2026-03-03T00:00:00Z");
    const sharedLeadId = crypto.randomUUID();
    await testDb.insert(leads).values({
      id: sharedLeadId,
      businessName: "",
      country: "GLOBAL",
      language: "en",
      status: LeadStatus.SIGNED_UP,
      source: LeadSource.WEBSITE,
      ipAddress: null,
      userAgent: null,
      metadata: {},
      createdAt: base,
      updatedAt: base,
    });

    const attachSharedLead = async (params: {
      createdAt: Date;
      linkReason: "signup" | "login";
      isBanned?: boolean;
    }): Promise<string> => {
      const userId = crypto.randomUUID();
      await testDb.insert(users).values({
        id: userId,
        email: `shared-cookie-${userId}@example.invalid`,
        password: "fixture-password",
        privateName: "Shared",
        publicName: "Shared",
        locale: defaultLocale,
        emailVerified: true,
        isActive: !params.isBanned,
        isBanned: params.isBanned ?? false,
        createdAt: params.createdAt,
        updatedAt: params.createdAt,
      });
      await testDb.insert(userLeadLinks).values({
        userId,
        leadId: sharedLeadId,
        linkReason: params.linkReason,
        linkedAt: params.createdAt,
        createdAt: params.createdAt,
      });
      return userId;
    };

    const firstBanned = await attachSharedLead({
      createdAt: base,
      linkReason: "signup",
      isBanned: true,
    });
    const secondSameCookie = await attachSharedLead({
      createdAt: atOffset(base, 6 * HOUR_MS),
      linkReason: "signup",
    });
    const loginOnlySameCookie = await attachSharedLead({
      createdAt: atOffset(base, 2 * HOUR_MS),
      linkReason: "login",
    });
    const lateSameCookie = await attachSharedLead({
      createdAt: atOffset(
        base,
        network.SHARED_SIGNUP_LEAD_WINDOW_MS + MINUTE_MS,
      ),
      linkReason: "signup",
    });

    // Within 24h, both signup accounts on the shared cookie link directly.
    expect(
      await network.loadPaymentNetworkAnchors(
        secondSameCookie,
        logger,
        atOffset(base, 12 * HOUR_MS),
      ),
    ).toEqual([firstBanned]);
    expect(
      await network.loadPaymentNetworkAnchors(
        firstBanned,
        logger,
        atOffset(base, 30 * HOUR_MS),
      ),
    ).toEqual([secondSameCookie]);

    // Non-signup link and signup past 24h do not match the first account.
    expect(
      await network.loadPaymentNetworkAnchors(
        loginOnlySameCookie,
        logger,
        atOffset(base, 12 * HOUR_MS),
      ),
    ).toEqual([]);
    expect(
      await network.loadPaymentNetworkAnchors(
        lateSameCookie,
        logger,
        atOffset(base, 30 * HOUR_MS),
      ),
    ).toEqual([secondSameCookie]);

    // Subject guard: second account did not exist at base + 1h.
    expect(
      await network.loadPaymentNetworkAnchors(
        secondSameCookie,
        logger,
        atOffset(base, HOUR_MS),
      ),
    ).toEqual([]);
  });

  it("applies signupIp metadata precedence, signup link precedence, null-IP fallback, and ipLinkExempt", async () => {
    const base = new Date("2026-03-05T00:00:00Z");
    const targetSubnetPeer = await seedAccount({
      createdAt: base,
      ipAddress: "100.200.20.40",
    });
    const staleIpPeer = await seedAccount({
      createdAt: base,
      ipAddress: "100.200.21.40",
    });

    // metadata.signupIp wins over leads.ipAddress and metadata.ipAddress, and
    // signup link beats an earlier login link.
    const subject = await seedAccount({
      createdAt: atOffset(base, 2 * HOUR_MS),
      ipAddress: "100.200.21.55",
      linkReason: "login",
      linkedAt: base,
      extraLeads: [
        {
          ipAddress: "100.200.21.99",
          metadata: {
            signupIp: "100.200.20.91",
            ipAddress: "100.200.21.88",
          },
          linkReason: "signup",
          createdAt: atOffset(base, 2 * HOUR_MS),
          linkedAt: atOffset(base, 2 * HOUR_MS),
        },
      ],
    });

    // First signup lead has empty IP; falls back to the second signup lead with IP.
    const fallbackSubject = await seedAccount({
      createdAt: atOffset(base, 3 * HOUR_MS),
      ipAddress: "   ",
      metadata: { signupIp: "" },
      linkReason: "signup",
      extraLeads: [
        {
          ipAddress: null,
          metadata: { ipAddress: "100.200.20.120" },
          linkReason: "signup",
          createdAt: atOffset(base, 3 * HOUR_MS + MINUTE_MS),
        },
      ],
    });

    // Exempt lead is never IP-linked.
    const exemptAccount = await seedAccount({
      createdAt: atOffset(base, 30 * MINUTE_MS),
      ipAddress: "100.200.20.150",
      metadata: { [IP_LINK_EXEMPT_METADATA_KEY]: true },
    });

    const subjectMatches = await network.loadPaymentNetworkAnchors(
      subject,
      logger,
      atOffset(base, 6 * HOUR_MS),
    );
    expect(subjectMatches).toContain(targetSubnetPeer);
    expect(subjectMatches).toContain(fallbackSubject);
    expect(subjectMatches).not.toContain(staleIpPeer);
    expect(subjectMatches).not.toContain(exemptAccount);

    expect(
      await network.loadPaymentNetworkAnchors(
        exemptAccount,
        logger,
        atOffset(base, 6 * HOUR_MS),
      ),
    ).toEqual([]);
  });

  it("links shared hosting ASN + exact browser fingerprint across distinct /24s only inside the shorter hosting window", async () => {
    const base = new Date("2026-03-10T10:00:00Z");
    const exactUa =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Fixture/131.0";

    const bannedHostingAnchor = await seedAccount({
      createdAt: base,
      ipAddress: "192.0.2.15",
      userAgent: exactUa,
      isBanned: true,
    });
    const sameAsnSameUaInWindow = await seedAccount({
      createdAt: atOffset(base, 2 * HOUR_MS),
      ipAddress: "198.51.100.44",
      userAgent: null,
      metadata: { userAgent: `  ${exactUa.toLowerCase()}  ` },
    });
    const sameAsnDifferentUa = await seedAccount({
      createdAt: atOffset(base, 15 * MINUTE_MS),
      ipAddress: "198.51.100.45",
      userAgent: "Mozilla/5.0 (Macintosh) FixtureOther/99.0",
    });
    const sameAsnSameUaOutsideWindow = await seedAccount({
      createdAt: atOffset(
        base,
        network.HOSTING_DEVICE_LINK_WINDOW_MS + MINUTE_MS,
      ),
      ipAddress: "198.51.100.46",
      userAgent: exactUa,
    });
    const otherHostingAsnSameUa = await seedAccount({
      createdAt: atOffset(base, 10 * MINUTE_MS),
      ipAddress: "203.0.113.25",
      userAgent: exactUa,
    });

    const observed = atOffset(base, 12 * HOUR_MS);

    expect(
      await network.loadPaymentNetworkAnchors(
        bannedHostingAnchor,
        logger,
        observed,
      ),
    ).toEqual([sameAsnSameUaInWindow]);

    expect(
      await network.loadPaymentNetworkAnchors(
        sameAsnSameUaInWindow,
        logger,
        observed,
      ),
    ).toContain(bannedHostingAnchor);
    expect(
      await network.loadPaymentNetworkAnchors(
        sameAsnSameUaOutsideWindow,
        logger,
        observed,
      ),
    ).not.toContain(bannedHostingAnchor);
    expect(
      await network.loadPaymentNetworkAnchors(
        sameAsnDifferentUa,
        logger,
        observed,
      ),
    ).not.toContain(bannedHostingAnchor);
    expect(
      await network.loadPaymentNetworkAnchors(
        otherHostingAsnSameUa,
        logger,
        observed,
      ),
    ).toEqual([]);
  });

  it("does not link unrelated carrier accounts sharing a common UA across /24s or outside the /24 window, nor private IPs", async () => {
    const base = new Date("2026-03-15T08:00:00Z");
    const commonUa =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";

    const carrierFirst = await seedAccount({
      createdAt: base,
      ipAddress: "100.200.50.11",
      userAgent: commonUa,
    });
    const carrierOtherSubnetSameUa = await seedAccount({
      createdAt: atOffset(base, 2 * MINUTE_MS),
      ipAddress: "100.201.60.22",
      userAgent: commonUa,
    });
    const carrierSameSubnetOutside24h = await seedAccount({
      createdAt: atOffset(base, network.IPV4_SUBNET_LINK_WINDOW_MS + HOUR_MS),
      ipAddress: "100.200.50.99",
      userAgent: commonUa,
    });
    const privateFirst = await seedAccount({
      createdAt: base,
      ipAddress: "10.0.0.10",
      userAgent: commonUa,
    });
    const privateSecond = await seedAccount({
      createdAt: atOffset(base, MINUTE_MS),
      ipAddress: "10.0.0.11",
      userAgent: commonUa,
    });
    const cgnatFirst = await seedAccount({
      createdAt: base,
      ipAddress: "100.64.5.10",
      userAgent: commonUa,
    });
    const cgnatSecond = await seedAccount({
      createdAt: atOffset(base, MINUTE_MS),
      ipAddress: "100.64.5.11",
      userAgent: commonUa,
    });

    const observed = atOffset(base, 48 * HOUR_MS);

    expect(
      await network.loadPaymentNetworkAnchors(carrierFirst, logger, observed),
    ).toEqual([]);
    expect(
      await network.loadPaymentNetworkAnchors(
        carrierOtherSubnetSameUa,
        logger,
        observed,
      ),
    ).toEqual([]);
    expect(
      await network.loadPaymentNetworkAnchors(
        carrierSameSubnetOutside24h,
        logger,
        observed,
      ),
    ).toEqual([]);
    expect(
      await network.loadPaymentNetworkAnchors(privateFirst, logger, observed),
    ).toEqual([]);
    expect(
      await network.loadPaymentNetworkAnchors(privateSecond, logger, observed),
    ).toEqual([]);
    expect(
      await network.loadPaymentNetworkAnchors(cgnatFirst, logger, observed),
    ).toEqual([]);
    expect(
      await network.loadPaymentNetworkAnchors(cgnatSecond, logger, observed),
    ).toEqual([]);
    expect(
      await network.loadPaymentNetworkAnchors("not-a-uuid", logger, observed),
    ).toEqual([]);
  });
});
