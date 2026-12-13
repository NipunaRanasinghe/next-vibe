ALTER TABLE "credit_wallets" DROP CONSTRAINT "credit_wallets_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "credit_wallets" DROP CONSTRAINT "credit_wallets_lead_id_leads_id_fk";
--> statement-breakpoint
ALTER TABLE "payment_risk_appeals" DROP CONSTRAINT "payment_risk_appeals_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "subscriptions" DROP CONSTRAINT "subscriptions_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "credit_grant_audit" ALTER COLUMN "target_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_risk_appeals" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_grant_audit" ADD COLUMN "deleted_target_user_ref" text;--> statement-breakpoint
ALTER TABLE "credit_grant_audit" ADD COLUMN "deleted_actor_user_ref" text;--> statement-breakpoint
ALTER TABLE "credit_wallets" ADD COLUMN "deleted_user_ref" text;--> statement-breakpoint
ALTER TABLE "credit_native_wallet_runs" ADD COLUMN "usage_attribution" jsonb;--> statement-breakpoint
ALTER TABLE "payment_disputes" ADD COLUMN "deleted_user_ref" text;--> statement-breakpoint
ALTER TABLE "payment_invoices" ADD COLUMN "deleted_user_ref" text;--> statement-breakpoint
ALTER TABLE "payment_refunds" ADD COLUMN "deleted_user_ref" text;--> statement-breakpoint
ALTER TABLE "payment_transactions" ADD COLUMN "deleted_user_ref" text;--> statement-breakpoint
ALTER TABLE "payment_risk_appeals" ADD COLUMN "deleted_user_ref" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "deleted_user_ref" text;--> statement-breakpoint
ALTER TABLE "credit_wallets" ADD CONSTRAINT "credit_wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_wallets" ADD CONSTRAINT "credit_wallets_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_risk_appeals" ADD CONSTRAINT "payment_risk_appeals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_wallet_deleted_user" ON "credit_wallets" USING btree ("deleted_user_ref");--> statement-breakpoint
CREATE INDEX "payment_transactions_deleted_user_idx" ON "payment_transactions" USING btree ("deleted_user_ref");--> statement-breakpoint
CREATE INDEX "subscriptions_deleted_user_idx" ON "subscriptions" USING btree ("deleted_user_ref");