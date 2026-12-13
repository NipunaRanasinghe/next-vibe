import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { drizzle } from "drizzle-orm/pglite";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  success,
} from "next-vibe/core/route/response.schema";
import { UserRole } from "next-vibe/identity/roles/enum";
import type { EndpointLogger } from "next-vibe/logger/types";

import { encryptConsentValue } from "./crypto";

const pg = new PGlite();
const secret = Buffer.alloc(32, 71);
const actor = crypto.randomUUID();
const company = crypto.randomUUID();
const consent = crypto.randomUUID();
const future = new Date("2099-01-01T00:00:00.000Z");

mock.module("next-vibe/database", () => ({ db: drizzle(pg) }));
mock.module("next-vibe/env/env-crypto", () => ({
  loadOrCreateKey: () => secret,
}));
mock.module("@/companies/repository", () => ({
  CompanyAuthRepository: { requireMember: async () => success() },
}));

beforeAll(async () => {
  await pg.exec(`
    CREATE TABLE user_roles (id uuid PRIMARY KEY, user_id uuid, role text);
    CREATE TABLE companies (id uuid PRIMARY KEY, is_active boolean NOT NULL);
    CREATE TABLE finance_enable_banking_consents (
      id uuid PRIMARY KEY, actor_id uuid, company_id uuid, consent_until timestamptz,
      revoked_at timestamptz, bank_name text, bank_country text
    );
    CREATE TABLE finance_enable_banking_consent_accounts (
      id uuid PRIMARY KEY, consent_id uuid, identifiers_encrypted text NOT NULL, currency text
    );
  `);
  await pg.query("INSERT INTO user_roles VALUES ($1, $2, $3)", [
    crypto.randomUUID(),
    actor,
    UserRole.ADMIN,
  ]);
  await pg.query("INSERT INTO companies VALUES ($1, true)", [company]);
  await pg.query(
    "INSERT INTO finance_enable_banking_consents VALUES ($1, $2, $3, $4, NULL, 'Fixture Bank', 'AT')",
    [consent, actor, company, future],
  );
});

afterAll(async () => pg.close());

async function storeAccount(plaintext: string, key = secret) {
  const id = crypto.randomUUID();
  const encrypted = encryptConsentValue(
    plaintext,
    ["account", company, consent, id],
    key,
  );
  await pg.query(
    "INSERT INTO finance_enable_banking_consent_accounts VALUES ($1, $2, $3, 'EUR')",
    [id, consent, encrypted],
  );
  return id;
}

test("consent distinguishes absent or inaccessible accounts from stored data failures", async () => {
  const { resolveEnableBankingAccount } = await import("./repository");
  const error = mock<EndpointLogger["error"]>();
  const logger: EndpointLogger = {
    error,
    info: mock(),
    warn: mock(),
    debug: mock(),
    vibe: mock(),
    isDebugEnabled: false,
  };
  const resolve = (accountId: string, actorId = actor) =>
    resolveEnableBankingAccount(
      company,
      actorId,
      accountId,
      logger,
      defaultLocale,
    );
  const uid = crypto.randomUUID();
  const valid = await storeAccount(JSON.stringify({ uid }));
  const wrongKey = await storeAccount(
    JSON.stringify({ uid }),
    Buffer.alloc(32, 72),
  );
  const badJson = await storeAccount("not JSON: fixture account details");
  const badShape = await storeAccount(
    JSON.stringify({ uid: "invalid-fixture-uid" }),
  );

  const missing = await resolve(crypto.randomUUID());
  expect(missing).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.NOT_FOUND,
  });
  expect(await resolve(valid, crypto.randomUUID())).toMatchObject({
    success: false,
    errorType: ErrorResponseTypes.FORBIDDEN,
  });
  expect(await resolve(valid)).toMatchObject({
    success: true,
    data: {
      accountReference: uid,
      consentUntil: future.toISOString(),
      actorId: actor,
      institution: { name: "Fixture Bank", country: "AT" },
      currency: "EUR",
    },
  });
  expect(error).not.toHaveBeenCalled();
  for (const id of [wrongKey, badJson, badShape]) {
    expect(await resolve(id)).toEqual(missing);
  }
  expect(error.mock.calls).toEqual([
    [
      "Stored Enable Banking consent account could not be read",
      { provider: "enable-banking", stage: "decrypt" },
    ],
    [
      "Stored Enable Banking consent account could not be read",
      { provider: "enable-banking", stage: "decode" },
    ],
    [
      "Stored Enable Banking consent account could not be read",
      { provider: "enable-banking", stage: "decode" },
    ],
  ]);
});
