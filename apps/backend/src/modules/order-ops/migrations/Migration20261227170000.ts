import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const REASONS =
  "'duplicate_payment', 'paid_but_sold', 'paid_too_late', 'paid_coupon_used', 'order_cancelled', 'returned', 'undelivered', 'goodwill'"
const EXCEPTIONS =
  "'duplicate_payment', 'paid_but_sold', 'paid_too_late', 'paid_coupon_used', 'payment_mismatch', 'unknown_payment', 'order_total_differs', 'refund_without_request'"

/**
 * Store credit, and money back for cash orders (Task 7.3; RX-05; PRD §11, §19; ADR 0036). Going back keeps the new tables' rows out of reach of
 * the older code, but nothing is lost from the ledger.
 */
export class Migration20261227170000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "store_credit_account" ("customer_id" text not null, "issued_paise" bigint not null default 0, "used_paise" bigint not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "store_credit_account_pkey" primary key ("customer_id"));`,
    )
    this.addSql(
      `create index if not exists "IDX_store_credit_account_deleted_at" on "store_credit_account" ("deleted_at") where deleted_at is null;`,
    )
    this
      .addSql(`alter table "store_credit_account" add constraint "store_credit_account_amounts" check (issued_paise >= 0 and used_paise >= 0),
      add constraint "store_credit_account_not_more" check (used_paise <= issued_paise);`)
    this
      .addSql(`create or replace function store_credit_account_rules() returns trigger language plpgsql as $$
      begin
        if tg_op <> 'UPDATE' then raise exception 'store_credit_account rows can not be deleted'; end if;
        if new.customer_id <> old.customer_id or new.issued_paise < old.issued_paise or new.used_paise < old.used_paise
          then raise exception 'store credit is only given or used, never taken back'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger "store_credit_account_rules" before update or delete on "store_credit_account" for each row execute function store_credit_account_rules();`,
    )
    this.addSql(`alter table "money_ledger" add column if not exists "expires_at" timestamptz null,
      add constraint "money_ledger_expires" check (expires_at is null or type = 'store_credit_issued');`)
    // Credit that is in the ledger already gets its account
    this.addSql(`insert into "store_credit_account" (customer_id, issued_paise, used_paise)
      select customer_id, coalesce(sum(amount_paise) filter (where type = 'store_credit_issued'), 0), coalesce(sum(amount_paise) filter (where type = 'store_credit_used'), 0)
      from "money_ledger" where type in ('store_credit_issued', 'store_credit_used') group by customer_id on conflict do nothing;`)

    this.addSql(
      `create table if not exists "cart_store_credit" ("id" text not null, "cart_id" text not null, "customer_id" text not null, "held_paise" bigint not null default 0, "held_until" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "cart_store_credit_pkey" primary key ("id"));`,
    )
    this.addSql(
      `create index if not exists "IDX_cart_store_credit_deleted_at" on "cart_store_credit" ("deleted_at") where deleted_at is null;`,
    )
    this.addSql(
      `alter table "cart_store_credit" add constraint "cart_store_credit_held" check (held_paise >= 0 and (held_paise = 0) = (held_until is null));`,
    )
    this.addSql(
      `create unique index "cart_store_credit_cart" on "cart_store_credit" (cart_id) where deleted_at is null;`,
    )
    this.addSql(
      `create index "cart_store_credit_customer" on "cart_store_credit" (customer_id) where held_paise > 0;`,
    )

    this.addSql(
      `create table if not exists "payout_account" ("id" text not null, "refund_request_id" text not null, "kind" text check ("kind" in ('upi', 'bank')) not null, "sealed" text not null, "masked" text not null, "checked_by" text null, "checked_at" timestamptz null, "shown_by" text null, "shown_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payout_account_pkey" primary key ("id"));`,
    )
    this.addSql(
      `create index if not exists "IDX_payout_account_deleted_at" on "payout_account" ("deleted_at") where deleted_at is null;`,
    )
    this.addSql(
      `alter table "payout_account" add constraint "payout_account_refund" unique (refund_request_id);`,
    )

    this.addSql(`drop trigger if exists refund_request_rules on "refund_request";`)
    this
      .addSql(`alter table "refund_request" add column if not exists "way" text null, add column if not exists "part_of" text null,
      add column if not exists "credit_customer_id" text null, add column if not exists "payout_checked_by" text null, add column if not exists "payout_checked_at" timestamptz null;`)
    this.addSql(`update "refund_request" set way = 'original' where way is null;`)
    this
      .addSql(`alter table "refund_request" drop constraint if exists "refund_request_reason_check",
      add constraint "refund_request_reason_check" check ("reason" in (${REASONS}, 'paid_credit_used')),
      add constraint "refund_request_way_check" check ("way" in ('original', 'store_credit', 'upi', 'bank')),
      add constraint "refund_request_provider" check (case provider
        when 'razorpay' then way is not null and way in ('original', 'store_credit')
        when 'store_credit' then way is not null and way = 'store_credit'
        when 'cash' then way is null or way <> 'original'
        else false end),
      add constraint "refund_request_credit" check (way is distinct from 'store_credit' or credit_customer_id is not null),
      add constraint "refund_request_paid_out" check (status <> 'completed' or (way is not null
        and (way not in ('upi', 'bank') or (payout_checked_by is not null and done_by is not null and utr is not null))));`)
    this.addSql(rules(true))
    this.addSql(
      `create trigger refund_request_rules before insert or update or delete on "refund_request" for each row execute function refund_request_rules();`,
    )
    this.addSql(
      `create index "refund_request_part" on "refund_request" (part_of) where part_of is not null;`,
    )
    this
      .addSql(`alter table "checkout_exception" drop constraint if exists "checkout_exception_type_check",
      add constraint "checkout_exception_type_check" check ("type" in (${EXCEPTIONS}, 'paid_credit_used'));`)
  }

  override async down(): Promise<void> {
    this
      .addSql(`alter table "checkout_exception" drop constraint if exists "checkout_exception_type_check",
      add constraint "checkout_exception_type_check" check ("type" in (${EXCEPTIONS})) not valid;`)
    this.addSql(`drop trigger if exists refund_request_rules on "refund_request";`)
    this.addSql(`drop index if exists "refund_request_part";`)
    this
      .addSql(`alter table "refund_request" drop constraint if exists "refund_request_way_check", drop constraint if exists "refund_request_provider",
      drop constraint if exists "refund_request_credit", drop constraint if exists "refund_request_paid_out", drop constraint if exists "refund_request_reason_check",
      drop column if exists "way", drop column if exists "part_of", drop column if exists "credit_customer_id", drop column if exists "payout_checked_by",
      drop column if exists "payout_checked_at",
      add constraint "refund_request_reason_check" check ("reason" in (${REASONS})) not valid;`)
    this.addSql(rules(false))
    this.addSql(
      `create trigger refund_request_rules before insert or update or delete on "refund_request" for each row execute function refund_request_rules();`,
    )
    this.addSql(`drop table if exists "payout_account" cascade;`)
    this.addSql(`drop table if exists "cart_store_credit" cascade;`)
    this.addSql(
      `alter table "money_ledger" drop constraint if exists "money_ledger_expires", drop column if exists "expires_at";`,
    )
    // What was given and used is in the ledger too: going up again fills it from there
    this.addSql(`drop table if exists "store_credit_account" cascade;`)
    this.addSql(`drop function if exists store_credit_account_rules();`)
  }
}

/** The rules of Migration20261227160000, and from now on: how it goes back is fixed once it has begun */
const rules = (
  withWay: boolean,
): string => `create or replace function refund_request_rules() returns trigger language plpgsql as $$
      declare paid bigint; asked bigint;
      begin
        if tg_op = 'DELETE' then raise exception 'refund_request rows can not be deleted'; end if;
        if tg_op = 'UPDATE' then
          if (new.id, new.key, new.type, new.reason, new.note, new.provider, new.payment_id, new.order_id, new.amount_paise, new.computed_amount_paise, new.pieces,
              new.requested_by, new.created_at)
            is distinct from (old.id, old.key, old.type, old.reason, old.note, old.provider, old.payment_id, old.order_id, old.amount_paise, old.computed_amount_paise, old.pieces,
              old.requested_by, old.created_at)
            then raise exception 'what a refund_request is for can not be changed'; end if;${
              withWay
                ? `
          if new.part_of is distinct from old.part_of
            then raise exception 'what a refund_request is for can not be changed'; end if;
          if (new.way, new.credit_customer_id) is distinct from (old.way, old.credit_customer_id) and (old.status <> 'approved' or old.provider <> 'cash')
            then raise exception 'how a refund goes back can not be changed any more'; end if;`
                : ""
            }
          if old.approved_by is not null and (new.approved_by, new.approved_at, new.approval) is distinct from (old.approved_by, old.approved_at, old.approval)
            then raise exception 'who approved a refund can not be changed'; end if;
          if new.status <> old.status and (old.status, new.status) not in (
            ('requested', 'approved'), ('requested', 'rejected'),
            ('approved', 'started'), ('approved', 'failed'), ('approved', 'completed'),
            ('started', 'completed'), ('started', 'failed'),
            ('failed', 'started'), ('failed', 'completed'), ('failed', 'rejected'))
            then raise exception 'a refund can not go from % to %', old.status, new.status; end if;
          return new;
        end if;
        if new.status not in ('requested', 'approved') or (new.status = 'approved') <> (new.approval = 'none')
          then raise exception 'a refund starts as requested, or approved by the shop''s own rules'; end if;
        select captured_paise into paid from payment_balance where payment_id = new.payment_id for update;
        if not found then raise exception 'a refund needs a payment'; end if;
        select coalesce(sum(amount_paise), 0) into asked from refund_request where payment_id = new.payment_id and status <> 'rejected';
        if asked + new.amount_paise > paid then raise exception 'more than was paid can not be refunded'; end if;
        return new;
      end $$;`
