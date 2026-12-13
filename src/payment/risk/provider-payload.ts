import { sql, type SQLWrapper } from "drizzle-orm";

/** Webhooks have historically been stored as both serialized JSON and JSONB objects. */
export function webhookPayload(data: SQLWrapper): ReturnType<typeof sql> {
  return sql`(case when jsonb_typeof(${data}) = 'string' then (${data} #>> '{}')::jsonb else ${data} end)`;
}

export function stripeChargeIntent(data: SQLWrapper): ReturnType<typeof sql> {
  const charge = sql`${webhookPayload(data)}->'data'->'object'->'payment_intent'`;
  return sql`(case when jsonb_typeof(${charge}) = 'object' then (${charge})->>'id' else (${charge}) #>> '{}' end)`;
}
