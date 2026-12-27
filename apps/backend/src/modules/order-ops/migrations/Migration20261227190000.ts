import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const stamps = `"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null`
const table = (name: string, columns: string): string =>
  `create table if not exists "${name}" ("id" text not null, ${columns}, ${stamps}, constraint "${name}_pkey" primary key ("id"));`
const TABLES = [
  "packing_record",
  "packed_piece",
  "proof_file",
  "return_request",
  "return_piece",
  "return_exchange",
]

/**
 * Packing records, returns and exchanges (Task 7.4; RX-01 to RX-06, AD-06, AD-19, AD-20; PRD §10, §11; T18, T19; ADR 0037). The database itself
 * makes sure that nothing is packed without its record, that a tag number exists once, that no more pieces come back than went out, and that
 * money for a return is only asked for after the check.
 */
export class Migration20261227190000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      table(
        "packing_record",
        `"order_id" text not null, "pieces" integer not null, "packed_by" text not null, "packed_at" timestamptz not null`,
      ),
    )
    this.addSql(
      table(
        "packed_piece",
        `"order_id" text not null, "order_line_id" text not null, "tag_number" text not null, "weight_dg" integer not null`,
      ),
    )
    this.addSql(
      table(
        "proof_file",
        `"order_id" text not null, "purpose" text check ("purpose" in ('packing', 'return', 'qc')) not null, "return_id" text null, "kind" text check ("kind" in ('photo', 'video')) not null, "type" text not null, "size_bytes" integer not null, "status" text check ("status" in ('waiting', 'sent', 'ready', 'refused', 'deleted')) not null default 'waiting', "problem" text null, "sent_by" text null, "sent_at" timestamptz null, "ready_at" timestamptz null, "tries" integer not null default 0, "next_try_at" timestamptz null`,
      ),
    )
    this.addSql(
      table(
        "return_request",
        `"order_id" text not null, "number" integer not null, "status" text check ("status" in ('requested', 'approved', 'rejected', 'received', 'checked', 'settled')) not null default 'requested', "at_fault" boolean not null, "fee_paise" integer not null, "credit_customer_id" text null, "note" text null, "decided_by" text null, "decided_at" timestamptz null, "refuse_reason" text null, "received_by" text null, "received_at" timestamptz null, "checked_by" text null, "checked_at" timestamptz null, "sent_back_by" text null, "sent_back_at" timestamptz null, "sent_back_note" text null, "problem" text check ("problem" in ('sold_out', 'refund_refused', 'pieces_paid_back')) null, "round" integer not null default 1, "settled_at" timestamptz null`,
      ),
    )
    this.addSql(
      table(
        "return_piece",
        `"return_id" text not null, "order_id" text not null, "order_line_id" text not null, "reason" text check ("reason" in ('damaged', 'wrong_item', 'quality', 'not_liked')) not null, "at_fault" boolean not null, "outcome" text check ("outcome" in ('exchange', 'store_credit', 'refund')) not null, "exchange_variant_id" text null, "value_paise" integer not null, "result" text check ("result" in ('passed', 'failed')) null, "problems" jsonb null, "tag_seen" text null, "packed_piece_id" text null, "weight_dg" integer null, "photos_match" boolean null, "check_note" text null, "restock" boolean null, "restocked_at" timestamptz null`,
      ),
    )
    this.addSql(
      table(
        "return_exchange",
        `"return_id" text not null, "round" integer not null, "status" text check ("status" in ('open', 'ordered', 'ended')) not null default 'open', "cart_id" text null, "credit_paise" integer not null, "expires_at" timestamptz not null, "told_at" timestamptz null, "order_id" text null`,
      ),
    )
    for (const name of TABLES) {
      this.addSql(
        `create index if not exists "IDX_${name}_deleted_at" on "${name}" ("deleted_at") where deleted_at is null;`,
      )
    }

    this
      .addSql(`alter table "packing_record" add constraint "packing_record_order" unique (order_id),
      add constraint "packing_record_pieces" check (pieces > 0);`)
    this.addSql(`alter table "packed_piece" add constraint "packed_piece_tag" unique (tag_number),
      add constraint "packed_piece_tag_form" check (tag_number ~ '^[A-Z0-9]{3,20}$'),
      add constraint "packed_piece_weight" check (weight_dg > 0);`)
    this.addSql(`create index "packed_piece_line" on "packed_piece" (order_line_id);`)
    this.addSql(`create index "packed_piece_order" on "packed_piece" (order_id);`)
    this.addSql(packingRules)
    this.addSql(packingComplete)
    for (const name of ["packing_record", "packed_piece"]) {
      this.addSql(
        `create trigger "${name}_rules" before insert or update or delete on "${name}" for each row execute function packing_rules();`,
      )
      // At the end of the step: a correction replaces the pieces one after the other
      this.addSql(
        `create constraint trigger "${name}_complete" after insert or update or delete on "${name}" deferrable initially deferred for each row execute function packing_complete();`,
      )
    }

    this.addSql(`create index "proof_file_order" on "proof_file" (order_id, purpose);`)
    this.addSql(
      `create index "proof_file_return" on "proof_file" (return_id) where return_id is not null;`,
    )
    this.addSql(
      `create index "proof_file_due" on "proof_file" (next_try_at) where status in ('waiting', 'sent');`,
    )

    this
      .addSql(`alter table "return_request" add constraint "return_request_number" unique (order_id, number),
      add constraint "return_request_fee" check (fee_paise >= 0 and (fee_paise = 0 or not at_fault)),
      add constraint "return_request_decided" check ((status = 'requested') = (decided_at is null) and (decided_at is null) = (decided_by is null)),
      add constraint "return_request_refused" check (status <> 'rejected' or refuse_reason is not null),
      add constraint "return_request_checked" check (status not in ('checked', 'settled') or (received_at is not null and checked_at is not null and checked_by is not null)),
      add constraint "return_request_settled" check ((status = 'settled') = (settled_at is not null));`)
    this.addSql(
      `create unique index "return_request_open" on "return_request" (order_id) where status not in ('rejected', 'settled');`,
    )
    this.addSql(`create index "return_request_status" on "return_request" (status, created_at);`)
    this.addSql(returnRules)
    this.addSql(
      `create trigger "return_request_rules" before insert or update or delete on "return_request" for each row execute function return_request_rules();`,
    )

    this
      .addSql(`alter table "return_piece" add constraint "return_piece_value" check (value_paise >= 0),
      add constraint "return_piece_refund" check (outcome <> 'refund' or at_fault),
      add constraint "return_piece_exchange" check (outcome = 'exchange' or exchange_variant_id is null),
      add constraint "return_piece_other" check (outcome <> 'exchange' or at_fault or exchange_variant_id is not null),
      add constraint "return_piece_passed" check (result is distinct from 'passed' or (packed_piece_id is not null and tag_seen is not null and weight_dg is not null and photos_match)),
      add constraint "return_piece_restocked" check (restocked_at is null or result = 'passed');`)
    this.addSql(`create index "return_piece_return" on "return_piece" (return_id);`)
    this.addSql(`create index "return_piece_line" on "return_piece" (order_line_id);`)
    // Each piece that we sent out can pass once
    this.addSql(
      `create unique index "return_piece_once" on "return_piece" (packed_piece_id) where result = 'passed';`,
    )
    this.addSql(pieceRules)
    this.addSql(
      `create trigger "return_piece_rules" before insert or update or delete on "return_piece" for each row execute function return_piece_rules();`,
    )

    this
      .addSql(`alter table "return_exchange" add constraint "return_exchange_round" unique (return_id, round),
      add constraint "return_exchange_credit" check (credit_paise > 0),
      add constraint "return_exchange_ordered" check ((status = 'ordered') = (order_id is not null));`)
    this.addSql(
      `create unique index "return_exchange_cart" on "return_exchange" (cart_id) where cart_id is not null;`,
    )

    this.addSql(refundNeedsCheck)
    this.addSql(
      `create trigger "refund_request_checked" before insert on "refund_request" for each row execute function refund_needs_check();`,
    )
    this.addSql(orderRules(true))
  }

  override async down(): Promise<void> {
    this.addSql(orderRules(false))
    this.addSql(`drop trigger if exists "refund_request_checked" on "refund_request";`)
    for (const name of [...TABLES].reverse()) {
      this.addSql(`drop table if exists "${name}" cascade;`)
    }
    for (const name of [
      "refund_needs_check",
      "return_piece_rules",
      "return_request_rules",
      "packing_complete",
      "packing_rules",
    ]) {
      this.addSql(`drop function if exists ${name}();`)
    }
  }
}

