import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261223094738 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "former_contact" drop constraint if exists "former_contact_customer_id_channel_contact_unique";`,
    )
    this.addSql(
      `create table if not exists "former_contact" ("id" text not null, "customer_id" text not null, "channel" text check ("channel" in ('email', 'whatsapp')) not null, "contact" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "former_contact_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_former_contact_deleted_at" ON "former_contact" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_former_contact_customer_id_channel_contact_unique" ON "former_contact" ("customer_id", "channel", "contact") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `alter table if exists "login_code" drop constraint if exists "login_code_purpose_check";`,
    )

    this.addSql(
      `alter table if exists "login_code" add constraint "login_code_purpose_check" check("purpose" in ('login', 'confirm_change', 'add_contact', 'order_details', 'delete_account', 'confirm_marketing'));`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "former_contact" cascade;`)
    // Codes live 5 minutes, so the ones the older version doesn't know can go
    this.addSql(
      `delete from "login_code" where "purpose" in ('confirm_change', 'confirm_marketing');`,
    )

    this.addSql(
      `alter table if exists "login_code" drop constraint if exists "login_code_purpose_check";`,
    )

    this.addSql(
      `alter table if exists "login_code" add constraint "login_code_purpose_check" check("purpose" in ('login', 'add_contact', 'order_details', 'delete_account'));`,
    )
  }
}
