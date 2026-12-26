import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Corrections after the second audit of Phases 1 to 5 (docs/adr/0033): a replaced attempt keeps the end of its own 15 minutes, a hold knows
 * since when its person has had the pieces, and "coupon_used" for a payment whose coupon was used elsewhere in the meantime. Going back says
 * "not valid": rows that already have the new word stay, because this table is never deleted from.
 */
export class Migration20261226145627 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "gateway_payment" drop constraint if exists "gateway_payment_outcome_check";`,
    )

    this.addSql(
      `alter table if exists "checkout_attempt" add column if not exists "held_until" timestamptz null;`,
    )

    this.addSql(
      `alter table if exists "checkout_hold" add column if not exists "held_since" timestamptz null;`,
    )

    this.addSql(
      `alter table if exists "gateway_payment" add constraint "gateway_payment_outcome_check" check("outcome" in ('accepted', 'duplicate', 'sold_out', 'too_late', 'coupon_used', 'mismatch', 'unknown'));`,
    )

    // ---- Hand-written ----
    // Replaced before today: nobody wrote down its last tap, but that was at most 15 minutes before its end and never after it was replaced
    this
      .addSql(`update "checkout_attempt" a set held_until = least(h.expires_at, a.superseded_at + interval '15 minutes')
      from "checkout_hold" h where h.id = a.hold_id and a.status = 'superseded' and a.superseded_at is not null;`)
    this.addSql(attemptRules(true))
    this.addSql(`drop index if exists "gateway_payment_to_tell";`)
    this.addSql(
      `create index "gateway_payment_to_tell" on "gateway_payment" (updated_at) where announced_at is null and outcome in ('duplicate', 'sold_out', 'too_late', 'coupon_used');`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "gateway_payment_to_tell";`)
    this.addSql(
      `create index "gateway_payment_to_tell" on "gateway_payment" (updated_at) where announced_at is null and outcome in ('duplicate', 'sold_out', 'too_late');`,
    )
    this.addSql(attemptRules(false))
    this.addSql(
      `alter table if exists "gateway_payment" drop constraint if exists "gateway_payment_outcome_check";`,
    )

    this.addSql(`alter table if exists "checkout_attempt" drop column if exists "held_until";`)

    this.addSql(`alter table if exists "checkout_hold" drop column if exists "held_since";`)

    this.addSql(
      `alter table if exists "gateway_payment" add constraint "gateway_payment_outcome_check" check("outcome" in ('accepted', 'duplicate', 'sold_out', 'too_late', 'mismatch', 'unknown')) not valid;`,
    )
  }
}

/** The rules of Migration20261224214531, and from now on: the own end of a replaced attempt is written once */
const attemptRules = (
  withEnd: boolean,
): string => `create or replace function checkout_attempt_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'checkout_attempt rows can not be deleted'; end if;
        if (new.id, new.hold_id, new.cart_id, new.method, new.provider, new.amount_paise, new.currency, new.version, new.created_at)
          is distinct from (old.id, old.hold_id, old.cart_id, old.method, old.provider, old.amount_paise, old.currency, old.version, old.created_at)
          then raise exception 'what a checkout_attempt is for can not be changed'; end if;
        if old.gateway_order_id is not null and new.gateway_order_id is distinct from old.gateway_order_id
          then raise exception 'the gateway order of a checkout_attempt can not be changed'; end if;
        if new.status <> old.status and (old.status = 'accepted' or new.status = 'open')
          then raise exception 'checkout_attempt can not go from % to %', old.status, new.status; end if;
        if new.snapshot is distinct from old.snapshot
          then raise exception 'the snapshot of a checkout_attempt can not be changed'; end if;
        if new.buyer is not null and new.buyer is distinct from old.buyer
          then raise exception 'the buyer of a checkout_attempt can only be emptied'; end if;
        if old.session_id is not null and new.session_id is distinct from old.session_id
          then raise exception 'the session of a checkout_attempt can not be changed'; end if;${
            withEnd
              ? `
        if old.held_until is not null and new.held_until is distinct from old.held_until
          then raise exception 'the end of a checkout_attempt can not be changed'; end if;`
              : ""
          }
        return new;
      end $$;`
