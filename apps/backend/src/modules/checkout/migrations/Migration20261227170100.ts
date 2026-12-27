import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const OUTCOMES =
  "'accepted', 'duplicate', 'sold_out', 'too_late', 'coupon_used', 'mismatch', 'unknown'"

/**
 * An order may be paid with store credit alone (Task 7.3; ADR 0036): then there is nothing left to pay, and no payment at Razorpay. And
 * "credit_used", for a payment whose store credit was used elsewhere in the meantime.
 */
export class Migration20261227170100 extends Migration {
  override async up(): Promise<void> {
    this
      .addSql(`alter table "checkout_attempt" drop constraint if exists "checkout_attempt_amount", drop constraint if exists "checkout_attempt_provider",
      add constraint "checkout_attempt_amount" check (amount_paise > 0 or (amount_paise = 0 and method = 'online')),
      add constraint "checkout_attempt_provider" check ((method = 'online' and amount_paise > 0) = (provider is not null));`)
    this.addSql(holdRules("(method = 'cod' or amount_paise = 0)"))
    this
      .addSql(`alter table "gateway_payment" drop constraint if exists "gateway_payment_outcome_check",
      add constraint "gateway_payment_outcome_check" check ("outcome" in (${OUTCOMES}, 'credit_used'));`)
    this.addSql(`drop index if exists "gateway_payment_to_tell";`)
    this.addSql(
      `create index "gateway_payment_to_tell" on "gateway_payment" (updated_at) where announced_at is null and outcome in ('duplicate', 'sold_out', 'too_late', 'coupon_used', 'credit_used');`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "gateway_payment_to_tell";`)
    this.addSql(
      `create index "gateway_payment_to_tell" on "gateway_payment" (updated_at) where announced_at is null and outcome in ('duplicate', 'sold_out', 'too_late', 'coupon_used');`,
    )
    this
      .addSql(`alter table "gateway_payment" drop constraint if exists "gateway_payment_outcome_check",
      add constraint "gateway_payment_outcome_check" check ("outcome" in (${OUTCOMES})) not valid;`)
    this.addSql(holdRules("method = 'cod'"))
    this
      .addSql(`alter table "checkout_attempt" drop constraint if exists "checkout_attempt_amount", drop constraint if exists "checkout_attempt_provider",
      add constraint "checkout_attempt_amount" check (amount_paise > 0) not valid,
      add constraint "checkout_attempt_provider" check ((method = 'online') = (provider is not null)) not valid;`)
  }
}

/** The rules of Migration20261224221609. `withoutGateway`: what counts as ordered without a payment at Razorpay */
const holdRules = (
  withoutGateway: string,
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
          then raise exception 'checkout_hold can not go from % to %', old.status, new.status; end if;
        if new.revives_hold_id is distinct from old.revives_hold_id
          then raise exception 'what a checkout_hold is for can not be changed'; end if;
        if new.status = 'closed' and old.status <> 'closed'
            and exists (select 1 from gateway_payment where hold_id = new.id and outcome = 'accepted')
          then raise exception 'a checkout_hold that is paid can not be closed'; end if;
        if new.status = 'converted' and old.status <> 'converted'
            and not exists (select 1 from gateway_payment where hold_id = new.id and outcome = 'accepted')
            and not exists (select 1 from checkout_attempt where hold_id = new.id and status = 'accepted' and ${withoutGateway})
          then raise exception 'an order needs a payment or cash on delivery'; end if;
        return new;
      end $$;`
