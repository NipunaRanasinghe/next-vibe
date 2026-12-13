/**
 * Subscription Admin Purchases Repository
 * Business logic for listing credit pack purchases
 */

import "server-only";

import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import {
  type CountryLanguage,
  CurrenciesArr,
} from "next-vibe/core/i18n/core/config";
import type { ResponseType } from "next-vibe/core/route/response.schema";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { parseError } from "next-vibe/core/utils/parse-error";
import { db } from "next-vibe/database";
import { users } from "next-vibe/identity/user/db";
import type { EndpointLogger } from "next-vibe/logger/types";

import { creditPacks, creditTransactions, creditWallets } from "@/credits/db";
import { CreditPackType } from "@/credits/enum";
import { paymentTransactions, paymentWebhooks } from "@/payment/db";
import { CheckoutMode, PaymentProvider, PaymentStatus } from "@/payment/enum";
import { subscriptions } from "@/subscription/db";
import { SubscriptionPlanDB } from "@/subscription/enum";
import { subscriptionProviderSwitches } from "@/subscription/provider-switch/db";
import { SwitchCarryOver } from "@/subscription/provider-switch/enum";

import {
  CreditPackSourceAdminFilter,
  CreditPackTypeAdminFilter,
  PurchaseSortField,
  SortOrder,
} from "../enum";
import type {
  PurchasesGetRequestOutput,
  PurchasesGetResponseOutput,
} from "./definition";
import { PackRemainingFilter } from "./enum";
import { scopedTranslation } from "./i18n";

type PurchasesResponse = NonNullable<PurchasesGetResponseOutput["response"]>;

const packTypeMap = {
  [CreditPackTypeAdminFilter.SUBSCRIPTION]: CreditPackType.SUBSCRIPTION,
  [CreditPackTypeAdminFilter.PERMANENT]: CreditPackType.PERMANENT,
  [CreditPackTypeAdminFilter.BONUS]: CreditPackType.BONUS,
  [CreditPackTypeAdminFilter.EARNED]: CreditPackType.EARNED,
} as const;

const sourceMap = {
  [CreditPackSourceAdminFilter.STRIPE_PURCHASE]: [
    "permanent_purchase",
    "permanent",
  ],
  [CreditPackSourceAdminFilter.STRIPE_SUBSCRIPTION]: [
    "subscription_purchase",
    "subscription",
  ],
  [CreditPackSourceAdminFilter.ADMIN_GRANT]: ["bonus", "admin_grant"],
  [CreditPackSourceAdminFilter.REFERRAL_EARNING]: ["referral_earning"],
};

