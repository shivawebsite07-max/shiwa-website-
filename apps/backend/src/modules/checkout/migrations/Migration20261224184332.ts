import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Log of payment webhooks (Task 6.3, ADR 0024, section 4). Generated; BIGINT and the end of up() by hand. */
export class Migration20261224184332 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "payment_event" ("id" text not null, "provider" text not null, "event_id" text not null, "type" text not null, "payload_hash" text not null, "payment_id" text null, "gateway_order_id" text null, "refund_id" text null, "dispute_id" text null, "amount_paise" bigint null, "event_created_at" timestamptz null, "status" text check ("status" in ('open', 'done', 'failed')) not null default 'open', "result" text null, "attempts" integer not null default 0, "next_try_at" timestamptz null, "processed_at" timestamptz null, "last_error" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "payment_event_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_payment_event_deleted_at" ON "payment_event" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written ----
    // Doesn't look at "deleted_at", so hiding a row can't make an event happen twice (rule 4)
    this.addSql(`alter table "payment_event"
      alter column next_try_at set default now(),
      add constraint "payment_event_once" unique (provider, event_id),
      add constraint "payment_event_amount" check (amount_paise >= 0),
      add constraint "payment_event_state" check (
        (status = 'open' and next_try_at is not null and processed_at is null)
        or (status <> 'open' and next_try_at is null and processed_at is not null));`)
    this.addSql(
      `create index "payment_event_due" on "payment_event" (next_try_at) where status = 'open';`,
    )
    this.addSql(`create index "payment_event_payment" on "payment_event" (payment_id);`)
    this.addSql(`create index "payment_event_received" on "payment_event" (created_at);`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "payment_event" cascade;`)
  }
}
