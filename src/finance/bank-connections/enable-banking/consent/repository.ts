import "server-only";

import { randomUUID } from "node:crypto";

import {
  and,
  asc,
  eq,
  gt,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  type ResponseType,
  success,
} from "next-vibe/core/route/response.schema";
import { db } from "next-vibe/database";
import { databaseFailureDiagnostics } from "next-vibe/database/error-diagnostics";
import { UserRole } from "next-vibe/identity/roles/enum";
import { userRoles, users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";
import { z } from "zod";

import { accountNodes } from "@/chart-of-accounts/db";
import { AccountSubtype } from "@/chart-of-accounts/enum";
import { lockLedgerCompany } from "@/chart-of-accounts/shared/ledger-write";
import { companies } from "@/companies/db";
import { CompanyMemberRole } from "@/companies/enum";
import { CompanyAuthRepository } from "@/companies/repository";
import { notifications } from "@/notifications/db";
import { NotificationType } from "@/notifications/enum";

import { bankFeedCheckpoints } from "../../db";
import { bindBankFeed, defaultFeedStartDay } from "../../feed-setup";
import {
  type AccountDescriptor,
  accountIdentifiers,
  authorizeConsent,
  type ConsentBank,
  consentLimit,
  type ConsentTransport,
  exchangeConsent,
  type ProviderFailure,
  type PsuType,
  readAccountDescriptor,
} from "./client";
import {
  createConsentState,
  decryptConsentValue,
  encryptConsentValue,
  verifyConsentState,
} from "./crypto";
import {
  enableBankingAttempts,
  enableBankingConsentAccounts,
  enableBankingConsents,
} from "./db";
import { type ConsentFailureReason, sessionFailureReason } from "./failure";
import { scopedTranslation } from "./i18n";
import { consentAccountLabels } from "./label";
import { matchReconsentedAccounts } from "./reconsent";

export const enableBankingCallbackPath =
  "/api/en-GLOBAL/finance/bank-connections/enable-banking/callback";
const secondsPerDay = 86_400;
const maxConsentDays = 180;
const attemptLifetimeMs = 20 * 60_000;

export type ConsentOrigin = "https://unbottled.ai" | "http://localhost:3000";
export function consentOrigin(input: string): ConsentOrigin | undefined {
  try {
    const url = new URL(input);
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return undefined;
    }
    const { origin } = url;
    return origin === "https://unbottled.ai" ||
      origin === "http://localhost:3000"
      ? origin
      : undefined;
  } catch {
    return undefined;
  }
}

interface StartConsent {
  actorId: string;
  companyId: string;
  ledgerAccountId: string;
  bank: ConsentBank;
  psu: PsuType;
  origin: ConsentOrigin;
}

interface ConsentDependencies {
  request: ConsentTransport;
  logger: EndpointLogger;
  locale: CountryLanguage;
  now?: () => Date;
  secret?: Buffer;
}

