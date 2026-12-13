CREATE TABLE "payment_risk_appeals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_transaction_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'status.pending' NOT NULL,
	"message" text NOT NULL,
	"review_note" text,
	"decided_by" uuid,
	"decided_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "payment_risk_appeals_payment_transaction_id_unique" UNIQUE("payment_transaction_id"),
	CONSTRAINT "payment_risk_appeals_distinct_reviewer_check" CHECK ("payment_risk_appeals"."decided_by" <> "payment_risk_appeals"."user_id")
);
--> statement-breakpoint
CREATE TABLE "payment_risk_assessments" (
	"payment_transaction_id" uuid PRIMARY KEY NOT NULL,
	"score" integer NOT NULL,
	"level" text NOT NULL,
	"signals" jsonb NOT NULL,
	"action" text NOT NULL,
	"rules_version" integer NOT NULL,
	"assessed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_risk_appeals" ADD CONSTRAINT "payment_risk_appeals_payment_transaction_id_payment_transactions_id_fk" FOREIGN KEY ("payment_transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_risk_appeals" ADD CONSTRAINT "payment_risk_appeals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_risk_appeals" ADD CONSTRAINT "payment_risk_appeals_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_risk_assessments" ADD CONSTRAINT "payment_risk_assessments_payment_transaction_id_payment_transactions_id_fk" FOREIGN KEY ("payment_transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_risk_appeals_status_date_idx" ON "payment_risk_appeals" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "payment_risk_appeals_user_idx" ON "payment_risk_appeals" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "payment_risk_assessments_level_date_idx" ON "payment_risk_assessments" USING btree ("level","assessed_at");--> statement-breakpoint
CREATE INDEX "payment_transactions_user_provider_idx" ON "payment_transactions" USING btree ("user_id","provider");--> statement-breakpoint
CREATE INDEX "payment_transactions_provider_intent_idx" ON "payment_transactions" USING btree ("provider","provider_payment_intent_id");--> statement-breakpoint
CREATE INDEX "payment_webhooks_stripe_charge_intent_idx" ON "payment_webhooks" USING btree ((case when jsonb_typeof((case when jsonb_typeof("data") = 'string' then ("data" #>> '{}')::jsonb else "data" end)->'data'->'object'->'payment_intent') = 'object' then ((case when jsonb_typeof("data") = 'string' then ("data" #>> '{}')::jsonb else "data" end)->'data'->'object'->'payment_intent')->>'id' else ((case when jsonb_typeof("data") = 'string' then ("data" #>> '{}')::jsonb else "data" end)->'data'->'object'->'payment_intent') #>> '{}' end)) WHERE "payment_webhooks"."event_type" in ('charge.succeeded', 'charge.updated');--> statement-breakpoint
CREATE INDEX "users_email_domain_created_idx" ON "users" USING btree (lower(split_part("email", '@', 2)),"created_at");