import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const REASONS =
  "'duplicate_payment', 'paid_but_sold', 'paid_too_late', 'paid_coupon_used', 'order_cancelled'"
const EXCEPTIONS =
  "'duplicate_payment', 'paid_but_sold', 'paid_too_late', 'paid_coupon_used', 'payment_mismatch', 'unknown_payment', 'order_total_differs'"

/**
 * Refunds with approval, tries and an end (Task 7.2; PRD §11; T36; ADR 0035). Requests from before were made by the shop's own rules, so they
 * need no approval; those that the owner had marked as sent stay finished and are never sent again.
 */
export class Migration20261227160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`drop trigger if exists refund_request_rules on "refund_request";`)
    this
      .addSql(`alter table "refund_request" drop constraint if exists "refund_request_reason_check",
      drop constraint if exists "refund_request_status_check", drop constraint if exists "refund_request_done";`)
    this.addSql(`alter table "refund_request"
      add column if not exists "type" text null, add column if not exists "note" text null, add column if not exists "computed_amount_paise" bigint null,
      add column if not exists "pieces" jsonb not null default '[]', add column if not exists "approval" text null,
      add column if not exists "requested_by" text null, add column if not exists "approved_by" text null, add column if not exists "approved_at" timestamptz null,
      add column if not exists "rejected_by" text null, add column if not exists "rejected_at" timestamptz null, add column if not exists "reject_reason" text null,
      add column if not exists "attempts" integer not null default 0, add column if not exists "failures" integer not null default 0,
      add column if not exists "next_try_at" timestamptz null, add column if not exists "started_at" timestamptz null, add column if not exists "sent_at" timestamptz null,
      add column if not exists "told_at" timestamptz null, add column if not exists "utr" text null, add column if not exists "last_error" text null,
      add column if not exists "failed_refund_ids" jsonb not null default '[]';`)
    this
      .addSql(`update "refund_request" set approval = 'none', computed_amount_paise = amount_paise,
      type = case reason when 'duplicate_payment' then 'auto_double_payment' when 'order_cancelled' then 'auto_cancel' else 'auto_late_payment' end,
      next_try_at = case when status = 'requested' then now() end,
      told_at = done_at,
      status = case status when 'done' then 'completed' else 'approved' end where type is null;`)
    this
      .addSql(`alter table "refund_request" alter column "type" set not null, alter column "approval" set not null, alter column "pieces" drop default,
      add constraint "refund_request_reason_check" check ("reason" in (${REASONS}, 'returned', 'undelivered', 'goodwill')),
      add constraint "refund_request_type_check" check ("type" in ('auto_cancel', 'auto_double_payment', 'auto_late_payment', 'return_qc_passed', 'goodwill', 'partial')),
      add constraint "refund_request_approval_check" check ("approval" in ('none', 'one', 'two')),
      add constraint "refund_request_status_check" check ("status" in ('requested', 'approved', 'rejected', 'started', 'completed', 'failed')),
      add constraint "refund_request_done" check ((status = 'completed') = (done_at is not null)),
      add constraint "refund_request_approved" check (status in ('requested', 'rejected') or (approval = 'none') = (approved_by is null)),
      add constraint "refund_request_automatic" check ((approval = 'none') = (type like 'auto\\_%')),
      add constraint "refund_request_two_people" check (approval <> 'two' or approved_by is null or (requested_by is not null and approved_by <> requested_by)),
      add constraint "refund_request_rejected" check ((status = 'rejected') = (rejected_by is not null and length(trim(coalesce(reject_reason, ''))) >= 3)),
      add constraint "refund_request_other_amount" check (amount_paise = coalesce(computed_amount_paise, -1) or length(trim(coalesce(note, ''))) >= 3),
      add constraint "refund_request_pieces" check (jsonb_typeof(pieces) = 'array');`)
    this.addSql(
      `create unique index "refund_request_gateway" on "refund_request" (gateway_refund_id) where gateway_refund_id is not null;`,
    )
    this.addSql(
      `create index "refund_request_due" on "refund_request" (next_try_at) where next_try_at is not null;`,
    )
    this.addSql(`create index "refund_request_order" on "refund_request" (order_id);`)
    this
      .addSql(`create or replace function refund_request_rules() returns trigger language plpgsql as $$
      declare paid bigint; asked bigint;
      begin
        if tg_op = 'DELETE' then raise exception 'refund_request rows can not be deleted'; end if;
        if tg_op = 'UPDATE' then
          if (new.id, new.key, new.type, new.reason, new.note, new.provider, new.payment_id, new.order_id, new.amount_paise, new.computed_amount_paise, new.pieces,
              new.requested_by, new.created_at)
            is distinct from (old.id, old.key, old.type, old.reason, old.note, old.provider, old.payment_id, old.order_id, old.amount_paise, old.computed_amount_paise, old.pieces,
              old.requested_by, old.created_at)
            then raise exception 'what a refund_request is for can not be changed'; end if;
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
      end $$;`)
    this.addSql(
      `create trigger refund_request_rules before insert or update or delete on "refund_request" for each row execute function refund_request_rules();`,
    )
    this.addSql(
      `alter table "checkout_exception" drop constraint if exists "checkout_exception_type_check";`,
    )
    this.addSql(
      `alter table "checkout_exception" add constraint "checkout_exception_type_check" check ("type" in (${EXCEPTIONS}, 'refund_without_request'));`,
    )
  }

  /** Requests of the new kinds stay. The older code only knows "requested" and "done". */
  override async down(): Promise<void> {
    this.addSql(`drop trigger if exists refund_request_rules on "refund_request";`)
    this.addSql(
      `drop index if exists "refund_request_gateway", "refund_request_due", "refund_request_order";`,
    )
    this
      .addSql(`alter table "refund_request" drop constraint if exists "refund_request_reason_check", drop constraint if exists "refund_request_type_check",
      drop constraint if exists "refund_request_approval_check", drop constraint if exists "refund_request_status_check", drop constraint if exists "refund_request_done",
      drop constraint if exists "refund_request_approved", drop constraint if exists "refund_request_automatic", drop constraint if exists "refund_request_two_people",
      drop constraint if exists "refund_request_rejected", drop constraint if exists "refund_request_other_amount", drop constraint if exists "refund_request_pieces";`)
    this.addSql(
      `update "refund_request" set status = case status when 'completed' then 'done' else 'requested' end;`,
    )
    this
      .addSql(`alter table "refund_request" drop column if exists "type", drop column if exists "note", drop column if exists "computed_amount_paise",
      drop column if exists "pieces", drop column if exists "approval", drop column if exists "requested_by", drop column if exists "approved_by",
      drop column if exists "approved_at", drop column if exists "rejected_by", drop column if exists "rejected_at", drop column if exists "reject_reason",
      drop column if exists "attempts", drop column if exists "failures", drop column if exists "next_try_at", drop column if exists "started_at",
      drop column if exists "sent_at", drop column if exists "told_at", drop column if exists "utr", drop column if exists "last_error",
      drop column if exists "failed_refund_ids";`)
    this
      .addSql(`alter table "refund_request" add constraint "refund_request_reason_check" check ("reason" in (${REASONS})) not valid,
      add constraint "refund_request_status_check" check ("status" in ('requested', 'done')),
      add constraint "refund_request_done" check ((status = 'done') = (done_at is not null));`)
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
    this.addSql(
      `alter table "checkout_exception" drop constraint if exists "checkout_exception_type_check";`,
    )
    this.addSql(
      `alter table "checkout_exception" add constraint "checkout_exception_type_check" check ("type" in (${EXCEPTIONS})) not valid;`,
    )
  }
}