async function canManageConsent(
  actorId: string,
  companyId: string,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<boolean> {
  const [admin] = await db
    .select({ id: userRoles.id })
    .from(userRoles)
    .where(
      and(eq(userRoles.userId, actorId), eq(userRoles.role, UserRole.ADMIN)),
    )
    .limit(1);
  if (!admin) {
    return false;
  }
  const [company] = await db
    .select({ id: companies.id })
    .from(companies)
    .where(and(eq(companies.id, companyId), eq(companies.isActive, true)));
  if (!company) {
    return false;
  }
  const member = await CompanyAuthRepository.requireMember(
    actorId,
    companyId,
    CompanyMemberRole.ADMIN,
    logger,
    locale,
  );
  return member.success;
}

function activeBankAccount(
  companyId: string,
  accountId: string,
): SQL | undefined {
  return and(
    eq(accountNodes.companyId, companyId),
    eq(accountNodes.id, accountId),
    eq(accountNodes.subtype, AccountSubtype.BANK),
    eq(accountNodes.isActive, true),
    eq(accountNodes.isPostable, true),
  );
}

export async function startEnableBankingConsent(
  input: StartConsent,
  {
    request,
    logger,
    locale,
    now = () => new Date(),
    secret,
  }: ConsentDependencies,
): Promise<
  | { status: "started"; url: string; ledgerAccountName: string }
  | { status: "forbidden" | ProviderFailure["status"] }
> {
  const { actorId, companyId, ledgerAccountId, bank, origin, psu } = input;
  if (!(await canManageConsent(actorId, companyId, logger, locale))) {
    return { status: "forbidden" };
  }
  const [account] = await db
    .select({ name: accountNodes.name, code: accountNodes.code })
    .from(accountNodes)
    .where(activeBankAccount(companyId, ledgerAccountId));
  if (!account) {
    return { status: "forbidden" };
  }

  let stage = "lookup-consent-limit";
  try {
    const cap = await consentLimit(request, bank, psu);
    if (cap.status !== "ready") {
      logger.warn("[EnableBanking] Consent directory request failed", {
        stage,
        bankCountry: bank.country,
        accountType: psu,
        ...cap,
      });
      return { status: cap.status };
    }
    const current = now();
    const requestedUntil = new Date(
      Math.floor(current.getTime() / 1000) * 1000 +
        Math.min(maxConsentDays * secondsPerDay, cap.seconds) * 1000,
    );
    const { state, digest } = createConsentState(secret);
    const callbackUrl = origin + enableBankingCallbackPath;
    stage = "authorize-consent";
    const authorization = await authorizeConsent(request, {
      bank,
      psu,
      state,
      callbackUrl,
      requestedUntil,
    });
    if (authorization.status !== "ready") {
      logger.warn("[EnableBanking] Authorization request failed", {
        stage,
        bankName: bank.name,
        bankCountry: bank.country,
        accountType: psu,
        callbackUrl,
        requestedUntil: requestedUntil.toISOString(),
        ...authorization,
      });
      return { status: authorization.status };
    }

    stage = "store-attempt";
    await db.insert(enableBankingAttempts).values({
      id: randomUUID(),
      nonceDigest: digest,
      actorId,
      companyId,
      ledgerAccountId,
      bankName: bank.name,
      bankCountry: bank.country,
      personal: psu === "personal",
      callbackOrigin: origin,
      requestedUntil,
      expiresAt: new Date(current.getTime() + attemptLifetimeMs),
    });
    return {
      status: "started",
      url: authorization.url,
      ledgerAccountName: `${account.code} · ${account.name}`,
    };
  } catch (error) {
    logger.error("[EnableBanking] Consent start failed", {
      stage,
      bankCountry: bank.country,
      accountType: psu,
      ...(error instanceof Error ? databaseFailureDiagnostics(error) : {}),
    });
    return { status: "unavailable" };
  }
}

interface CallbackInput {
  state?: string;
  code?: string;
  denied: boolean;
  origin: ConsentOrigin;
}

const codeSchema = z.string().min(1).max(1_500);

export type ConsentCompletion =
  | { success: true; companyId: string }
  | { success: false; reason: ConsentFailureReason };

/** Bank and attempt facts that help explain a failed callback. Never codes, sessions or account ids. */
type FailureContext = Record<
  string,
  string | number | boolean | string[] | undefined
>;

/** Outcomes the account owner caused or can fix alone; everything else needs our attention. */
const ownerSideReasons = new Set<ConsentFailureReason>([
  "attemptUnavailable",
  "denied",
  "noLinkedAccounts",
  "forbidden",
  "ledgerAccountUnavailable",
]);

async function unavailableAttemptCause(
  nonceDigest: string,
  origin: ConsentOrigin,
  current: Date,
): Promise<string> {
  const [attempt] = await db
    .select({
      consumedAt: enableBankingAttempts.consumedAt,
      expiresAt: enableBankingAttempts.expiresAt,
      callbackOrigin: enableBankingAttempts.callbackOrigin,
    })
    .from(enableBankingAttempts)
    .where(eq(enableBankingAttempts.nonceDigest, nonceDigest));
  if (!attempt) {
    return "attempt-not-found";
  }
  if (attempt.consumedAt) {
    return "attempt-already-used";
  }
  if (attempt.expiresAt <= current) {
    return "attempt-expired";
  }
  return attempt.callbackOrigin === origin
    ? "attempt-unclaimed"
    : "callback-origin-mismatch";
}

export async function completeEnableBankingConsent(
  input: CallbackInput,
  {
    request,
    logger,
    locale,
    now = () => new Date(),
    secret,
  }: ConsentDependencies,
): Promise<ConsentCompletion> {
  const context: FailureContext = { stage: "verify-state" };
  const failed = (
    reason: ConsentFailureReason,
    cause: string,
    details: FailureContext = {},
  ): ConsentCompletion => {
    const entry = { reason, cause, ...context, ...details };
    if (ownerSideReasons.has(reason)) {
      logger.warn("[EnableBanking] Bank authorization callback failed", entry);
    } else {
      logger.error("[EnableBanking] Bank authorization callback failed", entry);
    }
    return { success: false, reason };
  };
  if (!input.state) {
    return failed("attemptUnavailable", "missing-state");
  }
  const nonceDigest = verifyConsentState(input.state, secret);
  if (!nonceDigest) {
    return failed("attemptUnavailable", "invalid-state-signature");
  }

  const attempts = enableBankingAttempts;
  const current = now();
  try {
    context.stage = "claim-attempt";
    const [attempt] = await db
      .update(attempts)
      .set({ consumedAt: current })
      .where(
        and(
          eq(attempts.nonceDigest, nonceDigest),
          eq(attempts.callbackOrigin, input.origin),
          gt(attempts.expiresAt, current),
          isNull(attempts.consumedAt),
        ),
      )
      .returning();
    // Claim before provider exchange. A replay or an indeterminate network
    // failure never exchanges the bank's one-use authorization code twice.
    if (!attempt) {
      return failed(
        "attemptUnavailable",
        await unavailableAttemptCause(nonceDigest, input.origin, current),
      );
    }
    context.bankName = attempt.bankName;
    context.bankCountry = attempt.bankCountry;
    context.accountType = attempt.personal ? "personal" : "business";
    if (input.denied) {
      return failed("denied", "bank-returned-error");
    }
    if (!input.code) {
      return failed("denied", "missing-code");
    }
    if (!codeSchema.safeParse(input.code).success) {
      return failed("providerRejected", "code-format", {
        codeLength: input.code.length,
      });
    }
    context.stage = "check-access";
    if (
      !(await canManageConsent(
        attempt.actorId,
        attempt.companyId,
        logger,
        locale,
      ))
    ) {
      return failed("forbidden", "not-company-admin");
    }
    const [account] = await db
      .select({ id: accountNodes.id })
      .from(accountNodes)
      .where(activeBankAccount(attempt.companyId, attempt.ledgerAccountId));
    if (!account) {
      return failed("ledgerAccountUnavailable", "ledger-account-inactive");
    }

    context.stage = "exchange-session";
    const exchanged = await exchangeConsent(request, input.code);
    if (exchanged.status !== "ready") {
      return failed(
        sessionFailureReason(exchanged.status),
        `session-${exchanged.status}`,
        { ...exchanged },
      );
    }
    const session = exchanged.session;
    context.accountCount = session.accounts.length;
    context.unreadableAccounts = exchanged.unreadableAccounts;
    context.duplicateAccounts = exchanged.duplicateAccounts;
    context.sessionAccountType = session.psu_type;
    if (
      session.aspsp.name !== attempt.bankName ||
      session.aspsp.country !== attempt.bankCountry
    ) {
      return failed("bankMismatch", "session-bank-differs", {
        sessionBankName: session.aspsp.name,
        sessionBankCountry: session.aspsp.country,
      });
    }
    if (session.psu_type !== (attempt.personal ? "personal" : "business")) {
      return failed("bankMismatch", "session-account-type-differs");
    }
    const granted = new Date(session.access.valid_until);
    if (granted <= now()) {
      return failed("consentExpired", "session-already-expired", {
        validUntil: granted.toISOString(),
      });
    }
    // Banks count the consent period from their own authorization time, which can end a little
    // after what we requested. Keep the owner's chosen end date instead of rejecting the bank.
    const expiry =
      granted > attempt.requestedUntil ? attempt.requestedUntil : granted;
    if (granted > attempt.requestedUntil) {
      logger.info(
        "[EnableBanking] Bank granted a longer consent than requested",
        {
          ...context,
          validUntil: granted.toISOString(),
          requestedUntil: attempt.requestedUntil.toISOString(),
        },
      );
    }
    if (
      new Set(session.accounts.map(({ uid }) => uid)).size !==
      session.accounts.length
    ) {
      return failed("invalidSession", "duplicate-account-uids");
    }

    const consentId = randomUUID();
    const companyId = attempt.companyId;
    context.stage = "store-consent";
    const stored = await db.transaction(
      async (tx): Promise<ConsentCompletion | string> => {
        if (!(await lockLedgerCompany(tx, companyId))) {
          return "ledger-lock-unavailable";
        }
        const [ledgerAccount] = await tx
          .select({ id: accountNodes.id })
          .from(accountNodes)
          .where(activeBankAccount(companyId, attempt.ledgerAccountId));
        if (!ledgerAccount) {
          return "ledger-account-inactive";
        }

        const matches = await matchReconsentedAccounts(
          tx,
          attempt,
          session.accounts,
          secret,
        );
        if (!matches) {
          return "reconnect-account-match-ambiguous";
        }

        await tx.insert(enableBankingConsents).values({
          id: consentId,
          attemptId: attempt.id,
          actorId: attempt.actorId,
          companyId,
          bankName: attempt.bankName,
          bankCountry: attempt.bankCountry,
          consentUntil: expiry,
          sessionEncrypted: encryptConsentValue(
            session.session_id,
            ["session", companyId, consentId],
            secret,
          ),
        });
        const fresh: { id: string; currency: string | null | undefined }[] = [];
        for (const [
          index,
          { currency, descriptor, ...identifiers },
        ] of session.accounts.entries()) {
          const previousId = matches.get(identifiers.uid);
          const id = previousId ?? randomUUID();
          if (!previousId) {
            fresh.push({ id, currency });
          }
          const values = {
            consentId,
            ordinal: index + 1,
            currency,
            ...descriptorColumns(descriptor),
            // Sessions often omit names; an empty answer is filled from the account details later.
            detailsCheckedAt: hasDescriptor(descriptor) ? current : null,
            identifiersEncrypted: encryptConsentValue(
              JSON.stringify(identifiers),
              ["account", companyId, consentId, id],
              secret,
            ),
          };
          const accounts = enableBankingConsentAccounts;
          if (previousId) {
            // Preserve the local account PK, which anchors mappings and privacy settings.
            await tx
              .update(accounts)
              .set(values)
              .where(eq(accounts.id, previousId));
            // A fresh authorization reopens the bank's full history for about an hour. Rewind the
            // feed so the next sync reads from its start day again; already imported movements
            // are recognized by their identity and skipped.
            await tx
              .delete(bankFeedCheckpoints)
              .where(
                and(
                  eq(bankFeedCheckpoints.companyId, companyId),
                  eq(bankFeedCheckpoints.feedIdentifier, previousId),
                ),
              );
          } else {
            await tx.insert(accounts).values({ id, ...values });
          }
        }
        // The owner already chose the ledger account and the login type before the bank login.
        // Bind the account they meant right away so the first import can start on return.
        if (fresh.length === session.accounts.length) {
          const [company] = await tx
            .select({ currency: companies.currency })
            .from(companies)
            .where(eq(companies.id, companyId));
          const sameCurrency = fresh.filter(
            ({ currency }) => currency === company?.currency,
          );
          const target =
            fresh.length === 1
              ? fresh[0]
              : sameCurrency.length === 1
                ? sameCurrency[0]
                : undefined;
          if (target) {
            context.autoBound = await bindBankFeed(tx, {
              companyId,
              consentAccountId: target.id,
              actorId: attempt.actorId,
              accountId: attempt.ledgerAccountId,
              startDay: defaultFeedStartDay(current),
              personal: attempt.personal,
            });
          }
        }
        return { success: true, companyId };
      },
    );
    if (typeof stored === "string") {
      return failed(
        stored === "ledger-account-inactive"
          ? "ledgerAccountUnavailable"
          : "unexpected",
        stored,
      );
    }
    return stored;
  } catch (error) {
    logger.error("[EnableBanking] Bank authorization callback crashed", {
      ...context,
      ...(error instanceof Error
        ? { errorName: error.name, ...databaseFailureDiagnostics(error) }
        : {}),
    });
    return { success: false, reason: "unexpected" };
  }
}

function descriptorColumns(descriptor: AccountDescriptor): {
  accountName: string | null;
  product: string | null;
  cashAccountType: string | null;
  usage: AccountDescriptor["usage"];
  ibanTail: string | null;
} {
  return {
    accountName: descriptor.name,
    product: descriptor.product,
    cashAccountType: descriptor.cashAccountType,
    usage: descriptor.usage,
    ibanTail: descriptor.ibanTail,
  };
}

function hasDescriptor(descriptor: AccountDescriptor): boolean {
  return Boolean(
    descriptor.name ||
    descriptor.product ||
    descriptor.cashAccountType ||
    descriptor.ibanTail,
  );
}

function activeConsent(companyId: string, actorId: string): SQL | undefined {
  return and(
    eq(enableBankingConsents.companyId, companyId),
    eq(enableBankingConsents.actorId, actorId),
    isNull(enableBankingConsents.revokedAt),
    gt(enableBankingConsents.consentUntil, new Date()),
  );
}

function inaccessible(locale: CountryLanguage): ResponseType<never> {
  const { t } = scopedTranslation.scopedT(locale);
  return fail({
    message: t("forbidden"),
    errorType: ErrorResponseTypes.FORBIDDEN,
  });
}
function invalidAccount(locale: CountryLanguage): ResponseType<never> {
  const { t } = scopedTranslation.scopedT(locale);
  return fail({
    message: t("invalidAccount"),
    errorType: ErrorResponseTypes.NOT_FOUND,
  });
}

/** ISO 20022 cash account types we name when the bank sends no product or account name. */
const cashAccountKinds: Partial<
  Record<string, "current" | "savings" | "card" | "loan">
> = {
  CACC: "current",
  TRAN: "current",
  SLRY: "current",
  SVGS: "savings",
  CARD: "card",
  LOAN: "loan",
  MGLD: "loan",
};

const detailsRetryMs = secondsPerDay * 1000;
const detailsPerRefresh = 20;

/**
 * Fills names, products and IBAN tails for accounts whose consent session sent none (and for
 * consents stored before descriptors existed). One details read per account, retried daily
 * while the bank still answers with nothing usable.
 */
async function refreshEnableBankingAccountDescriptors(
  companyId: string,
  actorId: string,
  request: ConsentTransport,
  logger: EndpointLogger,
  now: Date = new Date(),
  secret?: Buffer,
): Promise<number> {
  const consents = enableBankingConsents;
  const accounts = enableBankingConsentAccounts;
  const due = await db
    .select({
      id: accounts.id,
      consentId: consents.id,
      identifiers: accounts.identifiersEncrypted,
    })
    .from(accounts)
    .innerJoin(consents, eq(consents.id, accounts.consentId))
    .where(
      and(
        activeConsent(companyId, actorId),
        or(
          isNull(accounts.detailsCheckedAt),
          and(
            lt(
              accounts.detailsCheckedAt,
              new Date(now.getTime() - detailsRetryMs),
            ),
            isNull(accounts.accountName),
            isNull(accounts.product),
            isNull(accounts.cashAccountType),
            isNull(accounts.ibanTail),
          ),
        ),
      ),
    )
    .orderBy(asc(consents.id), asc(accounts.ordinal))
    .limit(detailsPerRefresh);
  let refreshed = 0;
  for (const account of due) {
    const decrypted = decryptConsentValue(
      account.identifiers,
      ["account", companyId, account.consentId, account.id],
      secret,
    );
    const parsed = accountIdentifiers.safeParse(
      decrypted ? JSON.parse(decrypted) : undefined,
    );
    if (!parsed.success) {
      logger.error("[EnableBanking] Stored account identifiers unreadable", {
        consentAccountId: account.id,
      });
      continue;
    }
    const details = await readAccountDescriptor(request, parsed.data.uid);
    const descriptor =
      details.status === "ready" ? details.descriptor : undefined;
    if (details.status !== "ready") {
      logger.warn("[EnableBanking] Account details unavailable", {
        consentAccountId: account.id,
        ...details,
      });
    }
    await db
      .update(accounts)
      .set({
        ...(descriptor && hasDescriptor(descriptor)
          ? descriptorColumns(descriptor)
          : {}),
        detailsCheckedAt: now,
      })
      .where(eq(accounts.id, account.id));
    if (descriptor) {
      refreshed++;
    }
  }
  return refreshed;
}

export async function listEnableBankingAccounts(
  companyId: string,
  actorId: string,
  logger: EndpointLogger,
  locale: CountryLanguage,
  /** When given, accounts without a name or product are looked up before listing. */
  detailsRequest?: ConsentTransport,
): Promise<
  ResponseType<
    Array<{
      id: string;
      name: string;
      currency: string | null;
      suggestedAccountId?: string;
      ledgerLabel?: string;
      consentUntil: string;
    }>
  >
> {
  if (!(await canManageConsent(actorId, companyId, logger, locale))) {
    return inaccessible(locale);
  }
  if (detailsRequest) {
    await refreshEnableBankingAccountDescriptors(
      companyId,
      actorId,
      detailsRequest,
      logger,
    );
  }
  const consents = enableBankingConsents;
  const accounts = enableBankingConsentAccounts;
  const rows = await db
    .select({
      id: accounts.id,
      bank: consents.bankName,
      consentId: consents.id,
      ledgerId: accountNodes.id,
      ledgerCode: accountNodes.code,
      ledgerName: accountNodes.name,
      ledgerEligible: sql<boolean>`${accountNodes.isActive} and ${accountNodes.isPostable} and ${accountNodes.subtype} = ${AccountSubtype.BANK}`,
      ordinal: accounts.ordinal,
      currency: accounts.currency,
      accountName: accounts.accountName,
      product: accounts.product,
      cashAccountType: accounts.cashAccountType,
      usage: accounts.usage,
      ibanTail: accounts.ibanTail,
      expiry: consents.consentUntil,
    })
    .from(accounts)
    .innerJoin(consents, eq(consents.id, accounts.consentId))
    .innerJoin(
      enableBankingAttempts,
      eq(enableBankingAttempts.id, consents.attemptId),
    )
    .innerJoin(
      accountNodes,
      eq(accountNodes.id, enableBankingAttempts.ledgerAccountId),
    )
    .where(activeConsent(companyId, actorId))
    .orderBy(asc(consents.bankName), asc(consents.id), asc(accounts.ordinal));
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.consentId, (counts.get(row.consentId) ?? 0) + 1);
  }
  const { t } = scopedTranslation.scopedT(locale);
  const labels = consentAccountLabels(
    rows.map((row) => ({
      id: row.id,
      consentId: row.consentId,
      bank: row.bank,
      ordinal: row.ordinal,
      currency: row.currency,
      descriptor: {
        name: row.accountName,
        product: row.product,
        cashAccountType: row.cashAccountType,
        usage: row.usage,
        ibanTail: row.ibanTail,
      },
    })),
    {
      accountType: (code) => {
        const kind = cashAccountKinds[code];
        return kind ? t(`accountTypes.${kind}`) : undefined;
      },
      accountNumber: (ordinal) => t("accountNumber", { ordinal }),
    },
  );
  return success(
    rows.map(
      ({
        id,
        bank,
        ordinal,
        currency,
        expiry,
        consentId,
        ledgerId,
        ledgerCode,
        ledgerName,
        ledgerEligible,
      }) => ({
        suggestedAccountId:
          ledgerEligible && counts.get(consentId) === 1 ? ledgerId : undefined,
        ledgerLabel:
          ledgerEligible && counts.get(consentId) === 1
            ? `${ledgerCode} · ${ledgerName}`
            : undefined,
        id,
        name: labels.get(id) ?? `${bank} · ${currency ?? ordinal}`,
        currency,
        consentUntil: expiry.toISOString().slice(0, 10),
      }),
    ),
  );
}

