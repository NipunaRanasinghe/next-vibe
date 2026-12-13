CREATE TABLE "agent_usage_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"charge_key" text NOT NULL,
	"actor_id" uuid NOT NULL,
	"thread_id" uuid,
	"message_id" uuid,
	"feature" text NOT NULL,
	"model_id" text,
	"source" text NOT NULL,
	"reported_cost_usd" double precision,
	"estimated_cost_usd" double precision,
	"remote_credits" double precision,
	"list_value_usd" double precision,
	"entry" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_source_policies" (
	"source" text PRIMARY KEY NOT NULL,
	"pacing" jsonb NOT NULL,
	"override" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_user_source_grants" (
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"allowed" boolean NOT NULL,
	"weekly_value_budget_usd" double precision,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_user_source_grants_user_id_source_pk" PRIMARY KEY("user_id","source")
);
--> statement-breakpoint
CREATE TABLE "background_agent_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"instance_id" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"thread_id" uuid NOT NULL,
	"schedule_id" text,
	"job_id" uuid,
	"content" text NOT NULL,
	"attempt_id" uuid,
	"last_attempted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"consumed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "background_agent_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"instance_id" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"thread_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'status.pending' NOT NULL,
	"claim_id" uuid,
	"heartbeat_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"completed_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "background_agent_mains" (
	"instance_id" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"thread_id" uuid NOT NULL,
	"model" text NOT NULL,
	"skill" text NOT NULL,
	"instructions" text,
	CONSTRAINT "background_agent_mains_instance_id_owner_id_pk" PRIMARY KEY("instance_id","owner_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "background_agent_mains_scope_thread_idx" ON "background_agent_mains" USING btree ("instance_id","owner_id","thread_id");
--> statement-breakpoint
ALTER TABLE "agent_user_source_grants" ADD CONSTRAINT "agent_user_source_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "background_agent_deliveries" ADD CONSTRAINT "background_agent_deliveries_schedule_id_cron_tasks_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."cron_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "background_agent_deliveries" ADD CONSTRAINT "background_agent_deliveries_job_id_background_agent_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."background_agent_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "background_agent_deliveries" ADD CONSTRAINT "background_agent_deliveries_instance_id_owner_id_thread_id_background_agent_mains_instance_id_owner_id_thread_id_fk" FOREIGN KEY ("instance_id","owner_id","thread_id") REFERENCES "public"."background_agent_mains"("instance_id","owner_id","thread_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "background_agent_jobs" ADD CONSTRAINT "background_agent_jobs_instance_id_owner_id_thread_id_background_agent_mains_instance_id_owner_id_thread_id_fk" FOREIGN KEY ("instance_id","owner_id","thread_id") REFERENCES "public"."background_agent_mains"("instance_id","owner_id","thread_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "background_agent_mains" ADD CONSTRAINT "background_agent_mains_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "background_agent_mains" ADD CONSTRAINT "background_agent_mains_thread_id_chat_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."chat_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_usage_ledger_run_charge_unique" ON "agent_usage_ledger" USING btree ("run_id","charge_key");--> statement-breakpoint
CREATE INDEX "agent_usage_ledger_source_created_at_idx" ON "agent_usage_ledger" USING btree ("source","created_at");--> statement-breakpoint
CREATE INDEX "agent_usage_ledger_actor_source_created_at_idx" ON "agent_usage_ledger" USING btree ("actor_id","source","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "background_agent_deliveries_pending_schedule_idx" ON "background_agent_deliveries" USING btree ("instance_id","owner_id","thread_id","schedule_id") WHERE "background_agent_deliveries"."consumed_at" IS NULL AND "background_agent_deliveries"."schedule_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "background_agent_deliveries_job_idx" ON "background_agent_deliveries" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "background_agent_deliveries_poll_idx" ON "background_agent_deliveries" USING btree ("instance_id","created_at") WHERE "background_agent_deliveries"."consumed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "background_agent_jobs_poll_idx" ON "background_agent_jobs" USING btree ("instance_id","status","created_at");