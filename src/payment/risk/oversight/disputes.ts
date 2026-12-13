import { type SQL, sql } from "drizzle-orm";

import {
  paymentAccountingEvidence,
  paymentAccountingPostings,
} from "@/payment/accounting/db";
import {
  paymentDisputes,
  paymentTransactions,
  paymentWebhooks,
} from "@/payment/db";
import { DisputeStatus, PaymentProvider, PaymentStatus } from "@/payment/enum";

/**
 * A dispute can have a lifecycle row, a verified webhook, and a merchant debit.
 * Keep external IDs inside the query. Use the posted foreign key or an exact,
 * unique provider payment intent, and keep ambiguous disputes visible without
 * guessing a payment or merging conflicting identities.
 */
export function oversightDisputesQuery(limit: number, offset: number): SQL {
  const stripe = PaymentProvider.STRIPE;
  const whop = PaymentProvider.WHOP;
  return sql`
    with webhook_bodies as (
      select w.id, w.created_at,
        case when w.provider_event_id like 'whop\\_%' then ${whop} else ${stripe} end as provider,
        case
          when jsonb_typeof(w.data) = 'object' then w.data
          when pg_input_is_valid(w.data #>> '{}', 'jsonb') then (w.data #>> '{}')::jsonb
        end as body
      from ${paymentWebhooks} w
      where w.processed and w.event_type in (
        'charge.dispute.created', 'charge.dispute.updated',
        'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated', 'charge.dispute.closed'
      ) and (w.provider_event_id like 'whop\\_%' or w.provider_event_id like 'evt\\_%')
    ), webhook_objects as (
      select id, created_at, provider,
        case when provider = ${whop} then body->'data' else body#>'{data,object}' end as payload
      from webhook_bodies
    ), webhook_disputes as (
      select id, created_at, provider, nullif(payload->>'id', '') as external_id,
        case when provider = ${whop} then payload#>>'{payment,id}' else
          coalesce(payload#>>'{payment_intent,id}',
            case when jsonb_typeof(payload->'payment_intent') = 'string' then payload->>'payment_intent' end)
        end as intent_id,
        upper(coalesce(payload#>>'{amount,currency}', payload->>'currency')) as currency,
        case when provider = ${whop} and coalesce(payload#>>'{amount,decimals}', '2') = '2'
          then coalesce(payload#>>'{amount,amount}', payload->>'amount')
          when provider = ${stripe} then payload->>'amount'
        end as raw_amount,
        case payload->>'status'
          when 'warning_needs_response' then ${DisputeStatus.WARNING_NEEDS_RESPONSE}
          when 'warning_under_review' then ${DisputeStatus.WARNING_UNDER_REVIEW}
          when 'warning_closed' then ${DisputeStatus.WARNING_CLOSED}
          when 'needs_response' then ${DisputeStatus.NEEDS_RESPONSE}
          when 'under_review' then ${DisputeStatus.UNDER_REVIEW}
          when 'charge_refunded' then ${DisputeStatus.CHARGE_REFUNDED}
          when 'won' then ${DisputeStatus.WON}
          when 'lost' then ${DisputeStatus.LOST}
        end as status,
        case when payload#>>'{evidence_details,due_by}' ~ '^[1-9][0-9]{8,10}$'
          then to_timestamp((payload#>>'{evidence_details,due_by}')::double precision) at time zone 'UTC'
        end as evidence_due_by
      from webhook_objects
    ), accounting_disputes as (
      select coalesce(e.id, p.id) as id, coalesce(e.provider, p.provider) as provider,
        coalesce(e.merchant_id, p.merchant_id) as merchant_id,
        coalesce(e.external_id, p.external_id) as external_id, e.payment_intent_id as intent_id,
        p.transaction_id, upper(coalesce(e.currency, p.currency)) as currency,
        coalesce(e.gross_minor, p.gross_minor)::numeric / 100 as amount,
        coalesce(e.source_date, p.source_date) as updated_at
      from (select * from ${paymentAccountingEvidence} where source_kind = 'chargeback') e
      full join (select * from ${paymentAccountingPostings} where source_kind = 'chargeback') p
        on p.provider = e.provider and p.merchant_id = e.merchant_id and p.external_id = e.external_id
    ), observations as (
      select d.id, t.provider, d.provider_dispute_id as external_id,
        t.provider_payment_intent_id as intent_id, d.transaction_id,
        null::text as merchant_id, d.currency, d.amount, d.status, d.updated_at,
        d.evidence_due_by, false as verified, 0 as precedence
      from ${paymentDisputes} d
      join ${paymentTransactions} t on t.id = d.transaction_id
      union all
      select id, provider, external_id, intent_id, transaction_id, merchant_id,
        currency, amount, ${DisputeStatus.LOST}, updated_at, null, true, 1
      from accounting_disputes
      union all
      select id, provider, external_id, nullif(intent_id, ''), null, null,
        case when currency ~ '^[A-Z]{3}$' then currency end,
        case when provider = ${stripe} and raw_amount ~ '^[0-9]{1,14}$' then raw_amount::numeric / 100
          when provider = ${whop} and raw_amount ~ '^[0-9]{1,12}(\\.[0-9]{1,2})?$' then raw_amount::numeric
        end, status, created_at, evidence_due_by, false, 2
      from webhook_disputes
    ), visible as (
      select * from observations where provider in (${stripe}, ${whop}) and external_id <> ''
    ), wanted_intents as (
      select distinct provider, intent_id from visible where intent_id is not null
    ), intents as (
      select w.provider, w.intent_id, min(t.id::text)::uuid as transaction_id
      from wanted_intents w
      join ${paymentTransactions} t
        on t.provider = w.provider and t.provider_payment_intent_id = w.intent_id
      group by w.provider, w.intent_id
      having count(*) = 1
    ), linked as (
      select v.*, t.id as linked_id, coalesce(v.currency, t.currency) as display_currency
      from visible v
      left join intents i on i.provider = v.provider and i.intent_id = v.intent_id
      left join ${paymentTransactions} t
        on t.id = coalesce(v.transaction_id, i.transaction_id)
        and t.provider = v.provider and (v.currency is null or t.currency = v.currency)
        and (v.transaction_id is not null or t.status in (${PaymentStatus.SUCCEEDED}, ${PaymentStatus.REFUNDED}))
        and not exists (
          select 1 from ${paymentAccountingPostings} sale
          where v.transaction_id is null and sale.transaction_id = t.id and sale.source_kind = 'sale'
            and (sale.provider <> v.provider or exists (
              select 1 from accounting_disputes debit
              where debit.provider = v.provider and debit.external_id = v.external_id
                and debit.merchant_id <> sale.merchant_id
            ))
        )
    ), identities as (
      select provider, external_id,
        count(distinct merchant_id) > 1 or count(distinct linked_id) > 1
          or count(distinct intent_id) > 1 as conflicting
      from linked group by provider, external_id
    ), partitioned as (
      select l.*, case when i.conflicting then concat_ws('/', l.merchant_id, l.linked_id, l.intent_id)
        else '' end as identity_scope
      from linked l join identities i using (provider, external_id)
    ), ranked as (
      select *, row_number() over (same_dispute order by
          case when status in (${DisputeStatus.WON}, ${DisputeStatus.LOST}, ${DisputeStatus.CHARGE_REFUNDED}) then 0
            when status is not null then 1 else 2 end,
          updated_at desc, precedence, id) as rank,
        max(linked_id::text) over same_dispute as linked_payment_id,
        max(evidence_due_by) over same_dispute as deadline,
        bool_or(verified) over same_dispute as chargeback_verified
      from partitioned
      window same_dispute as (partition by provider, external_id, identity_scope)
    )
    select id, provider, status, amount, display_currency as currency, updated_at as "updatedAt",
      linked_payment_id as "paymentTransactionId", deadline as "evidenceDueBy", chargeback_verified as "chargebackVerified"
    from ranked where rank = 1
    order by updated_at desc, id desc
    limit ${limit} offset ${offset}
  `;
}
