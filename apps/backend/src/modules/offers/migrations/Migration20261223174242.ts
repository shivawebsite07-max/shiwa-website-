import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Coupons: their conditions, and the coupon of each cart (Task 5.5). Generated; BIGINT and the end of up() by hand. */
export class Migration20261223174242 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "coupon_terms" drop constraint if exists "coupon_terms_promotion_id_unique";`,
    )
    this.addSql(
      `alter table if exists "cart_coupon" drop constraint if exists "cart_coupon_cart_id_unique";`,
    )
    this.addSql(
      `create table if not exists "cart_coupon" ("id" text not null, "cart_id" text not null, "promotion_id" text not null, "held_until" timestamptz null, "customer_id" text null, "phone_hash" text null, "order_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cart_coupon_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cart_coupon_cart_id_unique" ON "cart_coupon" ("cart_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cart_coupon_promotion_id" ON "cart_coupon" ("promotion_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cart_coupon_customer_id" ON "cart_coupon" ("customer_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cart_coupon_phone_hash" ON "cart_coupon" ("phone_hash") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cart_coupon_deleted_at" ON "cart_coupon" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "coupon_terms" ("id" text not null, "promotion_id" text not null, "title" text not null, "active" boolean not null default true, "listed" boolean not null default false, "starts_at" timestamptz null, "ends_at" timestamptz null, "min_order_paise" bigint not null default 0, "first_order_only" boolean not null default false, "online_only" boolean not null default false, "per_customer_limit" integer null, "total_limit" integer null, "category_ids" text[] not null, "created_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "coupon_terms_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_coupon_terms_promotion_id_unique" ON "coupon_terms" ("promotion_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_coupon_terms_deleted_at" ON "coupon_terms" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written constraints ----
    this.addSql(`alter table "coupon_terms"
      add constraint "coupon_terms_amounts" check (min_order_paise >= 0 and per_customer_limit > 0 and total_limit > 0),
      add constraint "coupon_terms_dates" check (ends_at > starts_at);`)
    this.addSql(
      `alter table "cart_coupon" add constraint "cart_coupon_only_hash" check (phone_hash ~ '^[0-9a-f]{64}$');`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "cart_coupon" cascade;`)

    this.addSql(`drop table if exists "coupon_terms" cascade;`)
  }
}
