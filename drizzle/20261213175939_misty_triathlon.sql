CREATE TABLE "payment_risk_id_check_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"actor_id" uuid,
	"required" boolean NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "payment_risk_id_check_events" ADD CONSTRAINT "payment_risk_id_check_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_risk_id_check_events" ADD CONSTRAINT "payment_risk_id_check_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_risk_id_check_account_time_idx" ON "payment_risk_id_check_events" USING btree ("user_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);