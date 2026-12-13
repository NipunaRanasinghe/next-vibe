CREATE TABLE "credit_native_wallet_runs" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"thread_id" uuid NOT NULL,
	"actor_id" text NOT NULL,
	"model_id" text NOT NULL,
	"hold_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"requested" numeric(16, 6),
	"deducted" numeric(16, 6),
	"settled_at" timestamp with time zone
);
