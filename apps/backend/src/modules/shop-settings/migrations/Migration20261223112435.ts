import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261223112435 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "shop_setting_change" add column if not exists "previous" jsonb null;`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "shop_setting_change" drop column if exists "previous";`)
  }
}