export async function resolveEnableBankingAccount(
  companyId: string,
  actorId: string,
  localAccountId: string,
  logger: EndpointLogger,
  locale: CountryLanguage,
): Promise<
  ResponseType<{
    accountReference: string;
    consentUntil: string;
    actorId: string;
    institution: { name: string; country: string };
    currency: string | null;
  }>
> {
  if (!(await canManageConsent(actorId, companyId, logger, locale))) {
    return inaccessible(locale);
  }
  const consents = enableBankingConsents;
  const accounts = enableBankingConsentAccounts;
  const [row] = await db
    .select({
      consentId: consents.id,
      expiry: consents.consentUntil,
      identifiers: accounts.identifiersEncrypted,
      bankName: consents.bankName,
      bankCountry: consents.bankCountry,
      currency: accounts.currency,
    })
    .from(accounts)
    .innerJoin(consents, eq(consents.id, accounts.consentId))
    .where(
      and(activeConsent(companyId, actorId), eq(accounts.id, localAccountId)),
    );
  if (!row) {
    return invalidAccount(locale);
  }
  let stage: "decrypt" | "decode" | "read-expiry" = "decrypt";
  try {
    const identifiers = decryptConsentValue(row.identifiers, [
      "account",
      companyId,
      row.consentId,
      localAccountId,
    ]);
    if (identifiers) {
      stage = "decode";
      const parsed = accountIdentifiers.safeParse(JSON.parse(identifiers));
      if (parsed.success) {
        stage = "read-expiry";
        return success({
          accountReference: parsed.data.uid,
          consentUntil: row.expiry.toISOString(),
          actorId,
          institution: { name: row.bankName, country: row.bankCountry },
          currency: row.currency,
        });
      }
    }
  } catch {
    // The operation stage is safe to report for decoding and crypto errors.
  }
  logger.error("Stored Enable Banking consent account could not be read", {
    provider: "enable-banking",
    stage,
  });
  return invalidAccount(locale);
}

