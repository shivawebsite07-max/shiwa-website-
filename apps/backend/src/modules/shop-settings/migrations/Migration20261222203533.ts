import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Shop settings, one row per change (Task 4.2). Generated, then the end was added by hand. */
export class Migration20261222203533 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "shop_setting_change" ("id" text not null, "position" serial, "key" text not null, "value" jsonb not null, "changed_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shop_setting_change_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_shop_setting_change_deleted_at" ON "shop_setting_change" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written ----
    this.addSql(
      `create index "IDX_shop_setting_change_key" on "shop_setting_change" (key, position desc);`,
    )
    // Rows are only added, so it always shows who changed what
    this
      .addSql(`create or replace function shop_setting_change_is_final() returns trigger language plpgsql as $$
      begin raise exception 'shop_setting_change rows can not be changed or deleted'; end $$;`)
    this
      .addSql(`create trigger shop_setting_change_is_final before update or delete on "shop_setting_change"
      for each row execute function shop_setting_change_is_final();`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shop_setting_change" cascade;`)
    this.addSql(`drop function if exists shop_setting_change_is_final();`)
  }
}
