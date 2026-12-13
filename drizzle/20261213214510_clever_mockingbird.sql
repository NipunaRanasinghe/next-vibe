CREATE TABLE "payment_protective_refund_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"deleted_user_ref" text,
	"actor_user_id" uuid,
	"deleted_actor_user_ref" text,
	"scope" text NOT NULL,
	"trigger" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"mail_claimed_at" timestamp with time zone,
	"mail_sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "payment_protective_refund_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"user_id" uuid,
	"deleted_user_ref" text,
	"provider" text NOT NULL,
	"provider_subscription_id" text,
	"local_subscription_id" uuid,
	"current_period_start" timestamp with time zone,
	"membership_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"idempotency_key" uuid DEFAULT gen_random_uuid() NOT NULL,
	CONSTRAINT "payment_protective_refund_memberships_case_key" UNIQUE("case_id","membership_key"),
	CONSTRAINT "payment_protective_refund_memberships_identity_check" CHECK ("payment_protective_refund_memberships"."provider_subscription_id" IS NOT NULL OR ("payment_protective_refund_memberships"."local_subscription_id" IS NOT NULL AND "payment_protective_refund_memberships"."current_period_start" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "payment_protective_refund_payments" (
	"payment_transaction_id" uuid PRIMARY KEY NOT NULL,
	"case_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"idempotency_key" uuid DEFAULT gen_random_uuid() NOT NULL,
	"provider_subscription_id" text,
	"dispatch_started_at" timestamp with time zone,
	"confirmed_amount_minor" bigint,
	"confirmed_currency" text,
	"receipts" jsonb
);
--> statement-breakpoint
ALTER TABLE "payment_protective_refund_cases" ADD CONSTRAINT "payment_protective_refund_cases_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_protective_refund_cases" ADD CONSTRAINT "payment_protective_refund_cases_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_protective_refund_memberships" ADD CONSTRAINT "payment_protective_refund_memberships_case_id_payment_protective_refund_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."payment_protective_refund_cases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_protective_refund_memberships" ADD CONSTRAINT "payment_protective_refund_memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_protective_refund_payments" ADD CONSTRAINT "payment_protective_refund_payments_payment_transaction_id_payment_transactions_id_fk" FOREIGN KEY ("payment_transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_protective_refund_payments" ADD CONSTRAINT "payment_protective_refund_payments_case_id_payment_protective_refund_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."payment_protective_refund_cases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_protective_refund_cases_owner_idx" ON "payment_protective_refund_cases" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_protective_refund_cases_actor_idx" ON "payment_protective_refund_cases" USING btree ("actor_user_id");--> statement-breakpoint
CREATE INDEX "payment_protective_refund_cases_deleted_idx" ON "payment_protective_refund_cases" USING btree ("deleted_user_ref");--> statement-breakpoint
CREATE INDEX "payment_protective_refund_memberships_provider_idx" ON "payment_protective_refund_memberships" USING btree ("user_id","provider","provider_subscription_id");--> statement-breakpoint
CREATE INDEX "payment_protective_refund_memberships_local_idx" ON "payment_protective_refund_memberships" USING btree ("user_id","local_subscription_id","current_period_start");--> statement-breakpoint
CREATE INDEX "payment_protective_refund_payments_case_idx" ON "payment_protective_refund_payments" USING btree ("case_id");