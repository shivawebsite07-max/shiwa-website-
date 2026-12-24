import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** What became of each payment, and what a hold remembers after its end (Task 6.5; ADR 0024, 1.1 and 3.2 to 3.4; ADR 0028). Second half by hand. */
export class Migration20261224221609 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "gateway_payment" ("id" text not null, "provider" text not null, "payment_id" text not null, "gateway_order_id" text null, "attempt_id" text null, "hold_id" text null, "order_id" text null, "amount_paise" bigint not null, "currency" text not null, "method" text null, "outcome" text check ("outcome" in ('accepted', 'duplicate', 'sold_out', 'mismatch', 'unknown')) not null, "announced_at" timestamptz null, "source" text check ("source" in ('webhook', 'client_callback', 'reconciliation', 'timer')) not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "gateway_payment_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_gateway_payment_deleted_at" ON "gateway_payment" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `alter table if exists "checkout_hold" add column if not exists "revives_hold_id" text null, add column if not exists "reminder_at" timestamptz null, add column if not exists "announced_at" timestamptz null, add column if not exists "next_cart_id" text null;`,
    )

    // ---- Hand-written ----
    this.addSql(`alter table "gateway_payment"
      add constraint "gateway_payment_once" unique (provider, payment_id),
      add constraint "gateway_payment_amount" check (amount_paise >= 0),
      add constraint "gateway_payment_hold" foreign key (hold_id) references "checkout_hold" (id),
      add constraint "gateway_payment_attempt" foreign key (attempt_id) references "checkout_attempt" (id),
      add constraint "gateway_payment_complete" check (outcome in ('unknown', 'mismatch') or (hold_id is not null and order_id is not null and attempt_id is not null));`)
    // One order has at most one payment that counts (PRD §10)
    this.addSql(
      `create unique index "gateway_payment_one_per_order" on "gateway_payment" (order_id) where outcome = 'accepted';`,
    )
    this.addSql(
      `create unique index "gateway_payment_one_per_hold" on "gateway_payment" (hold_id) where outcome = 'accepted';`,
    )
    this.addSql(
      `create unique index "gateway_payment_one_per_attempt" on "gateway_payment" (attempt_id) where outcome = 'accepted';`,
    )
    this
      .addSql(`create or replace function gateway_payment_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'gateway_payment rows can not be deleted'; end if;
        if (to_jsonb(new) - array['outcome', 'announced_at', 'updated_at']) is distinct from (to_jsonb(old) - array['outcome', 'announced_at', 'updated_at'])
          then raise exception 'a gateway_payment can not be changed'; end if;
        if new.outcome <> old.outcome and (old.outcome, new.outcome) <> ('accepted', 'sold_out')
          then raise exception 'gateway_payment can not go from % to %', old.outcome, new.outcome; end if;
        if new.outcome <> old.outcome and (select status from checkout_hold where id = old.hold_id) = 'converted'
          then raise exception 'this payment has an order already'; end if;
        return new;
      end $$;`)
    this.addSql(`create trigger gateway_payment_rules before update or delete on "gateway_payment"
      for each row execute function gateway_payment_rules();`)
    this
      .addSql(`alter table "checkout_hold" add constraint "checkout_hold_revives" unique (revives_hold_id),
      add constraint "checkout_hold_revives_hold" foreign key (revives_hold_id) references "checkout_hold" (id);`)
    // One cart, one order, for good (ADR 0024, 2.2)
    this.addSql(
      `create unique index "checkout_hold_one_order" on "checkout_hold" (cart_id) where status = 'converted';`,
    )
    this.addSql(
      `create index "checkout_hold_unfinished" on "checkout_hold" (updated_at) where status = 'confirming' or (status = 'converted' and announced_at is null);`,
    )
    this.addSql(
      `create index "gateway_payment_to_tell" on "gateway_payment" (updated_at) where announced_at is null and outcome in ('duplicate', 'sold_out');`,
    )
    this.addSql(holdRules(true))
  }

  override async down(): Promise<void> {
    this.addSql(holdRules(false))
    this.addSql(`drop index if exists "checkout_hold_one_order", "checkout_hold_unfinished";`)
    this.addSql(`drop table if exists "gateway_payment" cascade;`)

    this.addSql(
      `alter table if exists "checkout_hold" drop column if exists "revives_hold_id", drop column if exists "reminder_at", drop column if exists "announced_at", drop column if exists "next_cart_id";`,
    )
    this.addSql(`drop function if exists gateway_payment_rules();`)
  }
}

/** The rules of Task 6.4, and: a hold with a payment that counts can't be closed, an online order needs one, and nothing is revived twice */
const holdRules = (
  withPayment: boolean,
): string => `create or replace function checkout_hold_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'checkout_hold rows can not be deleted'; end if;
        if (new.id, new.cart_id, new.order_id, new.created_at) is distinct from (old.id, old.cart_id, old.order_id, old.created_at)
          then raise exception 'what a checkout_hold is for can not be changed'; end if;
        if new.status <> old.status and (old.status, new.status) not in (
            ('opening', 'active'), ('opening', 'expired'), ('opening', 'closed'),
            ('active', 'confirming'), ('active', 'expired'), ('active', 'closed'),
            ('expired', 'opening'), ('expired', 'confirming'), ('expired', 'closed'),
            ('confirming', 'converted'), ('confirming', 'closed'))
          then raise exception 'checkout_hold can not go from % to %', old.status, new.status; end if;${
            withPayment
              ? `
        if new.revives_hold_id is distinct from old.revives_hold_id
          then raise exception 'what a checkout_hold is for can not be changed'; end if;
        if new.status = 'closed' and old.status <> 'closed'
            and exists (select 1 from gateway_payment where hold_id = new.id and outcome = 'accepted')
          then raise exception 'a checkout_hold that is paid can not be closed'; end if;
        if new.status = 'converted' and old.status <> 'converted'
            and not exists (select 1 from gateway_payment where hold_id = new.id and outcome = 'accepted')
            and not exists (select 1 from checkout_attempt where hold_id = new.id and status = 'accepted' and method = 'cod')
          then raise exception 'an order needs a payment or cash on delivery'; end if;`
              : ""
          }
        return new;
      end $$;`
