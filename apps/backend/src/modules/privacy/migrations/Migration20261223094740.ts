import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261223094740 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "consent_record" drop constraint if exists "consent_record_source_check";`,
    )

    this.addSql(
      `alter table if exists "consent_record" add constraint "consent_record_source_check" check("source" in ('checkout', 'account', 'banner', 'signup_form', 'email_link', 'deletion'));`,
    )

    this.addSql(
      `alter table if exists "erasure_request" add column if not exists "waiting_order_ids" jsonb not null default '[]';`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "consent_record" drop constraint if exists "consent_record_source_check";`,
    )

    this.addSql(
      `alter table if exists "consent_record" add constraint "consent_record_source_check" check("source" in ('checkout', 'account', 'banner', 'signup_form', 'deletion')) not valid;`,
    )

    this.addSql(
      `alter table if exists "erasure_request" drop column if exists "waiting_order_ids";`,
    )
  }
}