export class SubscriptionAdminPurchasesRepository {
  /**
   * Resolve the report scope in one query. Every payment link includes the
   * wallet owner, and an invoice receipt must also belong to the pack's wallet.
   */
  private static paymentLinks(whereClause: SQL | undefined): SQL {
    const sessionId = sql`${creditPacks.metadata}->>'sessionId'`;
    const recordedMembership = sql`${paymentTransactions.metadata}->>'subscriptionId'`;
    const recordedPeriodStart = sql`case
      when jsonb_typeof(${paymentTransactions.metadata} #> '{creditGrantPeriod,startMs}') = 'number'
      then (${paymentTransactions.metadata} #>> '{creditGrantPeriod,startMs}')::numeric end`;
    const recordedPeriodEnd = sql`case
      when jsonb_typeof(${paymentTransactions.metadata} #> '{creditGrantPeriod,endMs}') = 'number'
      then (${paymentTransactions.metadata} #>> '{creditGrantPeriod,endMs}')::numeric end`;
    const webhook = sql`((${paymentWebhooks.data} #>> '{}')::jsonb -> 'data')`;
    const webhookPaidAt = sql`${webhook}->>'paid_at'`;
    const recordedPaidSecond = sql`case when pg_input_is_valid(${webhookPaidAt}, 'timestamp with time zone')
      then floor(extract(epoch from (${webhookPaidAt})::timestamptz)) end`;
    return sql`
      with packs as materialized (
        select ${creditPacks.id} as pack_id, ${creditPacks.walletId} as wallet_id,
          ${creditWallets.userId} as user_id, ${creditPacks.type} as pack_type,
          ${creditPacks.source} as source, ${sessionId} as session_id,
          substring(${sessionId} from '^yearly-(?:month|backfill):([^:]+):[0-9]+$') as slot_membership,
          substring(${sessionId} from '^yearly-month:[^:]+:([0-9]+)$')::numeric as slot_start,
          substring(${sessionId} from '^yearly-backfill:[^:]+:([0-9]+)$')::numeric as backfill_start
        from ${creditPacks}
        join ${creditWallets} on ${creditWallets.id} = ${creditPacks.walletId}
        join ${users} on ${users.id} = ${creditWallets.userId}
        where ${whereClause ?? sql`true`}
      ), payments as materialized (
        select ${paymentTransactions.id} as id, ${paymentTransactions.userId} as user_id,
          ${paymentTransactions.provider} as provider, ${paymentTransactions.mode} as mode,
          ${paymentTransactions.providerSessionId} as session_id,
          ${paymentTransactions.providerInvoiceId} as invoice_id,
          ${paymentTransactions.providerPaymentIntentId} as intent_id,
          ${paymentTransactions.createdAt} as created_at,
          ${paymentTransactions.amount} as amount, ${paymentTransactions.currency} as currency,
          regexp_replace(${paymentTransactions.metadata}->>'planId', '^app[.]api[.]subscription[.]', '') as plan_id,
          ${recordedMembership} as membership,
          ${recordedPeriodStart} as period_start, ${recordedPeriodEnd} as period_end,
          ${paymentTransactions.metadata}->>'switchId' as switch_id,
          ${paymentTransactions.status} as status
        from ${paymentTransactions}
        join (select distinct user_id from packs) owners
          on owners.user_id = ${paymentTransactions.userId}
      ), whop_periods as (
        select payments.id, payments.user_id, payments.membership, payments.period_start, payments.period_end
        from payments
        where provider = ${PaymentProvider.WHOP} and period_end > period_start

        union all

        select payments.id, payments.user_id, ${subscriptionProviderSwitches.toSubscriptionId},
          (extract(epoch from ${subscriptionProviderSwitches.newPeriodStart}) * 1000)::bigint,
          (extract(epoch from ${subscriptionProviderSwitches.newPeriodEnd}) * 1000)::bigint
        from payments
        join ${subscriptionProviderSwitches}
          on payments.switch_id = ${subscriptionProviderSwitches.id}::text
          and payments.user_id = ${subscriptionProviderSwitches.userId}
          and payments.provider = ${subscriptionProviderSwitches.toProvider}
        where payments.provider = ${PaymentProvider.WHOP}
          and payments.mode = ${CheckoutMode.SUBSCRIPTION} and payments.invoice_id is null
          and payments.period_end is null
          and (payments.membership is null or payments.membership = ${subscriptionProviderSwitches.toSubscriptionId})
          and ${subscriptionProviderSwitches.carryOver} = ${SwitchCarryOver.EXTEND_FIRST_PERIOD}

        union all

        -- Older checkout rows can recover their exact current period from the
        -- signed payment event: the payment must start that membership period.
        select payments.id, payments.user_id, ${subscriptions.providerSubscriptionId},
          (extract(epoch from ${subscriptions.currentPeriodStart}) * 1000)::bigint,
          (extract(epoch from ${subscriptions.currentPeriodEnd}) * 1000)::bigint
        from payments
        join ${paymentWebhooks}
          on ${paymentWebhooks.providerEventId} = 'whop_payment_' || payments.intent_id
          and ${paymentWebhooks.eventType} = 'checkout.session.completed'
          and ${paymentWebhooks.processed}
        join ${subscriptions}
          on ${subscriptions.userId} = payments.user_id
          and ${subscriptions.provider} = payments.provider
          and ${subscriptions.providerSubscriptionId} = ${webhook}->>'membership_id'
        where payments.provider = ${PaymentProvider.WHOP}
          and payments.mode = ${CheckoutMode.SUBSCRIPTION} and payments.invoice_id is null
          and payments.period_end is null and payments.switch_id is null
          and ${webhook}->>'id' = payments.intent_id
          and coalesce(${webhook}->>'checkout_configuration_id', payments.intent_id) = payments.session_id
          and ${webhook} #>> '{metadata,userId}' = payments.user_id::text
          and ${webhook} #>> '{metadata,type}' = 'subscription'
          and ${recordedPaidSecond} = floor(extract(epoch from ${subscriptions.currentPeriodStart}))
      ), candidates as (
        select packs.pack_id, payments.id, 2 as priority
        from packs
        join payments on payments.user_id = packs.user_id and payments.session_id = packs.session_id

        union

        select packs.pack_id, payments.id, 2
        from packs
        join payments on payments.user_id = packs.user_id and payments.invoice_id = packs.session_id

        union

        select packs.pack_id, payments.id, 1
        from packs
        join ${creditTransactions} on ${creditTransactions.packId} = packs.pack_id
          and ${creditTransactions.walletId} = packs.wallet_id and ${creditTransactions.amount} > 0
        join payments on payments.user_id = packs.user_id and payments.provider = ${PaymentProvider.WHOP}
          and ${creditTransactions.metadata}->>'grantKey' = 'subscription-invoice:' || payments.invoice_id
        where packs.pack_type = ${CreditPackType.SUBSCRIPTION}

        union

        select packs.pack_id, whop_periods.id, 3
        from packs
        join whop_periods on whop_periods.user_id = packs.user_id
          and (packs.session_id = 'renewal_' || whop_periods.membership || '_' || whop_periods.period_end
            or (packs.slot_membership = whop_periods.membership
              and whop_periods.period_end - whop_periods.period_start > 32 * 86400000::bigint
              and ((packs.slot_start > whop_periods.period_start and packs.slot_start < whop_periods.period_end)
                or packs.backfill_start = whop_periods.period_start)))
        where packs.pack_type = ${CreditPackType.SUBSCRIPTION}
      ), ranked as (
        select candidates.pack_id, payments.id, payments.amount, payments.currency,
          payments.plan_id, payments.status, candidates.priority,
          count(*) over (partition by candidates.pack_id, candidates.priority) as matches,
          row_number() over (partition by candidates.pack_id
            order by candidates.priority, payments.status = ${PaymentStatus.SUCCEEDED} desc,
              payments.created_at desc, payments.id desc) as rank
        from candidates
        join payments on payments.id = candidates.id
      )
      select packs.pack_id, packs.pack_type, packs.source, ranked.id, ranked.amount,
        ranked.currency, ranked.plan_id
      from packs
      left join ranked on ranked.pack_id = packs.pack_id and ranked.rank = 1
        and ranked.status = ${PaymentStatus.SUCCEEDED}
        and (ranked.priority = 2 or ranked.matches = 1)
    `;
  }

