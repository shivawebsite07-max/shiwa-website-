import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const TYPES =
  "'payment_captured', 'gateway_fee', 'gateway_fee_gst', 'cod_receivable', 'cod_remitted', 'shipping_charge', 'cod_charge', 'refund', 'store_credit_issued', 'store_credit_used', 'adjustment', 'dispute_debit', 'dispute_reversal'"

/**
 * The whole ledger, and what each payment still holds (Task 7.1; PRD §11; rule 5; T36; ADR 0034). Generated; the rules by hand. The rows from
 * before are filled in once, before the ledger is locked again; src/migration-scripts/ledger-before-task-7-1.ts adds the missing ones.
 */
export class Migration20261227140630 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "payment_balance" ("payment_id" text not null, "order_id" text null, "captured_paise" bigint not null, "refund_pending_paise" bigint not null default 0, "refunded_paise" bigint not null default 0, "credited_paise" bigint not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payment_balance_pkey" primary key ("payment_id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_payment_balance_deleted_at" ON "payment_balance" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `alter table "money_ledger" drop constraint if exists "money_ledger_type_check", drop constraint if exists "money_ledger_direction";`,
    )
    this.addSql(
      `alter table "money_ledger" add column if not exists "direction" text null, add column if not exists "payment_id" text null, add column if not exists "refund_id" text null, add column if not exists "customer_id" text null, add column if not exists "created_by" text check ("created_by" in ('user', 'system')) not null default 'system', add column if not exists "created_by_id" text null, add column if not exists "reason" text null, add column if not exists "correlation_id" text null, add column if not exists "reverses" text null;`,
    )

    // ---- Hand-written ----
    this.addSql(`alter table "money_ledger" disable trigger "money_ledger_final";`)
    this.addSql(
      `update "money_ledger" set direction = '+', payment_id = reference where direction is null and type = 'payment_captured';`,
    )
    this.addSql(`alter table "money_ledger" enable trigger "money_ledger_final";`)
    this.addSql(
      `alter table "money_ledger" alter column "direction" set not null, alter column "created_by" drop default;`,
    )
    this
      .addSql(`alter table "money_ledger" add constraint "money_ledger_type_check" check("type" in (${TYPES})),
      add constraint "money_ledger_amount" check (amount_paise > 0),
      add constraint "money_ledger_direction" check (direction in ('+', '-') and (type = 'adjustment'
        or (direction = '+') = ((type in ('payment_captured', 'cod_receivable', 'store_credit_issued', 'dispute_reversal')) = (reverses is null)))),
      add constraint "money_ledger_reason" check ((type <> 'adjustment' and reverses is null) or length(trim(coalesce(reason, ''))) >= 3),
      add constraint "money_ledger_author" check ((created_by = 'user') = (created_by_id is not null)),
      add constraint "money_ledger_about" check (case
        when type in ('payment_captured', 'refund') then payment_id is not null
        when type = 'cod_receivable' then payment_id is not null and order_id is not null
        when type = 'cod_remitted' then order_id is not null
        when type in ('store_credit_issued', 'store_credit_used') then customer_id is not null
        else true end),
      add constraint "money_ledger_reversed_once" unique (reverses);`)
    this.addSql(`create index "money_ledger_payment" on "money_ledger" (payment_id);`)
    this.addSql(
      `create index "money_ledger_credit" on "money_ledger" (customer_id) where customer_id is not null;`,
    )
    this.addSql(`create index "money_ledger_written" on "money_ledger" (created_at);`)
    this.addSql(`create index "money_ledger_happened" on "money_ledger" (occurred_at);`)
    // Emptying a whole table goes past the triggers of its rows
    this.addSql(
      `create trigger "money_ledger_not_emptied" before truncate on "money_ledger" for each statement execute function row_is_final();`,
    )
    // A correction takes back exactly the row it names
    this
      .addSql(`create or replace function money_ledger_reversal() returns trigger language plpgsql as $$
      declare first money_ledger;
      begin
        select * into first from money_ledger where id = new.reverses;
        if not found or first.reverses is not null or new.direction = first.direction
          or (new.type, new.amount_paise, new.order_id, new.payment_id, new.refund_id, new.customer_id)
            is distinct from (first.type, first.amount_paise, first.order_id, first.payment_id, first.refund_id, first.customer_id)
          then raise exception 'a correction must take back exactly one row of the ledger'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger "money_ledger_reversal" before insert on "money_ledger" for each row when (new.reverses is not null) execute function money_ledger_reversal();`,
    )

    this
      .addSql(`alter table "payment_balance" add constraint "payment_balance_amounts" check (captured_paise > 0 and refund_pending_paise >= 0
        and refunded_paise >= 0 and credited_paise >= 0),
      add constraint "payment_balance_not_more" check (refund_pending_paise + refunded_paise + credited_paise <= captured_paise);`)
    this
      .addSql(`create or replace function payment_balance_rules() returns trigger language plpgsql as $$
      begin
        if tg_op <> 'UPDATE' then raise exception 'payment_balance rows can not be deleted'; end if;
        if (new.payment_id, new.order_id, new.captured_paise, new.created_at) is distinct from (old.payment_id, old.order_id, old.captured_paise, old.created_at)
          then raise exception 'what was paid can not be changed'; end if;
        if new.refunded_paise < old.refunded_paise or new.credited_paise < old.credited_paise
          then raise exception 'what has gone back can not be taken back'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger "payment_balance_rules" before update or delete on "payment_balance" for each row execute function payment_balance_rules();`,
    )
    this.addSql(
      `create trigger "payment_balance_not_emptied" before truncate on "payment_balance" for each statement execute function payment_balance_rules();`,
    )
  }

  /** Rows of the new kinds stay: the ledger is never deleted from */
  override async down(): Promise<void> {
    this.addSql(`drop table if exists "payment_balance" cascade;`)
    this.addSql(`drop function if exists payment_balance_rules();`)
    this.addSql(`drop trigger if exists "money_ledger_not_emptied" on "money_ledger";`)
    this.addSql(`drop trigger if exists "money_ledger_reversal" on "money_ledger";`)
    this.addSql(`drop function if exists money_ledger_reversal();`)
    this.addSql(
      `drop index if exists "money_ledger_payment", "money_ledger_credit", "money_ledger_written", "money_ledger_happened";`,
    )
    this
      .addSql(`alter table "money_ledger" drop constraint if exists "money_ledger_type_check", drop constraint if exists "money_ledger_amount",
      drop constraint if exists "money_ledger_direction", drop constraint if exists "money_ledger_reason", drop constraint if exists "money_ledger_author",
      drop constraint if exists "money_ledger_about", drop constraint if exists "money_ledger_reversed_once";`)
    this.addSql(
      `alter table "money_ledger" drop column if exists "direction", drop column if exists "payment_id", drop column if exists "refund_id", drop column if exists "customer_id", drop column if exists "created_by", drop column if exists "created_by_id", drop column if exists "reason", drop column if exists "correlation_id", drop column if exists "reverses";`,
    )
    this
      .addSql(`alter table "money_ledger" add constraint "money_ledger_type_check" check("type" in ('payment_captured')) not valid,
      add constraint "money_ledger_direction" check (type <> 'payment_captured' or (amount_paise > 0 and order_id is not null)) not valid;`)
  }
}
