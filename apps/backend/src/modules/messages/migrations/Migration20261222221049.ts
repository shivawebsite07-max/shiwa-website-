import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261222221049 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "message_log" add column if not exists "receiver_hash" text null;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_message_log_receiver_hash" ON "message_log" ("receiver_hash") WHERE deleted_at IS NULL;`,
    )

    // Hand-written: after a deletion the masked receiver goes too (Task 4.5)
    this.addSql(`alter table "message_log"
      drop constraint "message_log_to_is_masked",
      add constraint "message_log_to_is_masked" check (
        to_masked = 'erased'
        or (channel = 'whatsapp' and to_masked ~ '^[0-9]{2}[*]{6}[0-9]{2}$')
        or (channel = 'email' and to_masked ~ '^[^@]{1,2}[*]{3}@[^@]+$')),
      add constraint "message_log_receiver_is_hash" check (receiver_hash ~ '^[0-9a-f]{64}$');`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table "message_log"
      drop constraint "message_log_receiver_is_hash",
      drop constraint "message_log_to_is_masked",
      add constraint "message_log_to_is_masked" check (
        (channel = 'whatsapp' and to_masked ~ '^[0-9]{2}[*]{6}[0-9]{2}$')
        or (channel = 'email' and to_masked ~ '^[^@]{1,2}[*]{3}@[^@]+$')) not valid;`)
    this.addSql(`drop index if exists "IDX_message_log_receiver_hash";`)
    this.addSql(`alter table if exists "message_log" drop column if exists "receiver_hash";`)
  }
}
