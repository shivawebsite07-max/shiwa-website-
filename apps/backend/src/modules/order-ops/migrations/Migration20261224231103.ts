import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261224231103 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "counter_sale" ("id" text not null, "key" text not null, "sku" text not null, "variant_id" text not null, "inventory_item_id" text not null, "location_id" text not null, "quantity" integer not null, "left_after" integer not null, "sold_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "counter_sale_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_counter_sale_deleted_at" ON "counter_sale" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "order_cancellation" ("id" text not null, "order_id" text not null, "code" text check ("code" in ('by_customer', 'not_confirmed', 'by_shop')) not null, "note" text null, "finished_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "order_cancellation_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_order_cancellation_deleted_at" ON "order_cancellation" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `alter table if exists "order_ops" add column if not exists "call_due_at" timestamptz null;`,
    )

    // ---- Hand-written (ADR 0030) ----
    this.addSql(`alter table "counter_sale" add constraint "counter_sale_key" unique (key),
      add constraint "counter_sale_numbers" check (quantity > 0 and left_after >= 0);`)
    this.addSql(`create index "counter_sale_newest" on "counter_sale" (created_at desc);`)
    this.addSql(
      `create trigger counter_sale_final before update or delete on "counter_sale" for each row execute function row_is_final();`,
    )
    this.addSql(
      `alter table "order_cancellation" add constraint "order_cancellation_order" unique (order_id);`,
    )
    this.addSql(
      `create index "order_cancellation_open" on "order_cancellation" (created_at) where finished_at is null;`,
    )
    this
      .addSql(`create or replace function order_cancellation_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'order_cancellation rows can not be deleted'; end if;
        if tg_op = 'INSERT' then
          if not exists (select 1 from order_ops where order_id = new.order_id and status = 'cancelled')
            then raise exception 'the order is not cancelled'; end if;
        elsif (new.id, new.order_id, new.code, new.note, new.created_at) is distinct from (old.id, old.order_id, old.code, old.note, old.created_at)
          or (old.finished_at is not null and new.finished_at is distinct from old.finished_at)
          then raise exception 'why an order was cancelled can not be changed'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger order_cancellation_rules before insert or update or delete on "order_cancellation" for each row execute function order_cancellation_rules();`,
    )
    this.addSql(
      `create index "order_ops_cash_waiting" on "order_ops" (placed_at) where status = 'cod_placed';`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "counter_sale" cascade;`)

    this.addSql(`drop table if exists "order_cancellation" cascade;`)

    this.addSql(`drop function if exists order_cancellation_rules();`)
    this.addSql(`drop index if exists "order_ops_cash_waiting";`)
    this.addSql(`alter table if exists "order_ops" drop column if exists "call_due_at";`)
  }
}