async function listExpiringEnableBankingConsents(
  now: Date,
  companyId?: string,
): Promise<
  {
    id: string;
    actorId: string;
    companyId: string;
    consentUntil: Date;
  }[]
> {
  const consents = enableBankingConsents;
  return db
    .select({
      id: consents.id,
      actorId: consents.actorId,
      companyId: consents.companyId,
      consentUntil: consents.consentUntil,
    })
    .from(consents)
    .where(
      and(
        companyId ? eq(consents.companyId, companyId) : undefined,
        isNull(consents.revokedAt),
        isNull(consents.remindedAt),
        gt(consents.consentUntil, now),
        lte(
          consents.consentUntil,
          new Date(now.getTime() + 7 * secondsPerDay * 1000),
        ),
      ),
    )
    .limit(100);
}

/** Called by the bank scheduler. Notification and claim commit together. */
export async function sendEnableBankingConsentReminders(
  now: Date,
  logger: EndpointLogger,
  locale: CountryLanguage,
  companyId?: string,
): Promise<number> {
  const candidates = await listExpiringEnableBankingConsents(now, companyId);
  let reminded = 0;
  const consents = enableBankingConsents;
  for (const candidate of candidates) {
    if (
      !(await canManageConsent(
        candidate.actorId,
        candidate.companyId,
        logger,
        locale,
      ))
    ) {
      continue;
    }
    const sent = await db.transaction(async (tx) => {
      const [claim] = await tx
        .update(consents)
        .set({ remindedAt: now })
        .where(
          and(
            eq(consents.id, candidate.id),
            isNull(consents.remindedAt),
            isNull(consents.revokedAt),
            gt(consents.consentUntil, now),
          ),
        )
        .returning({ actorId: consents.actorId });
      if (!claim) {
        return false;
      }
      const [user] = await tx
        .select({ locale: users.locale })
        .from(users)
        .where(eq(users.id, claim.actorId));
      if (!user) {
        return tx.rollback();
      }
      const { t } = scopedTranslation.scopedT(user.locale);
      await tx
        .insert(notifications)
        .values({
          userId: claim.actorId,
          type: NotificationType.SYSTEM,
          title: t("expiryTitle"),
          link: null,
          dedupeKey: `enable-banking-expiry:${candidate.id}`,
        })
        .onConflictDoNothing();
      return true;
    });
    if (sent) {
      reminded++;
    }
  }
  return reminded;
}
