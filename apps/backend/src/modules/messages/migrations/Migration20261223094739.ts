import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261223094739 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "message_log" add column if not exists "order_id" text null;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_message_log_order_id" ON "message_log" ("order_id") WHERE deleted_at IS NULL;`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_message_log_order_id";`)
    this.addSql(`alter table if exists "message_log" drop column if exists "order_id";`)
  }
}