/** A mistake can be corrected as long as the parcel is in the shop. After that it is the proof of what was sent. */
const packingRules = `create or replace function packing_rules() returns trigger language plpgsql as $$
      declare place text; about text;
      begin
        about := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
        if tg_op = 'UPDATE' and new.order_id <> old.order_id then raise exception 'a packing record can not move to another order'; end if;
        select status into place from order_ops where order_id = about for update;
        if place is null or place not in ('paid', 'cod_confirmed', 'packed') then raise exception 'the packing record of an order that is % can not be changed', coalesce(place, 'unknown'); end if;
        return case when tg_op = 'DELETE' then old else new end;
      end $$;`
const packingComplete = `create or replace function packing_complete() returns trigger language plpgsql as $$
      declare about text; said integer; found integer; place text;
      begin
        about := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
        select pieces into said from packing_record where order_id = about;
        select count(*) into found from packed_piece where order_id = about;
        select status into place from order_ops where order_id = about;
        if coalesce(said, 0) <> found or (said is null and place = 'packed') then raise exception 'the packing record of an order must name every piece'; end if;
        return null;
      end $$;`

const returnRules = `create or replace function return_request_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' then raise exception 'return_request rows can not be deleted'; end if;
        if tg_op = 'INSERT' then
          if new.status <> 'requested' then raise exception 'a return starts as requested'; end if;
          return new;
        end if;
        if (new.id, new.order_id, new.number, new.at_fault, new.fee_paise, new.created_at) is distinct from (old.id, old.order_id, old.number, old.at_fault, old.fee_paise, old.created_at)
          then raise exception 'what a return is for can not be changed'; end if;
        if new.status <> old.status then
          if (old.status, new.status) not in (('requested', 'approved'), ('requested', 'rejected'), ('approved', 'received'), ('approved', 'rejected'),
              ('received', 'checked'), ('received', 'settled'), ('checked', 'settled'))
            then raise exception 'a return can not go from % to %', old.status, new.status; end if;
          if old.status = 'received' and exists (select 1 from return_piece where return_id = new.id and result is null)
            then raise exception 'every piece of a return must be checked'; end if;
          if old.status = 'received' and new.status = 'settled' and exists (select 1 from return_piece where return_id = new.id and result = 'passed')
            then raise exception 'pieces that have passed must be paid for first'; end if;
        end if;
        if new.sent_back_at is not null and not exists (select 1 from return_piece where return_id = new.id and result = 'failed')
          then raise exception 'only pieces that did not pass are sent back'; end if;
        return new;
      end $$;`

