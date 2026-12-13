import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";

export function createNowPaymentsTestDatabase(): {
  db: PgliteDatabase;
  setup: () => Promise<void>;
  close: () => Promise<void>;
} {
  const pg = new PGlite();
  return {
    db: drizzle(pg),
    async setup(): Promise<void> {
      await pg.exec(`
        CREATE TABLE users (
          id uuid PRIMARY KEY, is_banned boolean NOT NULL DEFAULT false
        );
        CREATE TABLE payment_transactions (
          id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
          user_id uuid, deleted_user_ref text, provider_session_id text, provider_payment_intent_id text,
          provider_invoice_id text UNIQUE, amount numeric(10, 2) NOT NULL,
          currency text NOT NULL, status text NOT NULL, provider text NOT NULL,
          mode text NOT NULL, metadata jsonb, failure_code text,
          failure_message text, created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now()
        );
        CREATE TABLE payment_invoices (
          id uuid DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid, deleted_user_ref text,
          company_id uuid, provider_invoice_id text NOT NULL, invoice_number text,
          invoice_sequence_number int, amount numeric(10, 2), currency text,
          status text, invoice_url text, invoice_pdf text, due_date timestamp,
          paid_at timestamp, callback_token text, notes text, journal_entry_id uuid,
          metadata jsonb, created_at timestamp, updated_at timestamp,
          partner_id uuid,
          payment_terms_id uuid
        );
        CREATE TABLE payment_webhooks (
          id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
          provider_event_id text NOT NULL UNIQUE, event_type text NOT NULL,
          processed boolean NOT NULL DEFAULT false, data jsonb NOT NULL,
          created_at timestamp NOT NULL DEFAULT now(), processed_at timestamp
        );
      `);
    },
    close: (): Promise<void> => pg.close(),
  };
}
