import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Corrections after the review of Phase 6 (docs/adr/0032): the answer "too_late" for a payment that was started after its order was closed,
 * and an index for the job that closes unpaid orders every minute.
 */
export class Migration20261225164357 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "gateway_payment" drop constraint if exists "gateway_payment_outcome_check";`,
    )

    this.addSql(
      `alter table if exists "gateway_payment" add constraint "gateway_payment_outcome_check" check("outcome" in ('accepted', 'duplicate', 'sold_out', 'too_late', 'mismatch', 'unknown'));`,
    )

    // ---- Hand-written ----
    this.addSql(`drop index if exists "gateway_payment_to_tell";`)
    this.addSql(
      `create index "gateway_payment_to_tell" on "gateway_payment" (updated_at) where announced_at is null and outcome in ('duplicate', 'sold_out', 'too_late');`,
    )
    this.addSql(
      `create index "checkout_hold_to_close" on "checkout_hold" (expires_at) where status = 'expired';`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "checkout_hold_to_close";`)
    this.addSql(`drop index if exists "gateway_payment_to_tell";`)
    this.addSql(
      `create index "gateway_payment_to_tell" on "gateway_payment" (updated_at) where announced_at is null and outcome in ('duplicate', 'sold_out');`,
    )
    this.addSql(
      `alter table if exists "gateway_payment" drop constraint if exists "gateway_payment_outcome_check";`,
    )

    this.addSql(
      `alter table if exists "gateway_payment" add constraint "gateway_payment_outcome_check" check("outcome" in ('accepted', 'duplicate', 'sold_out', 'mismatch', 'unknown')) not valid;`,
    )
  }
}
