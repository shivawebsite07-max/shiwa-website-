import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Message log (Task 4.1). Generated, then the constraints at the end were added by hand. */
export class Migration20261222201600 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "message_log" drop constraint if exists "message_log_idempotency_key_unique";`,
    )
    this.addSql(
      `create table if not exists "message_log" ("id" text not null, "event" text not null, "channel" text check ("channel" in ('email', 'whatsapp')) not null, "template" text not null, "language" text not null, "to_masked" text not null, "idempotency_key" text not null, "status" text check ("status" in ('queued', 'sending', 'retrying', 'sent', 'failed', 'unknown')) not null default 'queued', "error" text null, "attempts" integer not null default 0, "provider" text null, "provider_message_id" text null, "expires_at" timestamptz null, "sent_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "message_log_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_message_log_idempotency_key_unique" ON "message_log" ("idempotency_key") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_message_log_status" ON "message_log" ("status") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_message_log_deleted_at" ON "message_log" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written constraints ----
    // The receiver can only be saved masked: 98******10 or pr***@example.com (rule 10)
    this.addSql(`alter table "message_log"
      add constraint "message_log_to_is_masked" check (
        (channel = 'whatsapp' and to_masked ~ '^[0-9]{2}[*]{6}[0-9]{2}$')
        or (channel = 'email' and to_masked ~ '^[^@]{1,2}[*]{3}@[^@]+$')),
      add constraint "message_log_error_is_a_word" check (error ~ '^[a-z_]{1,40}$'),
      add constraint "message_log_attempts" check (attempts >= 0),
      add constraint "message_log_sent" check (
        status <> 'sent' or (sent_at is not null and provider is not null and provider_message_id is not null));`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "message_log" cascade;`)
  }
}
