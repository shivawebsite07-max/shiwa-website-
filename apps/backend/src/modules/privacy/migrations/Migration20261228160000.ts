import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const guard = (
  visitors: string,
) => `create or replace function consent_record_is_final() returns trigger language plpgsql as $$
      begin
        ${visitors}
        if exists (select 1 from erasure_request r where r.status = 'erasing' and r.deleted_at is null
            and jsonb_exists(r.customer_ids, old.customer_id)) then
          if tg_op = 'DELETE' then return old; end if;
          if new.ip_hash is null and new.user_agent_hash is null
            and to_jsonb(new) - 'ip_hash' - 'user_agent_hash' = to_jsonb(old) - 'ip_hash' - 'user_agent_hash'
          then return new; end if;
        end if;
        raise exception 'consent_record rows can not be changed or deleted';
      end $$;`

/** The choice of a browser that we don't know may go after 12 months (Task 8.3; ADR 0042). A customer's never does by itself. */
export class Migration20261228160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      guard(
        `if tg_op = 'DELETE' and old.anonymous_id is not null and old.created_at < now() - interval '12 months' then return old; end if;`,
      ),
    )
  }

  override async down(): Promise<void> {
    this.addSql(guard(""))
  }
}
