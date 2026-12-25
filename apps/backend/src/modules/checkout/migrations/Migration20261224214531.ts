import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Holds, the snapshot of an attempt, and the safety lock on Medusa's stock tables (Task 6.4; ADR 0024, 1.1 and 2.4; ADR 0027).
 * Generated; the second half of up() by hand. The owner allowed the lock on 24 Dec 2026: it adds no column and changes no value.
 * Medusa's `inventory` migrations run before ours; if its tables were missing or different, this would fail loudly.
 */
export class Migration20261224214531 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "checkout_hold" ("id" text not null, "cart_id" text not null, "order_id" text not null, "status" text check ("status" in ('opening', 'active', 'confirming', 'converted', 'expired', 'closed')) not null default 'opening', "customer_id" text null, "phone_hash" text null, "network_hash" text null, "expires_at" timestamptz not null, "released_at" timestamptz null, "check_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "checkout_hold_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_checkout_hold_deleted_at" ON "checkout_hold" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `create table if not exists "checkout_hold_line" ("id" text not null, "hold_id" text not null, "order_line_id" text not null, "variant_id" text not null, "inventory_item_id" text null, "location_id" text null, "quantity" integer not null, "backorder" boolean not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "checkout_hold_line_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_checkout_hold_line_deleted_at" ON "checkout_hold_line" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `alter table if exists "checkout_attempt" add column if not exists "session_id" text null, add column if not exists "snapshot" jsonb not null, add column if not exists "buyer" jsonb null;`,
    )

    // ---- Hand-written: holds. None of these rules looks at "deleted_at", so hiding a row can't get around them ----
    this.addSql(`alter table "checkout_hold"
      add constraint "checkout_hold_order" unique (order_id),
      add constraint "checkout_hold_released" check (released_at is null or status in ('expired', 'closed'));`)
    this.addSql(
      `create unique index "checkout_hold_one_per_cart" on "checkout_hold" (cart_id) where status in ('opening', 'active', 'confirming', 'expired');`,
    )
    this.addSql(`create index "checkout_hold_cart" on "checkout_hold" (cart_id);`)
    this.addSql(
      `create index "checkout_hold_due" on "checkout_hold" (expires_at) where status in ('opening', 'active') or (status in ('expired', 'closed') and released_at is null);`,
    )
    this.addSql(`alter table "checkout_hold_line"
      add constraint "checkout_hold_line_order_line" unique (order_line_id),
      add constraint "checkout_hold_line_quantity" check (quantity > 0),
      add constraint "checkout_hold_line_place" check ((inventory_item_id is null) = (location_id is null)),
      add constraint "checkout_hold_line_hold" foreign key (hold_id) references "checkout_hold" (id);`)
    this.addSql(`create index "checkout_hold_line_of" on "checkout_hold_line" (hold_id);`)
    this.addSql(`alter table "checkout_attempt"
      add constraint "checkout_attempt_hold" foreign key (hold_id) references "checkout_hold" (id);`)
    this
      .addSql(`create or replace function checkout_hold_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'checkout_hold rows can not be deleted'; end if;
        if (new.id, new.cart_id, new.order_id, new.created_at) is distinct from (old.id, old.cart_id, old.order_id, old.created_at)
          then raise exception 'what a checkout_hold is for can not be changed'; end if;
        if new.status <> old.status and (old.status, new.status) not in (
            ('opening', 'active'), ('opening', 'expired'), ('opening', 'closed'),
            ('active', 'confirming'), ('active', 'expired'), ('active', 'closed'),
            ('expired', 'opening'), ('expired', 'confirming'), ('expired', 'closed'),
            ('confirming', 'converted'), ('confirming', 'closed'))
          then raise exception 'checkout_hold can not go from % to %', old.status, new.status; end if;
        return new;
      end $$;`)
    this.addSql(`create trigger checkout_hold_rules before update or delete on "checkout_hold"
      for each row execute function checkout_hold_rules();`)
    this
      .addSql(`create or replace function checkout_hold_line_rules() returns trigger language plpgsql as $$
      begin raise exception 'checkout_hold_line rows can not be changed or deleted'; end $$;`)
    this
      .addSql(`create trigger checkout_hold_line_rules before update or delete on "checkout_hold_line"
      for each row execute function checkout_hold_line_rules();`)

    // The rules of Task 6.2, and: the snapshot never changes, the buyer can only be emptied, the session is set once
    this.addSql(attemptRules(true))

    // ---- Hand-written: never more promised than there is (rule 5, PRD §10) ----
    // Counts the real reservations, because Medusa's own counter is wrong when two write at once (ADR 0024, E3)
    this
      .addSql(`create or replace function reservation_within_stock() returns trigger language plpgsql as $$
      declare stocked numeric; promised numeric;
      begin
        if new.deleted_at is not null or coalesce(new.allow_backorder, false) then return new; end if;
        -- Less than before is always fine, also after the owner has lowered the stock
        if tg_op = 'UPDATE' and old.deleted_at is null and not coalesce(old.allow_backorder, false)
            and (new.inventory_item_id, new.location_id) = (old.inventory_item_id, old.location_id) and new.quantity <= old.quantity
          then return new; end if;
        -- Everybody who wants this piece waits here
        select l.stocked_quantity into stocked from inventory_level l
          where l.inventory_item_id = new.inventory_item_id and l.location_id = new.location_id and l.deleted_at is null for update;
        if not found then raise exception 'SHOP_NO_STOCK_ROW: item % at %', new.inventory_item_id, new.location_id; end if;
        select sum(r.quantity) into promised from reservation_item r
          where r.inventory_item_id = new.inventory_item_id and r.location_id = new.location_id and r.deleted_at is null
            and not coalesce(r.allow_backorder, false);
        if promised > stocked then raise exception 'SHOP_SOLD_OUT: item % at %', new.inventory_item_id, new.location_id; end if;
        return new;
      end $$;`)
    this
      .addSql(`create trigger reservation_within_stock after insert or update of quantity, inventory_item_id, location_id, allow_backorder, deleted_at
      on "reservation_item" for each row execute function reservation_within_stock();`)
    this.addSql(
      `alter table "inventory_level" add constraint "inventory_level_stock_not_negative" check (stocked_quantity >= 0);`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "inventory_level" drop constraint if exists "inventory_level_stock_not_negative";`,
    )
    this.addSql(`drop trigger if exists reservation_within_stock on "reservation_item";`)
    this.addSql(`drop function if exists reservation_within_stock();`)
    this.addSql(attemptRules(false))
    this.addSql(
      `alter table if exists "checkout_attempt" drop constraint if exists "checkout_attempt_hold", drop column if exists "session_id", drop column if exists "snapshot", drop column if exists "buyer";`,
    )
    this.addSql(`drop table if exists "checkout_hold_line" cascade;`)
    this.addSql(`drop table if exists "checkout_hold" cascade;`)
    this.addSql(`drop function if exists checkout_hold_line_rules();`)
    this.addSql(`drop function if exists checkout_hold_rules();`)
  }
}

const attemptRules = (
  withSnapshot: boolean,
): string => `create or replace function checkout_attempt_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'checkout_attempt rows can not be deleted'; end if;
        if (new.id, new.hold_id, new.cart_id, new.method, new.provider, new.amount_paise, new.currency, new.version, new.created_at)
          is distinct from (old.id, old.hold_id, old.cart_id, old.method, old.provider, old.amount_paise, old.currency, old.version, old.created_at)
          then raise exception 'what a checkout_attempt is for can not be changed'; end if;
        if old.gateway_order_id is not null and new.gateway_order_id is distinct from old.gateway_order_id
          then raise exception 'the gateway order of a checkout_attempt can not be changed'; end if;
        if new.status <> old.status and (old.status = 'accepted' or new.status = 'open')
          then raise exception 'checkout_attempt can not go from % to %', old.status, new.status; end if;${
            withSnapshot
              ? `
        if new.snapshot is distinct from old.snapshot
          then raise exception 'the snapshot of a checkout_attempt can not be changed'; end if;
        if new.buyer is not null and new.buyer is distinct from old.buyer
          then raise exception 'the buyer of a checkout_attempt can only be emptied'; end if;
        if old.session_id is not null and new.session_id is distinct from old.session_id
          then raise exception 'the session of a checkout_attempt can not be changed'; end if;`
              : ""
          }
        return new;
      end $$;`
