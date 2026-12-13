CREATE TABLE "card_payment_block_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"deleted_user_ref" text,
	"actor_user_id" uuid,
	"deleted_actor_user_ref" text,
	"blocked" boolean NOT NULL,
	"reason" text NOT NULL,
	"source_id" uuid,
	"decided_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "card_payment_block_decisions_source_id_unique" UNIQUE("source_id")
);
--> statement-breakpoint
CREATE TABLE "payment_card_identities" (
	"payment_transaction_id" uuid NOT NULL,
	"identity_key" text NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_card_identities_payment_transaction_id_identity_key_pk" PRIMARY KEY("payment_transaction_id","identity_key")
);
--> statement-breakpoint
ALTER TABLE "card_payment_block_decisions" ADD CONSTRAINT "card_payment_block_decisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_payment_block_decisions" ADD CONSTRAINT "card_payment_block_decisions_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_card_identities" ADD CONSTRAINT "payment_card_identities_payment_transaction_id_payment_transactions_id_fk" FOREIGN KEY ("payment_transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "card_payment_block_decisions_user_idx" ON "card_payment_block_decisions" USING btree ("user_id","decided_at" DESC NULLS LAST,"blocked" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "card_payment_block_decisions_deleted_user_idx" ON "card_payment_block_decisions" USING btree ("deleted_user_ref","decided_at" DESC NULLS LAST,"blocked" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "card_payment_block_decisions_actor_idx" ON "card_payment_block_decisions" USING btree ("actor_user_id");--> statement-breakpoint
CREATE INDEX "payment_card_identities_key_idx" ON "payment_card_identities" USING btree ("identity_key");