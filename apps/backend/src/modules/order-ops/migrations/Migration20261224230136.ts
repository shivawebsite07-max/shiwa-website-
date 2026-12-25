import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261224230136 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "reconciliation_run" ("id" text not null, "kind" text check ("kind" in ('payments', 'payments_week', 'stock', 'shipments', 'refunds', 'cod_remittance', 'settlements')) not null, "status" text check ("status" in ('running', 'done', 'failed')) not null default 'running', "finished_at" timestamptz null, "checked" integer not null default 0, "fixed" integer not null default 0, "mismatches" integer not null default 0, "details" jsonb null, "error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "reconciliation_run_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_reconciliation_run_deleted_at" ON "reconciliation_run" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // One run of a kind at a time, whichever process starts it (ADR 0029)
    this.addSql(
      `create unique index "reconciliation_run_running" on "reconciliation_run" (kind) where status = 'running';`,
    )
    this.addSql(
      `create index "reconciliation_run_newest" on "reconciliation_run" (kind, created_at desc);`,
    )
    this.addSql(
      `alter table "reconciliation_run" add constraint "reconciliation_run_finished" check ((status = 'running') = (finished_at is null));`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "reconciliation_run" cascade;`)
  }
}
