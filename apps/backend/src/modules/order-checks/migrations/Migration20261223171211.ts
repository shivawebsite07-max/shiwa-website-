import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** COD blocks, refusals, signals for order checks and PANs (Task 5.4). Generated, then the end of up() was added by hand. */
export class Migration20261223171211 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "tax_identity" drop constraint if exists "tax_identity_cart_id_unique";`,
    )
    this.addSql(
      `alter table if exists "order_signal" drop constraint if exists "order_signal_cart_id_unique";`,
    )
    this.addSql(
      `alter table if exists "cod_refusal" drop constraint if exists "cod_refusal_order_id_unique";`,
    )
    this.addSql(
      `alter table if exists "blocked_pincode_attempt" drop constraint if exists "blocked_pincode_attempt_phone_hash_unique";`,
    )
    this.addSql(
      `create table if not exists "blocked_pincode_attempt" ("id" text not null, "phone_hash" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "blocked_pincode_attempt_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_blocked_pincode_attempt_phone_hash_unique" ON "blocked_pincode_attempt" ("phone_hash") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_blocked_pincode_attempt_deleted_at" ON "blocked_pincode_attempt" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "cod_block" ("id" text not null, "customer_id" text null, "phone_hash" text null, "label" text not null, "reason" text not null, "created_by" text not null, "lifted_at" timestamptz null, "lifted_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cod_block_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cod_block_deleted_at" ON "cod_block" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "cod_refusal" ("id" text not null, "order_id" text not null, "customer_id" text null, "phone_hash" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cod_refusal_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_cod_refusal_order_id_unique" ON "cod_refusal" ("order_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cod_refusal_customer_id" ON "cod_refusal" ("customer_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cod_refusal_phone_hash" ON "cod_refusal" ("phone_hash") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_cod_refusal_deleted_at" ON "cod_refusal" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "order_signal" ("id" text not null, "cart_id" text not null, "phone_hash" text null, "address_hash" text null, "network_hash" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_signal_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_order_signal_cart_id_unique" ON "order_signal" ("cart_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_signal_phone_hash" ON "order_signal" ("phone_hash") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_signal_address_hash" ON "order_signal" ("address_hash") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_signal_network_hash" ON "order_signal" ("network_hash") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_signal_deleted_at" ON "order_signal" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "tax_identity" ("id" text not null, "cart_id" text not null, "kind" text check ("kind" in ('pan', 'form97')) not null, "sealed" text null, "masked" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "tax_identity_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_identity_cart_id_unique" ON "tax_identity" ("cart_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_tax_identity_deleted_at" ON "tax_identity" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written constraints ----
    this.addSql(`alter table "tax_identity"
      add constraint "tax_identity_pan_is_sealed" check (
        (kind = 'pan') = (sealed is not null) and (kind = 'pan') = (masked is not null)),
      add constraint "tax_identity_masked" check (masked ~ '^[A-Z]{2}[*]{7}[A-Z]$');`)
    this.addSql(
      `create unique index "IDX_cod_block_active_customer" on "cod_block" (customer_id) where lifted_at is null and deleted_at is null;`,
    )
    this.addSql(
      `create unique index "IDX_cod_block_active_phone" on "cod_block" (phone_hash) where lifted_at is null and deleted_at is null;`,
    )
    this.addSql(`alter table "cod_block"
      add constraint "cod_block_one_subject" check (num_nonnulls(customer_id, phone_hash) = 1),
      add constraint "cod_block_lifted" check ((lifted_at is null) = (lifted_by is null)),
      add constraint "cod_block_masked" check (label like '%***%');`)
    this.addSql(
      `alter table "cod_block" add constraint "cod_block_only_hash" check (phone_hash ~ '^[0-9a-f]{64}$');`,
    )
    this.addSql(
      `alter table "cod_refusal" add constraint "cod_refusal_only_hash" check (phone_hash ~ '^[0-9a-f]{64}$');`,
    )
    this.addSql(
      `alter table "blocked_pincode_attempt" add constraint "blocked_pincode_attempt_only_hash" check (phone_hash ~ '^[0-9a-f]{64}$');`,
    )
    this.addSql(`alter table "order_signal" add constraint "order_signal_only_hashes" check (
      phone_hash ~ '^[0-9a-f]{64}$' and address_hash ~ '^[0-9a-f]{64}$' and network_hash ~ '^[0-9a-f]{64}$');`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "blocked_pincode_attempt" cascade;`)

    this.addSql(`drop table if exists "cod_block" cascade;`)

    this.addSql(`drop table if exists "cod_refusal" cascade;`)

    this.addSql(`drop table if exists "order_signal" cascade;`)

    this.addSql(`drop table if exists "tax_identity" cascade;`)
  }
}
