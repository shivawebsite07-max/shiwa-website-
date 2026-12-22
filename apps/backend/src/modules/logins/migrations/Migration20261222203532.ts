import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** Login codes and customer sessions (Task 4.2). Generated, then the end was added by hand. */
export class Migration20261222203532 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "customer_session" ("id" text not null, "customer_id" text not null, "expires_at" timestamptz not null, "ended_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "customer_session_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_session_customer_id" ON "customer_session" ("customer_id") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_customer_session_deleted_at" ON "customer_session" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    this.addSql(
      `create table if not exists "login_code" ("id" text not null, "purpose" text check ("purpose" in ('login', 'add_contact')) not null, "channel" text check ("channel" in ('email', 'whatsapp')) not null, "receiver_hash" text not null, "ip_hash" text not null, "code_hash" text not null, "attempts" integer not null default 0, "expires_at" timestamptz not null, "used_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "login_code_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_login_code_deleted_at" ON "login_code" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written ----
    // The limits count rows by these
    this.addSql(
      `create index "IDX_login_code_receiver" on "login_code" (receiver_hash, created_at desc);`,
    )
    this.addSql(`create index "IDX_login_code_ip" on "login_code" (ip_hash, created_at desc);`)
    this.addSql(`create index "IDX_login_code_channel" on "login_code" (channel, created_at desc);`)
    // Only hashes fit, so no code, phone number or email can be saved here by mistake (rule 10)
    this.addSql(`alter table "login_code"
      add constraint "login_code_only_hashes" check (
        receiver_hash ~ '^[0-9a-f]{64}$' and ip_hash ~ '^[0-9a-f]{64}$' and code_hash ~ '^[0-9a-f]{64}$'),
      add constraint "login_code_attempts" check (attempts between 0 and 5);`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "customer_session" cascade;`)

    this.addSql(`drop table if exists "login_code" cascade;`)
  }
}
