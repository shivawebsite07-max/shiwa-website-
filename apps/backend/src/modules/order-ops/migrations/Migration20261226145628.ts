import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Corrections after the second audit of Phases 1 to 5 (docs/adr/0033): "paid_coupon_used", for the money of a payment whose coupon was used
 * elsewhere in the meantime. Going back says "not valid": rows that already have the new word stay, because these tables are never deleted from.
 */
export class Migration20261226145628 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "checkout_exception" drop constraint if exists "checkout_exception_type_check";`,
    )

    this.addSql(
      `alter table if exists "refund_request" drop constraint if exists "refund_request_reason_check";`,
    )

    this.addSql(
      `alter table if exists "checkout_exception" add constraint "checkout_exception_type_check" check("type" in ('duplicate_payment', 'paid_but_sold', 'paid_too_late', 'paid_coupon_used', 'payment_mismatch', 'unknown_payment', 'order_total_differs'));`,
    )

    this.addSql(
      `alter table if exists "refund_request" add constraint "refund_request_reason_check" check("reason" in ('duplicate_payment', 'paid_but_sold', 'paid_too_late', 'paid_coupon_used', 'order_cancelled'));`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "checkout_exception" drop constraint if exists "checkout_exception_type_check";`,
    )

    this.addSql(
      `alter table if exists "refund_request" drop constraint if exists "refund_request_reason_check";`,
    )

    this.addSql(
      `alter table if exists "checkout_exception" add constraint "checkout_exception_type_check" check("type" in ('duplicate_payment', 'paid_but_sold', 'paid_too_late', 'payment_mismatch', 'unknown_payment', 'order_total_differs')) not valid;`,
    )

    this.addSql(
      `alter table if exists "refund_request" add constraint "refund_request_reason_check" check("reason" in ('duplicate_payment', 'paid_but_sold', 'paid_too_late', 'order_cancelled')) not valid;`,
    )
  }
}