const pieceRules = `create or replace function return_piece_rules() returns trigger language plpgsql as $$
      declare packed integer; back integer; place text; about text;
      begin
        if tg_op = 'DELETE' then raise exception 'return_piece rows can not be deleted'; end if;
        if tg_op = 'INSERT' then
          if new.result is not null then raise exception 'a piece is checked after it has come back'; end if;
          -- One after the other for each order
          perform 1 from packing_record where order_id = new.order_id for update;
          select count(*) into packed from packed_piece where order_line_id = new.order_line_id and order_id = new.order_id;
          select count(*) into back from return_piece p join return_request r on r.id = p.return_id
            where p.order_line_id = new.order_line_id and r.status <> 'rejected' and p.result is distinct from 'failed';
          if back >= packed then raise exception 'more pieces than were sent can not come back'; end if;
          select order_id into about from return_request where id = new.return_id;
          if about is distinct from new.order_id then raise exception 'the return belongs to another order'; end if;
          return new;
        end if;
        if (new.id, new.return_id, new.order_id, new.order_line_id, new.reason, new.at_fault, new.value_paise, new.created_at)
          is distinct from (old.id, old.return_id, old.order_id, old.order_line_id, old.reason, old.at_fault, old.value_paise, old.created_at)
          then raise exception 'what a return is for can not be changed'; end if;
        if old.result is not null and (new.result, new.problems, new.tag_seen, new.packed_piece_id, new.weight_dg, new.photos_match, new.restock, new.check_note)
          is distinct from (old.result, old.problems, old.tag_seen, old.packed_piece_id, old.weight_dg, old.photos_match, old.restock, old.check_note)
          then raise exception 'the check of a piece can not be changed'; end if;
        select status into place from return_request where id = new.return_id;
        if old.result is null and new.result is not null and place <> 'received' then raise exception 'a piece is checked after it has come back'; end if;
        if (new.outcome, new.exchange_variant_id) is distinct from (old.outcome, old.exchange_variant_id) and place = 'settled'
          then raise exception 'this return is finished'; end if;
        return new;
      end $$;`

/** RX-06: no money and no credit for a return before its pieces were checked. The key of the refund names the return (src/returns/settle.ts). */
const refundNeedsCheck = `create or replace function refund_needs_check() returns trigger language plpgsql as $$
      begin
        if new.type = 'return_qc_passed' and not exists (select 1 from return_request r join return_piece p on p.return_id = r.id
            where r.id = split_part(new.key, '-', 2) and r.order_id = new.order_id and r.status = 'checked' and p.result = 'passed')
          then raise exception 'money for a return needs a piece that has passed the check'; end if;
        return new;
      end $$;`

/** The rules of Migration20261224221814, and from now on: a second return, a parcel that never comes back, and the packing record */
const orderRules = (
  withReturns: boolean,
): string => `create or replace function order_ops_rules() returns trigger language plpgsql as $$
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
            ('return_approved', 'return_received'),${
              withReturns
                ? `
            ('return_approved', 'return_rejected'),
            ('return_rejected', 'return_requested'), ('qc_failed', 'return_requested'),
            ('refunded', 'return_requested'), ('exchanged', 'return_requested'), ('store_credit', 'return_requested'),`
                : ""
            }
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
          then raise exception 'an order that must be checked can not be packed'; end if;${
            withReturns
              ? `
        -- Nothing leaves the shop without its tag numbers, weights and photos (AD-19)
        if tg_op = 'UPDATE' and new.status = 'packed' and old.status <> 'packed' and not exists (select 1 from packing_record where order_id = new.order_id)
          then raise exception 'an order needs its packing record first'; end if;`
              : ""
          }
        return new;
      end $$;`
