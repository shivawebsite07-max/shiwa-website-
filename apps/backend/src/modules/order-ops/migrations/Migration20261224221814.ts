import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Our own order status, the ledger and the invoice numbers (Task 6.5), open points and refund requests (Task 6.6); ADR 0024, section 5; ADR 0028.
 * Generated; the second half of up() by hand.
 */
export class Migration20261224221814 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "checkout_exception" ("id" text not null, "type" text check ("type" in ('duplicate_payment', 'paid_but_sold', 'payment_mismatch', 'unknown_payment', 'order_total_differs')) not null, "reference" text not null, "order_id" text null, "cart_id" text null, "amount_paise" bigint null, "state" text check ("state" in ('open', 'resolved')) not null default 'open', "resolved_at" timestamptz null, "resolved_by" text null, "note" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "checkout_exception_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_checkout_exception_deleted_at" ON "checkout_exception" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "invoice_number" ("id" text not null, "order_id" text not null, "series" text not null, "number" integer not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "invoice_number_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_invoice_number_deleted_at" ON "invoice_number" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "invoice_series" ("id" text not null, "series" text not null, "last_number" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "invoice_series_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_invoice_series_deleted_at" ON "invoice_series" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "money_ledger" ("id" text not null, "type" text check ("type" in ('payment_captured')) not null, "amount_paise" bigint not null, "currency" text not null default 'INR', "order_id" text null, "reference" text not null, "occurred_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "money_ledger_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_money_ledger_deleted_at" ON "money_ledger" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "order_ops" ("id" text not null, "order_id" text not null, "cart_id" text not null, "hold_id" text null, "attempt_id" text null, "payment_method" text check ("payment_method" in ('online', 'cod')) not null, "status" text check ("status" in ('pending_payment', 'paid', 'cod_placed', 'cod_confirmed', 'on_hold', 'packed', 'shipped', 'out_for_delivery', 'delivery_failed', 'delivered', 'rto', 'rto_received', 'return_requested', 'return_approved', 'return_rejected', 'return_received', 'qc_passed', 'qc_failed', 'refunded', 'exchanged', 'store_credit', 'cancelled', 'closed')) not null, "held_from" text null, "review_reasons" jsonb not null, "review_cleared_at" timestamptz null, "review_cleared_by" text null, "placed_at" timestamptz null, "actor_type" text check ("actor_type" in ('user', 'system', 'customer', 'webhook')) not null, "actor_id" text null, "reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_ops_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_ops_deleted_at" ON "order_ops" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "order_ops_history" ("id" text not null, "order_id" text not null, "from_status" text null, "to_status" text not null, "actor_type" text not null, "actor_id" text null, "reason" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_ops_history_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_ops_history_deleted_at" ON "order_ops_history" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "refund_request" ("id" text not null, "key" text not null, "reason" text check ("reason" in ('duplicate_payment', 'paid_but_sold', 'order_cancelled')) not null, "provider" text not null, "payment_id" text not null, "order_id" text null, "amount_paise" bigint not null, "status" text check ("status" in ('requested', 'done')) not null default 'requested', "done_at" timestamptz null, "done_by" text null, "gateway_refund_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "refund_request_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_refund_request_deleted_at" ON "refund_request" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written: status ----
    this.addSql(`alter table "order_ops" add constraint "order_ops_order" unique (order_id),
      add constraint "order_ops_hold" unique (hold_id),
      add constraint "order_ops_held" check ((status = 'on_hold') = (held_from is not null)),
      add constraint "order_ops_reasons" check (jsonb_typeof(review_reasons) = 'array'),
      add constraint "order_ops_cleared" check ((review_cleared_at is null) = (review_cleared_by is null));`)
    this.addSql(`create index "order_ops_status" on "order_ops" (status, created_at);`)
    this.addSql(`create index "order_ops_cart" on "order_ops" (cart_id);`)
    this.addSql(
      `create index "order_ops_history_order" on "order_ops_history" (order_id, created_at);`,
    )
    this.addSql(`create or replace function order_ops_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'order_ops rows can not be deleted'; end if;
        if tg_op = 'INSERT' then
          if new.status <> 'pending_payment' then raise exception 'an order can not start as %', new.status; end if;
        else
          if (new.id, new.order_id, new.cart_id, new.hold_id, new.created_at) is distinct from (old.id, old.order_id, old.cart_id, old.hold_id, old.created_at)
            then raise exception 'what an order_ops row is for can not be changed'; end if;
          if old.status <> 'pending_payment' and (new.payment_method, new.attempt_id, new.placed_at) is distinct from (old.payment_method, old.attempt_id, old.placed_at)
            then raise exception 'how an order was paid can not be changed any more'; end if;
          if not new.review_reasons @> old.review_reasons then raise exception 'a reason for a check can only be cleared, not removed'; end if;
          if new.status <> old.status then
            if (old.status, new.status) not in (
            ('pending_payment', 'paid'), ('pending_payment', 'cod_placed'), ('pending_payment', 'closed'),
            ('cod_placed', 'cod_confirmed'), ('cod_placed', 'cancelled'),
            ('paid', 'packed'), ('paid', 'on_hold'), ('paid', 'cancelled'),
            ('cod_confirmed', 'packed'), ('cod_confirmed', 'on_hold'), ('cod_confirmed', 'cancelled'),
            ('on_hold', 'paid'), ('on_hold', 'cod_confirmed'), ('on_hold', 'cancelled'),
            ('packed', 'shipped'),
            ('shipped', 'out_for_delivery'), ('shipped', 'delivery_failed'), ('shipped', 'rto'),
            ('out_for_delivery', 'delivered'), ('out_for_delivery', 'delivery_failed'),
            ('delivery_failed', 'shipped'), ('delivery_failed', 'rto'),
            ('rto', 'rto_received'),
            ('delivered', 'return_requested'), ('delivered', 'closed'),
            ('return_requested', 'return_approved'), ('return_requested', 'return_rejected'),
            ('return_approved', 'return_received'),
            ('return_rejected', 'closed'),
            ('return_received', 'qc_passed'), ('return_received', 'qc_failed'),
            ('qc_passed', 'refunded'), ('qc_passed', 'exchanged'), ('qc_passed', 'store_credit'),
            ('qc_failed', 'closed'))
              then raise exception 'an order can not go from % to %', old.status, new.status; end if;
            if old.status = 'on_hold' and new.status <> 'cancelled' and new.status <> old.held_from
              then raise exception 'an order on hold goes back to %', old.held_from; end if;
          end if;
        end if;
        if new.status in ('paid', 'cod_placed') and new.placed_at is null then new.placed_at := now(); end if;
        -- A check that is still open blocks the way out of the shop (AD-17)
        if new.status = 'packed' and new.review_reasons <> '[]'::jsonb and new.review_cleared_at is null
          then raise exception 'an order that must be checked can not be packed'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger order_ops_rules before insert or update or delete on "order_ops" for each row execute function order_ops_rules();`,
    )
    // The history can't be forgotten: the database writes it
    this
      .addSql(`create or replace function order_ops_write_history() returns trigger language plpgsql as $$
      begin
        if tg_op = 'UPDATE' and new.status = old.status then return null; end if;
        insert into order_ops_history (id, order_id, from_status, to_status, actor_type, actor_id, reason, created_at, updated_at)
          values ('opsh_' || replace(gen_random_uuid()::text, '-', ''), new.order_id, case when tg_op = 'UPDATE' then old.status end,
            new.status, new.actor_type, new.actor_id, new.reason, clock_timestamp(), clock_timestamp());
        return null;
      end $$;`)
    this.addSql(
      `create trigger order_ops_write_history after insert or update on "order_ops" for each row execute function order_ops_write_history();`,
    )

    // ---- Hand-written: rows that are never changed ----
    this.addSql(`create or replace function row_is_final() returns trigger language plpgsql as $$
      begin raise exception '% rows can not be changed or deleted', tg_table_name; end $$;`)
    for (const table of ["order_ops_history", "money_ledger", "invoice_number"]) {
      this.addSql(
        `create trigger ${table}_final before update or delete on "${table}" for each row execute function row_is_final();`,
      )
    }
    this
      .addSql(`alter table "money_ledger" add constraint "money_ledger_once" unique (type, reference),
      add constraint "money_ledger_direction" check (type <> 'payment_captured' or (amount_paise > 0 and order_id is not null));`)
    this.addSql(`create index "money_ledger_order" on "money_ledger" (order_id);`)

    // ---- Hand-written: invoice numbers without gaps (rule 5). Whoever takes one holds its series until the end of the transaction ----
    this
      .addSql(`alter table "invoice_series" add constraint "invoice_series_series" unique (series),
      add constraint "invoice_series_name" check (series ~ '^[0-9]{2}-[0-9]{2}$');`)
    this
      .addSql(`alter table "invoice_number" add constraint "invoice_number_order" unique (order_id),
      add constraint "invoice_number_once" unique (series, number);`)
    this
      .addSql(`create or replace function invoice_number_next() returns trigger language plpgsql as $$
      begin
        -- A random id: with a fixed one, two first invoices of a year at the same moment would clash on the id instead of waiting for each other
        insert into invoice_series (id, series, last_number) values ('iser_' || replace(gen_random_uuid()::text, '-', ''), new.series, 1)
          on conflict (series) do update set last_number = invoice_series.last_number + 1, updated_at = now()
          returning last_number into new.number;
        return new;
      end $$;`)
    this.addSql(
      `create trigger invoice_number_next before insert on "invoice_number" for each row execute function invoice_number_next();`,
    )
    this
      .addSql(`create or replace function invoice_series_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' or pg_trigger_depth() < 2 then raise exception 'invoice_series only counts together with an invoice number'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger invoice_series_rules before insert or update or delete on "invoice_series" for each row execute function invoice_series_rules();`,
    )

    // ---- Hand-written: open points and refund requests ----
    this
      .addSql(`alter table "checkout_exception" add constraint "checkout_exception_once" unique (type, reference),
      add constraint "checkout_exception_resolved" check ((state = 'resolved') = (resolved_at is not null) and (resolved_at is null) = (resolved_by is null));`)
    this.addSql(
      `create index "checkout_exception_open" on "checkout_exception" (created_at) where state = 'open';`,
    )
    this.addSql(`alter table "refund_request" add constraint "refund_request_key" unique (key),
      add constraint "refund_request_key_text" check (key ~ '^[A-Za-z0-9_-]{10,64}$'),
      add constraint "refund_request_amount" check (amount_paise > 0),
      add constraint "refund_request_done" check ((status = 'done') = (done_at is not null));`)
    this.addSql(`create index "refund_request_payment" on "refund_request" (provider, payment_id);`)
    this
      .addSql(`create or replace function refund_request_rules() returns trigger language plpgsql as $$
      declare paid bigint; asked bigint;
      begin
        if tg_op = 'DELETE' then raise exception 'refund_request rows can not be deleted'; end if;
        if tg_op = 'UPDATE' then
          if (new.id, new.key, new.reason, new.provider, new.payment_id, new.order_id, new.amount_paise, new.created_at)
            is distinct from (old.id, old.key, old.reason, old.provider, old.payment_id, old.order_id, old.amount_paise, old.created_at)
            then raise exception 'what a refund_request is for can not be changed'; end if;
          if old.status = 'done' and new.status <> 'done' then raise exception 'a refund that is done stays done'; end if;
          return new;
        end if;
        select amount_paise into paid from gateway_payment where provider = new.provider and payment_id = new.payment_id for update;
        if not found then raise exception 'a refund needs a payment'; end if;
        select coalesce(sum(amount_paise), 0) into asked from refund_request where provider = new.provider and payment_id = new.payment_id;
        if asked + new.amount_paise > paid then raise exception 'more than was paid can not be refunded'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger refund_request_rules before insert or update or delete on "refund_request" for each row execute function refund_request_rules();`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "checkout_exception" cascade;`)

    this.addSql(`drop table if exists "invoice_number" cascade;`)

    this.addSql(`drop table if exists "invoice_series" cascade;`)

    this.addSql(`drop table if exists "money_ledger" cascade;`)

    this.addSql(`drop table if exists "order_ops" cascade;`)

    this.addSql(`drop table if exists "order_ops_history" cascade;`)

    this.addSql(`drop table if exists "refund_request" cascade;`)
    for (const name of [
      "order_ops_rules",
      "order_ops_write_history",
      "row_is_final",
      "invoice_number_next",
      "invoice_series_rules",
      "refund_request_rules",
    ]) {
      this.addSql(`drop function if exists ${name}();`)
    }
  }
}
