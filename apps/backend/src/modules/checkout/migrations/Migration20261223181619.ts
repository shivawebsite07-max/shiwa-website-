import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Gift wrap and shown prices of carts (Task 5.6). Generated; BIGINT and the end of up() by hand. */
export class Migration20261223181619 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "cart_shown_price" drop constraint if exists "cart_shown_price_line_id_unique";`,
    )
    this.addSql(
      `alter table if exists "cart_gift_wrap" drop constraint if exists "cart_gift_wrap_cart_id_unique";`,
    )
    this.addSql(
      `create table if not exists "cart_gift_wrap" ("id" text not null, "cart_id" text not null, "message" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cart_gift_wrap_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cart_gift_wrap_cart_id_unique" ON "cart_gift_wrap" ("cart_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cart_gift_wrap_deleted_at" ON "cart_gift_wrap" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "cart_shown_price" ("id" text not null, "cart_id" text not null, "line_id" text not null, "price_paise" bigint not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cart_shown_price_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cart_shown_price_cart_id" ON "cart_shown_price" ("cart_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cart_shown_price_line_id_unique" ON "cart_shown_price" ("line_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cart_shown_price_deleted_at" ON "cart_shown_price" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written constraints ----
    this.addSql(
      `alter table "cart_shown_price" add constraint "cart_shown_price_amount" check (price_paise >= 0);`,
    )
    this.addSql(
      `alter table "cart_gift_wrap" add constraint "cart_gift_wrap_message" check (char_length(message) between 1 and 200);`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "cart_gift_wrap" cascade;`)

    this.addSql(`drop table if exists "cart_shown_price" cascade;`)
  }
}
