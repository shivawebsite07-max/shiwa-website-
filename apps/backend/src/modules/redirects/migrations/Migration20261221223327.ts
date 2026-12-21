import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Redirects and current addresses (Task 3.2). Generated, then the constraints at the end were added by hand. */
export class Migration20261221223327 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "shop_url_path" drop constraint if exists "shop_url_path_entity_type_entity_id_unique";`,
    )
    this.addSql(
      `alter table if exists "shop_redirect" drop constraint if exists "shop_redirect_from_path_unique";`,
    )
    this.addSql(
      `create table if not exists "shop_redirect" ("id" text not null, "from_path" text not null, "to_path" text not null, "status" integer not null default 301, "created_by" text not null default 'system', "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shop_redirect_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shop_redirect_from_path_unique" ON "shop_redirect" ("from_path") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_shop_redirect_to_path" ON "shop_redirect" ("to_path") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_shop_redirect_deleted_at" ON "shop_redirect" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "shop_url_path" ("id" text not null, "entity_type" text check ("entity_type" in ('product', 'category')) not null, "entity_id" text not null, "path" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "shop_url_path_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_shop_url_path_deleted_at" ON "shop_url_path" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_shop_url_path_entity_type_entity_id_unique" ON "shop_url_path" ("entity_type", "entity_id") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written constraints ----
    this.addSql(
      `create unique index "IDX_shop_url_path_path_unique" on "shop_url_path" (path) where deleted_at is null;`,
    )
    this.addSql(`alter table "shop_redirect"
      add constraint "shop_redirect_no_self_loop" check (from_path <> to_path),
      add constraint "shop_redirect_status" check (status = 301),
      add constraint "shop_redirect_local_paths" check (from_path ~ '^/' and from_path !~ '^//' and to_path ~ '^/' and to_path !~ '^//');`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "shop_redirect" cascade;`)

    this.addSql(`drop table if exists "shop_url_path" cascade;`)
  }
}