  /**
   * List credit pack purchases with filtering and pagination
   */
  static async listPurchases(
    data: PurchasesGetRequestOutput,
    logger: EndpointLogger,
    locale: CountryLanguage,
  ): Promise<ResponseType<PurchasesGetResponseOutput>> {
    try {
      const { searchFilters } = data;
      const sortBy =
        data.sortingOptions?.sortBy ?? PurchaseSortField.CREATED_AT;
      const sortOrder = data.sortingOptions?.sortOrder ?? SortOrder.DESC;
      const page = data.paginationInfo?.page ?? 1;
      const limit = data.paginationInfo?.limit ?? 20;
      const now = Date.now();
      const utcNow = new Date(now).toISOString();
      const weekAhead = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
      const unexpired = sql`(${creditPacks.expiresAt} is null or ${creditPacks.expiresAt} > ${utcNow}::timestamp)`;
      const expiringSoon = sql`${creditPacks.remaining} > 0
        and ${creditPacks.expiresAt} > ${utcNow}::timestamp
        and ${creditPacks.expiresAt} <= ${weekAhead}::timestamp`;

      const conditions: SQL[] = [];

      // Only show packs that belong to user wallets (not lead wallets)
      conditions.push(sql`${creditWallets.userId} IS NOT NULL`);

      // Pack type filter (stored values are the credits pack type keys)
      const packTypes = (searchFilters?.packType ?? []).flatMap((packType) =>
        packType === CreditPackTypeAdminFilter.ANY
          ? []
          : [packTypeMap[packType]],
      );
      if (
        packTypes.length > 0 &&
        !searchFilters?.packType?.includes(CreditPackTypeAdminFilter.ANY)
      ) {
        conditions.push(inArray(creditPacks.type, packTypes));
      }

      // Source filter (stored sources: <type>_purchase, bonus, referral_earning)
      if (
        searchFilters?.source &&
        searchFilters.source !== CreditPackSourceAdminFilter.ANY
      ) {
        conditions.push(
          inArray(creditPacks.source, sourceMap[searchFilters.source]),
        );
      }

      // Date range filters
      if (searchFilters?.dateFrom) {
        conditions.push(gte(creditPacks.createdAt, searchFilters.dateFrom));
      }
      if (searchFilters?.dateTo) {
        conditions.push(lte(creditPacks.createdAt, searchFilters.dateTo));
      }

      // Search on user email/name
      if (searchFilters?.search) {
        const searchTerm = `%${searchFilters.search}%`;
        conditions.push(
          or(
            ilike(users.email, searchTerm),
            ilike(users.privateName, searchTerm),
          )!,
        );
      }

      const scope = and(...conditions);
      const whereClause = and(
        scope,
        searchFilters?.remaining === PackRemainingFilter.LEFT
          ? sql`${creditPacks.remaining} > 0 and ${unexpired}`
          : searchFilters?.remaining === PackRemainingFilter.USED_UP
            ? sql`${creditPacks.remaining} <= 0`
            : searchFilters?.remaining === PackRemainingFilter.EXPIRING_SOON
              ? expiringSoon
              : undefined,
      );

      // Sort mapping
      const sortColumn = (():
        | typeof creditPacks.createdAt
        | typeof creditPacks.originalAmount
        | typeof creditPacks.type
        | typeof users.email => {
        switch (sortBy) {
          case PurchaseSortField.AMOUNT:
            return creditPacks.originalAmount;
          case PurchaseSortField.TYPE:
            return creditPacks.type;
          case PurchaseSortField.USER_EMAIL:
            return users.email;
          case PurchaseSortField.CREATED_AT:
          default:
            return creditPacks.createdAt;
        }
      })();

      const orderDirection = sortOrder === SortOrder.ASC ? asc : desc;

      // Count total
      const [countResult] = await db
        .select({ value: count() })
        .from(creditPacks)
        .innerJoin(creditWallets, eq(creditPacks.walletId, creditWallets.id))
        .innerJoin(users, eq(creditWallets.userId, users.id))
        .where(whereClause);

      const totalCount = countResult?.value ?? 0;
      const pageCount = Math.ceil(totalCount / limit);
      const offset = (page - 1) * limit;

      // Fetch purchases
      const rows = await db
        .select({
          id: creditPacks.id,
          userId: users.id,
          userEmail: users.email,
          userName: users.privateName,
          packType: creditPacks.type,
          source: creditPacks.source,
          originalAmount: creditPacks.originalAmount,
          remaining: creditPacks.remaining,
          expiresAt: creditPacks.expiresAt,
          createdAt: creditPacks.createdAt,
        })
        .from(creditPacks)
        .innerJoin(creditWallets, eq(creditPacks.walletId, creditWallets.id))
        .innerJoin(users, eq(creditWallets.userId, users.id))
        .where(whereClause)
        .orderBy(
          searchFilters?.remaining === PackRemainingFilter.EXPIRING_SOON
            ? asc(creditPacks.expiresAt)
            : orderDirection(sortColumn),
          desc(creditPacks.id),
        )
        .limit(limit)
        .offset(offset);

      // Totals over every matching pack (not only this page)
      const [totals, expiring, paidRows] = await Promise.all([
        db
          .select({
            credits: sql<
              string | number
            >`coalesce(sum(${creditPacks.originalAmount}), 0)`,
            remaining: sql<
              string | number
            >`coalesce(sum(${creditPacks.remaining}) filter (where ${unexpired}), 0)`,
          })
          .from(creditPacks)
          .innerJoin(creditWallets, eq(creditPacks.walletId, creditWallets.id))
          .innerJoin(users, eq(creditWallets.userId, users.id))
          .where(whereClause),
        db
          .select({
            packs: count(),
            credits: sql<
              string | number
            >`coalesce(sum(${creditPacks.remaining}), 0)`,
          })
          .from(creditPacks)
          .innerJoin(creditWallets, eq(creditPacks.walletId, creditWallets.id))
          .innerJoin(users, eq(creditWallets.userId, users.id))
          .where(and(scope, expiringSoon)),
        db.execute<{
          pack_id: string;
          pack_type: string;
          source: string;
          id: string | null;
          amount: string | null;
          currency: string | null;
          plan_id: string | null;
        }>(this.paymentLinks(whereClause)),
      ]);
      const paymentsByPack = new Map(
        paidRows.rows.map((row) => [row.pack_id, row]),
      );

      const paidByCurrency = new Map<(typeof CurrenciesArr)[number], number>();
      const paidSubs = new Map<(typeof CurrenciesArr)[number], number>();
      const paidPacks = new Map<(typeof CurrenciesArr)[number], number>();
      const matchedPayments = new Set<string>();
      let unmatchedPaidPacks = 0;
      for (const row of paidRows.rows) {
        if (
          !row.id &&
          row.source !== "admin_grant" &&
          (row.pack_type === CreditPackType.SUBSCRIPTION ||
            row.pack_type === CreditPackType.PERMANENT)
        ) {
          unmatchedPaidPacks += 1;
        }
        const currency = CurrenciesArr.find((code) => code === row.currency);
        if (row.id && currency && !matchedPayments.has(row.id)) {
          matchedPayments.add(row.id);
          paidByCurrency.set(
            currency,
            (paidByCurrency.get(currency) ?? 0) + Number(row.amount),
          );
          const bucket =
            row.pack_type === CreditPackType.SUBSCRIPTION
              ? paidSubs
              : paidPacks;
          bucket.set(
            currency,
            (bucket.get(currency) ?? 0) + Number(row.amount),
          );
        }
      }
      const purchases: PurchasesResponse["purchases"] = rows.map((row) => {
        const payment = paymentsByPack.get(row.id);
        return {
          id: row.id,
          userId: row.userId,
          userEmail: row.userEmail ?? "",
          userName: row.userName ?? "",
          packType: row.packType ?? "",
          source: row.source ?? "",
          originalAmount: row.originalAmount,
          remaining: row.remaining,
          expiresAt: row.expiresAt,
          createdAt: row.createdAt,
          paidAmount: payment?.amount ? Number(payment.amount) : null,
          paymentId: payment?.id ?? null,
          paidCurrency:
            CurrenciesArr.find((code) => code === payment?.currency) ?? null,
          planId:
            row.packType === CreditPackType.SUBSCRIPTION
              ? (SubscriptionPlanDB.find((plan) => plan === payment?.plan_id) ??
                null)
              : null,
        };
      });

      const summary = {
        unmatchedPaidPacks,
        credits: Number(totals[0]?.credits ?? 0),
        remaining: Number(totals[0]?.remaining ?? 0),
        expiringPacks: expiring[0]?.packs ?? 0,
        expiringCredits: Number(expiring[0]?.credits ?? 0),
        paid: [...paidByCurrency.entries()].map(([currency, amount]) => ({
          currency,
          amount: Math.round(amount * 100) / 100,
        })),
        paidSubscriptions: [...paidSubs.entries()].map(
          ([currency, amount]) => ({
            currency,
            amount: Math.round(amount * 100) / 100,
          }),
        ),
        paidPacks: [...paidPacks.entries()].map(([currency, amount]) => ({
          currency,
          amount: Math.round(amount * 100) / 100,
        })),
      };

      return success({
        response: { purchases, summary },
        paginationInfo: {
          page,
          limit,
          totalCount,
          pageCount,
        },
      });
    } catch (error) {
      logger.error("Failed to list purchases", parseError(error));
      const { t } = scopedTranslation.scopedT(locale);
      return fail({
        message: t("get.errors.server.title"),
        errorType: ErrorResponseTypes.INTERNAL_ERROR,
      });
    }
  }
}
