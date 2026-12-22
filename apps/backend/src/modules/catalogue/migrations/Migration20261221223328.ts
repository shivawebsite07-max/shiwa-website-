import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Catalogue tables (Tasks 3.2-3.6). Generated with `medusa db:generate catalogue`, then edited by hand: paise
 * columns are BIGINT, and the constraints, the listing index and the search tables at the end are plain SQL
 * (docs/adr/0008, 0011).
 */
export class Migration20261221223328 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "shop_collection" drop constraint if exists "shop_collection_handle_unique";`,
    )
    this.addSql(
      `alter table if exists "search_synonym" drop constraint if exists "search_synonym_label_unique";`,
    )
    this.addSql(
      `alter table if exists "catalogue_import_row" drop constraint if exists "catalogue_import_row_job_id_row_number_unique";`,
    )
    this.addSql(
      `create table if not exists "catalogue_import_job" ("id" text not null, "status" text check ("status" in ('uploaded', 'checking', 'ready', 'queued', 'running', 'done', 'failed', 'cancelled')) not null default 'uploaded', "file_name" text not null, "image_source" text check ("image_source" in ('zip', 'incoming', 'folder')) not null, "publish" boolean not null default false, "total" integer not null default 0, "processed" integer not null default 0, "attempts" integer not null default 0, "summary" jsonb null, "error" text null, "created_by" text null, "started_at" timestamptz null, "finished_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "catalogue_import_job_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_catalogue_import_job_deleted_at" ON "catalogue_import_job" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "catalogue_import_row" ("id" text not null, "job_id" text not null, "row_number" integer not null, "product_code" text null, "name" text null, "action" text check ("action" in ('create', 'update', 'unchanged', 'error')) not null, "result" text check ("result" in ('pending', 'created', 'updated', 'unchanged', 'failed', 'skipped')) not null, "errors" text[] not null, "warnings" text[] not null, "changes" text[] not null, "data" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "catalogue_import_row_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_catalogue_import_row_deleted_at" ON "catalogue_import_row" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_catalogue_import_row_job_id_row_number_unique" ON "catalogue_import_row" ("job_id", "row_number") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "price_history" ("id" text not null, "variant_id" text not null, "price_paise" bigint not null, "price_type" text check ("price_type" in ('base', 'sale')) not null, "price_list_id" text null, "valid_from" timestamptz not null, "valid_to" timestamptz null, "source" text check ("source" in ('admin', 'import', 'scheduled', 'system')) not null, "changed_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "price_history_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_price_history_deleted_at" ON "price_history" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "search_log" ("id" text not null, "query" text not null, "results_count" integer not null, "clicked_product_id" text null, "session_hash" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "search_log_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_search_log_deleted_at" ON "search_log" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "search_synonym" ("id" text not null, "label" text not null, "terms" text[] not null, "is_active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "search_synonym_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_search_synonym_label_unique" ON "search_synonym" ("label") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_search_synonym_deleted_at" ON "search_synonym" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "shop_collection" ("id" text not null, "handle" text not null, "name" text not null, "kind" text check ("kind" in ('occasion', 'style', 'price', 'smart')) not null, "rule" jsonb not null, "default_sort" text not null default 'featured', "rank" integer not null default 0, "is_active" boolean not null default true, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shop_collection_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shop_collection_handle_unique" ON "shop_collection" ("handle") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_shop_collection_deleted_at" ON "shop_collection" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written: price history ----
    this.addSql(`alter table "price_history"
      add constraint "price_history_not_negative" check (price_paise >= 0),
      add constraint "price_history_window" check (valid_to is null or valid_to >= valid_from),
      add constraint "price_history_sale_has_list" check ((price_type = 'sale') = (price_list_id is not null));`)
    // Only one current price per variant and type
    this.addSql(
      `create unique index "IDX_price_history_open" on "price_history" (variant_id, price_type) where valid_to is null;`,
    )
    this.addSql(
      `create index "IDX_price_history_variant_time" on "price_history" (variant_id, valid_from desc);`,
    )

    // ---- Hand-written: listing index (one row per product, one per variant), rebuilt by src/catalogue/indexer.ts ----
    this.addSql(`create table "catalogue_product" (
      product_id text primary key,
      product_code text not null unique,
      code_number text not null,
      handle text not null,
      name text not null,
      sales_channel_ids text[] not null,
      category_ids text[] not null,
      variant_group text,
      styles text[] not null,
      occasions text[] not null,
      finish text not null,
      stones text[] not null,
      colours text[] not null,
      country_code text not null,
      country_name text not null,
      anti_tarnish boolean not null,
      is_bestseller boolean not null,
      featured_rank integer,
      stock_buffer integer not null,
      made_to_order_days integer,
      images text[] not null,
      price_paise bigint not null check (price_paise >= 0),
      max_price_paise bigint not null,
      mrp_paise bigint not null check (mrp_paise > 0),
      prior_price_paise bigint,
      on_sale boolean not null,
      discount_bp integer not null,
      sales_count integer not null default 0,
      created_at timestamptz not null,
      indexed_at timestamptz not null default now()
    );`)
    this.addSql(`create table "catalogue_variant" (
      variant_id text primary key,
      product_id text not null references "catalogue_product" (product_id) on delete cascade,
      inventory_item_id text,
      sku text,
      size text not null,
      colour text,
      rank integer not null,
      manage_inventory boolean not null,
      price_paise bigint not null,
      mrp_paise bigint not null,
      prior_price_paise bigint,
      on_sale boolean not null
    );`)
    this.addSql(`create index "IDX_catalogue_variant_product" on "catalogue_variant" (product_id);`)
    this.addSql(
      `create index "IDX_catalogue_variant_inventory" on "catalogue_variant" (inventory_item_id);`,
    )
    this.addSql(`create index "IDX_catalogue_variant_size" on "catalogue_variant" (size);`)
    for (const column of [
      "sales_channel_ids",
      "category_ids",
      "styles",
      "occasions",
      "stones",
      "colours",
    ]) {
      this.addSql(
        `create index "IDX_catalogue_product_${column}" on "catalogue_product" using gin (${column});`,
      )
    }
    for (const column of [
      "code_number",
      "handle",
      "finish",
      "country_code",
      "price_paise",
      "discount_bp desc",
      "sales_count desc",
      "created_at desc",
      "featured_rank",
      "variant_group",
    ]) {
      this.addSql(
        `create index "IDX_catalogue_product_${column.split(" ")[0]}" on "catalogue_product" (${column});`,
      )
    }

    // ---- Hand-written: search (Task 3.6) ----
    // Bundled with the official Postgres image; Medusa's own search provider uses it too
    this.addSql(`create extension if not exists pg_trgm;`)
    this.addSql(`create table "search_document" (
      product_id text primary key references "catalogue_product" (product_id) on delete cascade,
      name text not null,
      document tsvector not null,
      fuzzy_text text not null
    );`)
    this.addSql(`create index "IDX_search_document_tsv" on "search_document" using gin (document);`)
    this.addSql(
      `create index "IDX_search_document_trgm" on "search_document" using gin (fuzzy_text gin_trgm_ops);`,
    )
    this.addSql(`create index "IDX_search_log_created" on "search_log" (created_at desc);`)
    this.addSql(`create index "IDX_search_log_query" on "search_log" (query);`)
    this.addSql(
      `create index "IDX_catalogue_import_row_code" on "catalogue_import_row" (product_code);`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `drop table if exists "search_document", "catalogue_variant", "catalogue_product" cascade;`,
    )
    this.addSql(`drop table if exists "catalogue_import_job" cascade;`)

    this.addSql(`drop table if exists "catalogue_import_row" cascade;`)

    this.addSql(`drop table if exists "price_history" cascade;`)

    this.addSql(`drop table if exists "search_log" cascade;`)

    this.addSql(`drop table if exists "search_synonym" cascade;`)

    this.addSql(`drop table if exists "shop_collection" cascade;`)
  }
}
