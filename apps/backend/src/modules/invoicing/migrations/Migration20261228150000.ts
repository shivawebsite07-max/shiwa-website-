import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** The PDFs of invoices and credit notes, and the monthly email to the accountant (Task 8.2; ADR 0041). Generated, with the limits at the end by hand. */
export class Migration20261228150000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "gst_month_mail" ("id" text not null, "month" text not null, "tries" integer not null default 1, "next_try_at" timestamptz not null, "sent_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "gst_month_mail_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_gst_month_mail_month_unique" ON "gst_month_mail" ("month") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_gst_month_mail_deleted_at" ON "gst_month_mail" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "tax_document_file" ("id" text not null, "kind" text check ("kind" in ('invoice', 'credit_note')) not null, "document_id" text not null, "order_id" text not null, "object_key" text not null, "tries" integer not null default 1, "next_try_at" timestamptz not null, "made_at" timestamptz null, "announced_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "tax_document_file_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_document_file_document_id_unique" ON "tax_document_file" ("document_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_tax_document_file_object_key_unique" ON "tax_document_file" ("object_key") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_tax_document_file_deleted_at" ON "tax_document_file" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `alter table "tax_document_file" add constraint "tax_document_file_announced" check (announced_at is null or made_at is not null);`,
    )
    this.addSql(
      `alter table "gst_month_mail" add constraint "gst_month_mail_month" check (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$');`,
    )
    // Looked for on every order page
    this.addSql(
      `create index if not exists "tax_document_file_order" on "tax_document_file" (order_id);`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "gst_month_mail" cascade;`)

    this.addSql(`drop table if exists "tax_document_file" cascade;`)
  }
}
