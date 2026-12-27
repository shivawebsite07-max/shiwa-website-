import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const KINDS =
  "'payments', 'payments_week', 'stock', 'shipments', 'refunds', 'cod_remittance', 'settlements'"
const EXCEPTIONS = `'duplicate_payment', 'paid_but_sold', 'paid_too_late', 'paid_coupon_used', 'payment_mismatch', 'unknown_payment', 'order_total_differs',
  'refund_without_request', 'paid_credit_used'`

/** Disputes and Razorpay's payouts (Task 7.5; PRD §10, §11; ADR 0038). Money that a bank disputes can't be given back a second time. */
export class Migration20261227210000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "payment_dispute" ("id" text not null, "dispute_id" text not null, "payment_id" text not null, "order_id" text null, "amount_paise" bigint not null, "currency" text not null, "phase" text not null, "reason_code" text null, "reason" text null, "status" text check ("status" in ('open', 'under_review', 'won', 'lost', 'closed')) not null, "respond_by" timestamptz null, "opened_at" timestamptz not null, "held_paise" bigint not null default 0, "deducted_paise" bigint not null default 0, "told_status" text null, "ended_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payment_dispute_pkey" primary key ("id"));`,
    )
    this.addSql(
      `create table if not exists "settlement_item" ("id" text not null, "entity_id" text not null, "type" text not null, "settlement_id" text not null, "utr" text null, "settled_at" timestamptz not null, "payment_id" text null, "dispute_id" text null, "amount_paise" bigint not null, "credit_paise" bigint not null, "debit_paise" bigint not null, "fee_paise" bigint not null, "fee_gst_paise" bigint not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "settlement_item_pkey" primary key ("id"));`,
    )
    for (const table of ["payment_dispute", "settlement_item"]) {
      this.addSql(
        `CREATE INDEX IF NOT EXISTS "IDX_${table}_deleted_at" ON "${table}" ("deleted_at") WHERE deleted_at IS NULL;`,
      )
    }
    this.addSql(`create unique index "payment_dispute_once" on "payment_dispute" ("dispute_id");`)
    this.addSql(`create index "payment_dispute_payment" on "payment_dispute" ("payment_id");`)
    this.addSql(`create index "payment_dispute_order" on "payment_dispute" ("order_id");`)
    this.addSql(`create unique index "settlement_item_once" on "settlement_item" ("entity_id");`)
    this.addSql(
      `create index "settlement_item_dispute" on "settlement_item" ("dispute_id") where dispute_id is not null;`,
    )

    this
      .addSql(`alter table "payment_dispute" add constraint "payment_dispute_amounts" check (amount_paise > 0
      and held_paise between 0 and amount_paise and deducted_paise >= 0);`)
    this
      .addSql(`alter table "settlement_item" add constraint "settlement_item_amounts" check (amount_paise >= 0 and credit_paise >= 0
      and debit_paise >= 0 and fee_paise >= 0 and fee_gst_paise between 0 and fee_paise);`)
    this
      .addSql(`create or replace function payment_dispute_rules() returns trigger language plpgsql as $$
      begin
        if tg_op <> 'UPDATE' then raise exception 'payment_dispute rows can not be deleted'; end if;
        if (new.id, new.dispute_id, new.payment_id, new.order_id, new.currency, new.created_at)
          is distinct from (old.id, old.dispute_id, old.payment_id, old.order_id, old.currency, old.created_at)
          then raise exception 'what a payment_dispute is about can not be changed'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger "payment_dispute_rules" before update or delete on "payment_dispute" for each row execute function payment_dispute_rules();`,
    )
    this
      .addSql(`create or replace function settlement_item_rules() returns trigger language plpgsql as $$
      begin
        raise exception 'settlement_item rows can not be changed or deleted';
      end $$;`)
    this.addSql(
      `create trigger "settlement_item_rules" before update or delete on "settlement_item" for each row execute function settlement_item_rules();`,
    )
    this.addSql(
      `create trigger "settlement_item_not_emptied" before truncate on "settlement_item" for each statement execute function settlement_item_rules();`,
    )

    // What a bank disputes is set aside like a refund that is on its way: the same money never goes back twice
    this.addSql(
      `alter table "payment_balance" add column if not exists "disputed_paise" bigint not null default 0;`,
    )
    this
      .addSql(`alter table "payment_balance" drop constraint if exists "payment_balance_amounts", drop constraint if exists "payment_balance_not_more",
      add constraint "payment_balance_amounts" check (captured_paise > 0 and refund_pending_paise >= 0 and refunded_paise >= 0 and credited_paise >= 0
        and disputed_paise >= 0),
      add constraint "payment_balance_not_more" check (refund_pending_paise + refunded_paise + credited_paise + disputed_paise <= captured_paise);`)

    this.addSql(
      `alter table "reconciliation_run" drop constraint if exists "reconciliation_run_kind_check", add constraint "reconciliation_run_kind_check" check ("kind" in (${KINDS}, 'disputes'));`,
    )
    this
      .addSql(`alter table "checkout_exception" drop constraint if exists "checkout_exception_type_check",
      add constraint "checkout_exception_type_check" check ("type" in (${EXCEPTIONS}, 'settlement_unknown', 'settlement_differs', 'settlement_correction', 'payment_not_settled'));`)
  }

  /** Rows of the new kinds stay */
  override async down(): Promise<void> {
    this
      .addSql(`alter table "checkout_exception" drop constraint if exists "checkout_exception_type_check",
      add constraint "checkout_exception_type_check" check ("type" in (${EXCEPTIONS})) not valid;`)
    this.addSql(
      `alter table "reconciliation_run" drop constraint if exists "reconciliation_run_kind_check", add constraint "reconciliation_run_kind_check" check ("kind" in (${KINDS})) not valid;`,
    )
    this
      .addSql(`alter table "payment_balance" drop constraint if exists "payment_balance_amounts", drop constraint if exists "payment_balance_not_more",
      add constraint "payment_balance_amounts" check (captured_paise > 0 and refund_pending_paise >= 0 and refunded_paise >= 0 and credited_paise >= 0),
      add constraint "payment_balance_not_more" check (refund_pending_paise + refunded_paise + credited_paise <= captured_paise);`)
    this.addSql(`alter table "payment_balance" drop column if exists "disputed_paise";`)
    this.addSql(`drop table if exists "settlement_item" cascade;`)
    this.addSql(`drop table if exists "payment_dispute" cascade;`)
    this.addSql(`drop function if exists settlement_item_rules();`)
    this.addSql(`drop function if exists payment_dispute_rules();`)
  }
}
