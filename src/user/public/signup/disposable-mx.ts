/** Cached MX lookups for disposable mail and signup deliverability.
 * Transient errors fail open. Without MX, an A or AAAA record permits mail. */

import "server-only";

import { resolve4, resolve6, resolveMx } from "node:dns/promises";

import { DISPOSABLE_MX_IPS } from "./disposable-mx-hosts";
import {
  emailDomain,
  isDisposableMxHost,
  isMajorMxHost,
} from "./email-identity";

export const MX_LOOKUP_TIMEOUT_MS = 2500;
export const MX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MX_CACHE_MAX_ENTRIES = 5000;

/** Returns the MX hosts of a domain; may reject (treated as "unknown") */
export type MxResolver = (domain: string) => Promise<string[]>;

/** Returns the IPv4 addresses of an MX host; may reject (treated as "unknown") */
export type MxAddressResolver = (host: string) => Promise<string[]>;

/** Reserved TLDs (RFC 2606/6761) never resolve: no DNS round trip for them */
const RESERVED_TLDS: ReadonlySet<string> = new Set([
  "invalid",
  "test",
  "localhost",
  "example",
  "local",
]);

/** DNS answers that definitively mean "no mail servers" (cacheable, not errors) */
const NO_MX_CODES: ReadonlySet<string> = new Set(["ENOTFOUND", "ENODATA"]);

const defaultResolver: MxResolver = async (domain) => {
  if (RESERVED_TLDS.has(domain.split(".").at(-1) ?? "")) {
    return [];
  }
  return resolveMx(domain).then(
    (records) => records.map((r) => r.exchange),
    (error: Error) =>
      "code" in error &&
      typeof error.code === "string" &&
      NO_MX_CODES.has(error.code)
        ? []
        : Promise.reject(error),
  );
};

const defaultAddressResolver: MxAddressResolver = async (host) => {
  if (RESERVED_TLDS.has(host.split(".").at(-1) ?? "")) {
    return [];
  }
  return resolve4(host).then(
    (addresses) => addresses,
    (error: Error) =>
      "code" in error &&
      typeof error.code === "string" &&
      NO_MX_CODES.has(error.code)
        ? []
        : Promise.reject(error),
  );
};

let activeResolver: MxResolver = defaultResolver;
let activeAddressResolver: MxAddressResolver = defaultAddressResolver;
const cache = new Map<string, { hosts: string[]; expiresAt: number }>();
const addressCache = new Map<string, { hosts: string[]; expiresAt: number }>();

/** Swap the MX (and MX host address) resolvers (tests). null restores real
 * DNS. Clears both caches. */
export function setMxResolverForTests(
  resolver: MxResolver | null,
  addressResolver: MxAddressResolver | null = null,
): void {
  activeResolver = resolver ?? defaultResolver;
  activeAddressResolver = addressResolver ?? defaultAddressResolver;
  cache.clear();
  addressCache.clear();
}

/** Resolver answer, or null on error/timeout */
async function lookup(
  resolver: (name: string) => Promise<string[]>,
  name: string,
): Promise<string[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), MX_LOOKUP_TIMEOUT_MS);
  });
  const answer = resolver(name).then(
    (hosts) => hosts,
    () => null,
  );
  const result = await Promise.race([answer, timeout]);
  clearTimeout(timer);
  return result;
}

async function cachedLookup(
  store: Map<string, { hosts: string[]; expiresAt: number }>,
  resolver: (name: string) => Promise<string[]>,
  name: string,
): Promise<string[] | null> {
  const key = name.toLowerCase().replace(/\.$/, "");
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.hosts;
  }
  const hosts = await lookup(resolver, key);
  if (hosts !== null) {
    if (store.size >= MX_CACHE_MAX_ENTRIES) {
      store.clear();
    }
    store.set(key, { hosts, expiresAt: now + MX_CACHE_TTL_MS });
  }
  return hosts;
}

async function cachedMx(domain: string): Promise<string[] | null> {
  return await cachedLookup(cache, activeResolver, domain);
}

/** IPv4 addresses of the MX hosts that are not run by a major provider,
 * sorted. Hosts whose lookup failed contribute nothing. */
async function independentMxAddresses(hosts: string[]): Promise<string[]> {
  const own = hosts.filter(
    (host) => host !== "." && host !== "" && !isMajorMxHost(host),
  );
  const answers = await Promise.all(
    own.map((host) => cachedLookup(addressCache, activeAddressResolver, host)),
  );
  return [...new Set(answers.flatMap((answer) => answer ?? []))].toSorted();
}

/** A temp-mail MX by host name, or by the IP behind a per-domain host name */
async function isDisposableMxSet(hosts: string[]): Promise<boolean> {
  return (
    hosts.some(isDisposableMxHost) ||
    (await independentMxAddresses(hosts)).some((ip) =>
      DISPOSABLE_MX_IPS.has(ip),
    )
  );
}

export async function hasDisposableMx(domain: string): Promise<boolean> {
  const hosts = await cachedMx(domain);
  return hosts ? await isDisposableMxSet(hosts) : false;
}

/**
 * Mail network of a domain: `mx:<ip>` for the lowest IPv4 address its MX
 * hosts resolve to, when those hosts are not run by a major provider
 * (major-mx-hosts.ts). Domains that share a self-run mail server share the
 * key, which links their accounts' free credit pools (related-pool.ts).
 * null for major providers, missing MX and DNS failures.
 */
export async function mailNetworkKey(domain: string): Promise<string | null> {
  const hosts = await cachedMx(domain);
  if (!hosts?.length || hosts.some(isMajorMxHost)) {
    return null;
  }
  const [first] = await independentMxAddresses(hosts);
  return first ? `mx:${first}` : null;
}

async function hasAddress(domain: string): Promise<boolean> {
  const answers = await Promise.allSettled([
    resolve4(domain),
    resolve6(domain),
  ]);
  return answers.some((answer) => {
    if (answer.status === "fulfilled") {
      return answer.value.length > 0;
    }
    if (!(answer.reason instanceof Error)) {
      return true;
    }
    const error = answer.reason;
    return !(
      "code" in error &&
      typeof error.code === "string" &&
      NO_MX_CODES.has(error.code)
    );
  });
}

export type UndeliverableDomainReason = "null-mx" | "no-mx-or-address";

/** Explicit null MX rejects mail. A domain without MX can receive via A/AAAA. */
export async function signupDomainStatus(
  domain: string,
  addressLookup = hasAddress,
  reportUndeliverable?: (reason: UndeliverableDomainReason) => void,
): Promise<"ok" | "disposable" | "undeliverable"> {
  const hosts = await cachedMx(domain);
  if (hosts === null) {
    return "ok";
  }
  if (await isDisposableMxSet(hosts)) {
    return "disposable";
  }
  if (hosts.length) {
    if (hosts.some((host) => host !== "." && host !== "")) {
      return "ok";
    }
    reportUndeliverable?.("null-mx");
    return "undeliverable";
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const implicitMx = await Promise.race([
      addressLookup(domain),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), MX_LOOKUP_TIMEOUT_MS);
      }),
    ]);
    if (implicitMx) {
      return "ok";
    }
    reportUndeliverable?.("no-mx-or-address");
    return "undeliverable";
  } catch {
    return "ok";
  } finally {
    clearTimeout(timer);
  }
}

/** MX check for a full email address (false when it has no domain) */
export async function isDisposableEmailByMx(email: string): Promise<boolean> {
  const domain = emailDomain(email);
  return domain ? hasDisposableMx(domain) : false;
}
