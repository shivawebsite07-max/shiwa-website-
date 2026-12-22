import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** India Post's pincode list (Task 4.4). Generated. */
export class Migration20261222213312 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "pincode_import" ("id" text not null, "file_name" text not null, "file_sha256" text not null, "offices" integer not null, "pincodes" integer not null, "skipped" integer not null, "is_sample" boolean not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "pincode_import_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_pincode_import_deleted_at" ON "pincode_import" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "pincode_office" ("id" text not null, "pincode" text not null, "office" text not null, "delivers" boolean not null, "district" text not null, "state" text not null, "state_gst_code" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "pincode_office_pkey" primary key ("id"), constraint pincode_office_pincode_format check (pincode ~ '^[1-9][0-9]{5}\$'), constraint pincode_office_state_code_format check (state_gst_code ~ '^[0-9]{2}\$'));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_pincode_office_deleted_at" ON "pincode_office" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_pincode_office_pincode" ON "pincode_office" ("pincode") WHERE deleted_at IS NULL;`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "pincode_import" cascade;`)

    this.addSql(`drop table if exists "pincode_office" cascade;`)
  }
}
