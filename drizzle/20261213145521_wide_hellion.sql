CREATE TABLE "ai_run_names" (
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"thread_id" uuid NOT NULL,
	CONSTRAINT "ai_run_names_owner_id_name_pk" PRIMARY KEY("owner_id","name"),
	CONSTRAINT "ai_run_name_thread_unique" UNIQUE("thread_id")
);
--> statement-breakpoint
ALTER TABLE "ai_run_names" ADD CONSTRAINT "ai_run_names_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_run_names" ADD CONSTRAINT "ai_run_names_thread_id_chat_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."chat_threads"("id") ON DELETE cascade ON UPDATE no action;