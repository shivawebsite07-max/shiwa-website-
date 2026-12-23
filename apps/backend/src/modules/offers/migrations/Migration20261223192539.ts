import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** What a personal coupon was given for: unique, so never two for the same payment (T32). Generated. */
export class Migration20261223192539 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "coupon_terms" drop constraint if exists "coupon_terms_given_for_unique";`,
    )
    this.addSql(
      `alter table if exists "coupon_terms" add column if not exists "given_for" text null;`,
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_coupon_terms_given_for_unique" ON "coupon_terms" ("given_for") WHERE deleted_at IS NULL;`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_coupon_terms_given_for_unique";`)
    this.addSql(`alter table if exists "coupon_terms" drop column if exists "given_for";`)
  }
}
