ALTER TABLE "public_cap_alert_state" ADD COLUMN "cap_amount" numeric(16, 6) DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "public_cap_alert_state" DROP CONSTRAINT IF EXISTS "public_cap_alert_state_pkey";--> statement-breakpoint
ALTER TABLE "public_cap_alert_state" ADD CONSTRAINT "public_cap_alert_state_threshold_utc_day_cap_amount_pk" PRIMARY KEY("threshold","utc_day","cap_amount");
