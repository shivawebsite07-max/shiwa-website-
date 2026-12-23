import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Consent records, deletion requests and their audit log (Task 4.5). Generated, then the end of up() was added by hand. */
export class Migration20261222221041 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "consent_record" ("id" text not null, "position" serial, "customer_id" text null, "anonymous_id" text null, "purpose" text check ("purpose" in ('marketing_whatsapp', 'marketing_email', 'analytics_cookies', 'ads_cookies')) not null, "action" text check ("action" in ('given', 'withdrawn')) not null, "source" text check ("source" in ('checkout', 'account', 'banner', 'signup_form', 'deletion')) not null, "notice_version" text not null, "ip_hash" text null, "user_agent_hash" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "consent_record_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_consent_record_deleted_at" ON "consent_record" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "erasure_request" ("id" text not null, "customer_id" text not null, "customer_ids" jsonb not null, "status" text check ("status" in ('queued', 'erasing', 'done', 'blocked', 'failed')) not null default 'queued', "attempts" integer not null default 0, "sealed_contact" text null, "finished_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "erasure_request_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_erasure_request_deleted_at" ON "erasure_request" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "privacy_event" ("id" text not null, "position" serial, "event" text check ("event" in ('data_exported', 'deletion_requested', 'deletion_refused', 'deletion_done', 'deletion_failed', 'retention_run')) not null, "actor" text check ("actor" in ('customer', 'system')) not null, "customer_id" text null, "details" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "privacy_event_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_privacy_event_deleted_at" ON "privacy_event" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written constraints ----
    this.addSql(
      `create index "IDX_consent_record_customer" on "consent_record" (customer_id, purpose, position desc) where customer_id is not null;`,
    )
    this.addSql(
      `create index "IDX_consent_record_anonymous" on "consent_record" (anonymous_id, purpose, position desc) where anonymous_id is not null;`,
    )
    this.addSql(`alter table "consent_record"
      add constraint "consent_record_one_subject" check (num_nonnulls(customer_id, anonymous_id) = 1),
      add constraint "consent_record_only_hashes" check (
        ip_hash ~ '^[0-9a-f]{64}$' and user_agent_hash ~ '^[0-9a-f]{64}$');`)

    // One unfinished deletion per customer; a finished one keeps no contact
    this
      .addSql(`create unique index "IDX_erasure_request_unfinished" on "erasure_request" (customer_id)
      where status in ('queued', 'erasing', 'failed') and deleted_at is null;`)
    this.addSql(`alter table "erasure_request"
      add constraint "erasure_request_finished" check (
        (status in ('done', 'blocked')) = (finished_at is not null)
        and (status not in ('done', 'blocked') or sealed_contact is null)),
      add constraint "erasure_request_erasing" check (status not in ('erasing', 'done') or jsonb_array_length(customer_ids) > 0);`)

    // Consent rows are only added. Exception: while the customer's data is being deleted, rows may go and hashes be blanked.
    this
      .addSql(`create or replace function consent_record_is_final() returns trigger language plpgsql as $$
      begin
        if exists (select 1 from erasure_request r where r.status = 'erasing' and r.deleted_at is null
            and jsonb_exists(r.customer_ids, old.customer_id)) then
          if tg_op = 'DELETE' then return old; end if;
          if new.ip_hash is null and new.user_agent_hash is null
            and to_jsonb(new) - 'ip_hash' - 'user_agent_hash' = to_jsonb(old) - 'ip_hash' - 'user_agent_hash'
          then return new; end if;
        end if;
        raise exception 'consent_record rows can not be changed or deleted';
      end $$;`)
    this.addSql(`create trigger consent_record_is_final before update or delete on "consent_record"
      for each row execute function consent_record_is_final();`)
    this
      .addSql(`create or replace function privacy_event_is_final() returns trigger language plpgsql as $$
      begin raise exception 'privacy_event rows can not be changed or deleted'; end $$;`)
    this.addSql(`create trigger privacy_event_is_final before update or delete on "privacy_event"
      for each row execute function privacy_event_is_final();`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "consent_record" cascade;`)

    this.addSql(`drop table if exists "erasure_request" cascade;`)

    this.addSql(`drop table if exists "privacy_event" cascade;`)
    this.addSql(`drop function if exists consent_record_is_final();`)
    this.addSql(`drop function if exists privacy_event_is_final();`)
  }
}
