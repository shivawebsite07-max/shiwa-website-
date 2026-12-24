import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Attempts to pay (Task 6.2, ADR 0024, 1.1). Generated; BIGINT and the end of up() by hand. These rules don't look at
 * "deleted_at", so hiding a row can't get around them.
 */
export class Migration20261224165107 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "checkout_attempt" ("id" text not null, "hold_id" text not null, "cart_id" text not null, "method" text check ("method" in ('online', 'cod')) not null, "provider" text null, "amount_paise" bigint not null, "currency" text not null default 'INR', "version" text not null, "status" text check ("status" in ('open', 'superseded', 'accepted')) not null default 'open', "gateway_order_id" text null, "superseded_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "checkout_attempt_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_checkout_attempt_cart_id" ON "checkout_attempt" ("cart_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_checkout_attempt_deleted_at" ON "checkout_attempt" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written ----
    this.addSql(`alter table "checkout_attempt"
      add constraint "checkout_attempt_amount" check (amount_paise > 0),
      add constraint "checkout_attempt_currency" check (currency = 'INR'),
      add constraint "checkout_attempt_receipt" check (char_length(id) <= 40),
      add constraint "checkout_attempt_provider" check ((method = 'online') = (provider is not null)),
      add constraint "checkout_attempt_gateway" check (gateway_order_id is null or provider is not null);`)
    this.addSql(
      `create unique index "checkout_attempt_one_open" on "checkout_attempt" (hold_id) where status = 'open';`,
    )
    this.addSql(
      `create unique index "checkout_attempt_one_accepted" on "checkout_attempt" (hold_id) where status = 'accepted';`,
    )
    this.addSql(
      `create unique index "checkout_attempt_gateway_order" on "checkout_attempt" (provider, gateway_order_id);`,
    )
    // A replaced attempt can still be paid in another tab, so superseded -> accepted is allowed
    this
      .addSql(`create or replace function checkout_attempt_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'checkout_attempt rows can not be deleted'; end if;
        if (new.id, new.hold_id, new.cart_id, new.method, new.provider, new.amount_paise, new.currency, new.version, new.created_at)
          is distinct from (old.id, old.hold_id, old.cart_id, old.method, old.provider, old.amount_paise, old.currency, old.version, old.created_at)
          then raise exception 'what a checkout_attempt is for can not be changed'; end if;
        if old.gateway_order_id is not null and new.gateway_order_id is distinct from old.gateway_order_id
          then raise exception 'the gateway order of a checkout_attempt can not be changed'; end if;
        if new.status <> old.status and (old.status = 'accepted' or new.status = 'open')
          then raise exception 'checkout_attempt can not go from % to %', old.status, new.status; end if;
        return new;
      end $$;`)
    this.addSql(`create trigger checkout_attempt_rules before update or delete on "checkout_attempt"
      for each row execute function checkout_attempt_rules();`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "checkout_attempt" cascade;`)
    this.addSql(`drop function if exists checkout_attempt_rules();`)
  }
}
