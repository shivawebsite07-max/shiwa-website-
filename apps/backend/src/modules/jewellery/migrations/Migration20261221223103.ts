import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Jewellery tables (Task 3.1, 3.2). Generated with `medusa db:generate jewellery`, then edited by hand: paise
 * columns are BIGINT, the product code stays reserved after deletion, and the CHECK constraints at the end
 * (CLAUDE.md rule 5: the database enforces the rules, not only the code).
 */
export class Migration20261221223103 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "jewellery_variant_details" drop constraint if exists "jewellery_variant_details_variant_id_unique";`,
    )
    this.addSql(
      `alter table if exists "jewellery_real_metal_details" drop constraint if exists "jewellery_real_metal_details_variant_id_unique";`,
    )
    this.addSql(
      `alter table if exists "jewellery_product_details" drop constraint if exists "jewellery_product_details_product_code_unique";`,
    )
    this.addSql(
      `alter table if exists "jewellery_product_details" drop constraint if exists "jewellery_product_details_product_id_unique";`,
    )
    this.addSql(
      `create table if not exists "jewellery_code_counter" ("prefix" text not null, "last_number" integer not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "jewellery_code_counter_pkey" primary key ("prefix"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_jewellery_code_counter_deleted_at" ON "jewellery_code_counter" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "jewellery_mrp_history" ("id" text not null, "variant_id" text not null, "mrp_paise" bigint not null, "valid_from" timestamptz not null, "valid_to" timestamptz null, "source" text not null, "changed_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "jewellery_mrp_history_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_jewellery_mrp_history_deleted_at" ON "jewellery_mrp_history" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "jewellery_product_details" ("id" text not null, "product_id" text not null, "product_code" text not null, "variant_group" text null, "styles" text[] not null, "occasions" text[] not null, "finish_plating" text not null, "base_metal" text not null, "stones" text[] not null, "colours" text[] not null, "set_contents" text not null, "net_quantity_text" text not null, "weight_dg" integer not null, "dimensions_text" text null, "closure" text null, "anti_tarnish" boolean not null default false, "country_of_origin_code" text not null, "country_of_origin_name" text not null, "maker_importer_name_address" text not null, "hsn" text not null default '7117', "gst_rate_bp" integer not null default 300, "disclosure_line" text not null default 'Gold-plated imitation jewellery. Not real gold.', "returnable" boolean not null default true, "made_to_order_days" integer null, "video_url" text null, "care_notes" text not null, "seo_title" text null, "seo_description" text null, "is_real_metal" boolean not null default false, "is_bestseller" boolean not null default false, "featured_rank" integer null, "stock_buffer" integer null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "jewellery_product_details_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_jewellery_product_details_product_id_unique" ON "jewellery_product_details" ("product_id") WHERE deleted_at IS NULL;`,
    )
    // Hand edit: not limited to live rows, so the code of a deleted product can never be used again
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_jewellery_product_details_product_code_unique" ON "jewellery_product_details" ("product_code");`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_jewellery_product_details_deleted_at" ON "jewellery_product_details" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "jewellery_real_metal_details" ("id" text not null, "variant_id" text not null, "huid" text null, "purity" text null, "gross_weight_mg" integer null, "net_weight_mg" integer null, "certificate_no" text null, "certificate_lab" text null, "metal_paise" bigint null, "making_paise" bigint null, "stone_paise" bigint null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "jewellery_real_metal_details_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_jewellery_real_metal_details_variant_id_unique" ON "jewellery_real_metal_details" ("variant_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_jewellery_real_metal_details_deleted_at" ON "jewellery_real_metal_details" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "jewellery_variant_details" ("id" text not null, "variant_id" text not null, "product_id" text not null, "code_suffix" text null, "size" text not null, "colour" text null, "mrp_paise" bigint not null, "weight_dg" integer null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "jewellery_variant_details_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_jewellery_variant_details_variant_id_unique" ON "jewellery_variant_details" ("variant_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_jewellery_variant_details_product_id" ON "jewellery_variant_details" ("product_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_jewellery_variant_details_deleted_at" ON "jewellery_variant_details" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written constraints ----
    this.addSql(`alter table "jewellery_product_details"
      add constraint "jewellery_product_code_format" check (product_code ~ '^SJ-(NS|KD|BG|CH|PD|MS|ER|RG|AC)-[0-9]{4}$' and product_code !~ '0000$'),
      add constraint "jewellery_weight_positive" check (weight_dg > 0),
      add constraint "jewellery_gst_rate_range" check (gst_rate_bp between 0 and 10000),
      add constraint "jewellery_hsn_format" check (hsn ~ '^[0-9]{4}([0-9]{2}){0,2}$'),
      add constraint "jewellery_country_code_format" check (country_of_origin_code ~ '^[A-Z]{2}$'),
      add constraint "jewellery_mto_days_range" check (made_to_order_days between 1 and 60),
      add constraint "jewellery_mto_not_returnable" check (made_to_order_days is null or not returnable),
      add constraint "jewellery_stock_buffer_range" check (stock_buffer between 0 and 100),
      add constraint "jewellery_text_present" check (btrim(set_contents) <> '' and btrim(net_quantity_text) <> '' and btrim(base_metal) <> '' and btrim(maker_importer_name_address) <> '' and btrim(disclosure_line) <> '');`)
    this.addSql(`alter table "jewellery_variant_details"
      add constraint "jewellery_mrp_positive" check (mrp_paise > 0),
      add constraint "jewellery_variant_weight_positive" check (weight_dg > 0);`)
    this.addSql(`alter table "jewellery_mrp_history"
      add constraint "jewellery_mrp_history_positive" check (mrp_paise > 0),
      add constraint "jewellery_mrp_history_window" check (valid_to is null or valid_to >= valid_from);`)
    this.addSql(
      `create unique index "IDX_jewellery_mrp_history_open" on "jewellery_mrp_history" (variant_id) where valid_to is null;`,
    )
    this.addSql(
      `create index "IDX_jewellery_mrp_history_variant" on "jewellery_mrp_history" (variant_id, valid_from desc);`,
    )
    this.addSql(
      `create index "IDX_jewellery_product_variant_group" on "jewellery_product_details" (variant_group) where variant_group is not null;`,
    )
    this.addSql(`alter table "jewellery_real_metal_details"
      add constraint "jewellery_real_metal_positive" check (coalesce(gross_weight_mg, 1) > 0 and coalesce(net_weight_mg, 1) > 0 and coalesce(metal_paise, 0) >= 0 and coalesce(making_paise, 0) >= 0 and coalesce(stone_paise, 0) >= 0),
      add constraint "jewellery_huid_format" check (huid ~ '^[A-Z0-9]{6}$');`)
    this.addSql(`alter table "jewellery_code_counter"
      add constraint "jewellery_code_counter_range" check (last_number between 0 and 9999);`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "jewellery_code_counter" cascade;`)

    this.addSql(`drop table if exists "jewellery_mrp_history" cascade;`)

    this.addSql(`drop table if exists "jewellery_product_details" cascade;`)

    this.addSql(`drop table if exists "jewellery_real_metal_details" cascade;`)

    this.addSql(`drop table if exists "jewellery_variant_details" cascade;`)
  }
}
