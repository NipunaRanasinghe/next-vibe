ALTER TABLE "public_cap_events" ALTER COLUMN "cost" SET DATA TYPE numeric(16, 6);--> statement-breakpoint
ALTER TABLE "public_cap_events" ALTER COLUMN "spend_today" SET DATA TYPE numeric(16, 6);--> statement-breakpoint
ALTER TABLE "public_cap_events" ALTER COLUMN "cap_amount" SET DATA TYPE numeric(16, 6);--> statement-breakpoint
ALTER TABLE "public_cap_reservations" ALTER COLUMN "amount" SET DATA TYPE numeric(16, 6);--> statement-breakpoint
ALTER TABLE "public_cap_spenders" ALTER COLUMN "spend" SET DATA TYPE numeric(16, 6);--> statement-breakpoint
ALTER TABLE "public_free_tier_daily_cap" ALTER COLUMN "spend_today" SET DATA TYPE numeric(16, 6);--> statement-breakpoint
ALTER TABLE "public_free_tier_daily_cap" ALTER COLUMN "cap_amount" SET DATA TYPE numeric(16, 6);--> statement-breakpoint
ALTER TABLE "public_free_tier_daily_cap" ALTER COLUMN "per_lead_cap" SET DATA TYPE numeric(16, 6);--> statement-breakpoint
ALTER TABLE "public_free_tier_daily_cap" ALTER COLUMN "per_ip_cap" SET DATA TYPE numeric(16, 6);
