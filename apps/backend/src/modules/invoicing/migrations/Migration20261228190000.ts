import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * When everything of a sale has gone back, the goodwill that was paid before is taken into the last credit note, so none of its GST stays declared (review
 * of Phase 8, finding 5; ADR 0040, 8). That note is then worth more than the money that goes back with it; as money the goodwill still counts once.
 */
export class Migration20261228190000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table "credit_note" add column if not exists "goodwill_before_paise" bigint not null default 0;`,
    )
    this.addSql(
      `alter table "credit_note" add constraint "credit_note_goodwill_before" check (goodwill_before_paise >= 0 and goodwill_before_paise < total_paise and (reduces_gst or goodwill_before_paise = 0));`,
    )
    this.addSql(
      rules(
        `select coalesce(sum(total_paise - goodwill_before_paise), 0), coalesce(sum(case when reduces_gst then 0 else total_paise end - goodwill_before_paise), 0)
          into before, goodwill from credit_note where invoice_id = new.invoice_id;
        if new.goodwill_before_paise > goodwill then raise exception 'so much goodwill was not given'; end if;`,
        "new.total_paise - new.goodwill_before_paise",
      ),
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      rules(
        "select coalesce(sum(total_paise), 0) into before from credit_note where invoice_id = new.invoice_id;",
        "new.total_paise",
      ),
    )
    this.addSql(
      `alter table "credit_note" drop constraint if exists "credit_note_goodwill_before", drop column if exists "goodwill_before_paise";`,
    )
  }
}

/** The rules of Migration20261228103000, with another sum of what went back before */
const rules = (
  sumBefore: string,
  now: string,
): string => `create or replace function credit_note_rules() returns trigger language plpgsql as $$
      declare of_order text; most bigint; before bigint; goodwill bigint;
      begin
        select order_id, total_paise into of_order, most from invoice where id = new.invoice_id for update;
        if not found or of_order <> new.order_id then raise exception 'a credit note needs the invoice of its order'; end if;
        ${sumBefore}
        if before + ${now} > most then raise exception 'more than the invoice can not be credited'; end if;
        insert into credit_note_series (id, series, last_number) values ('cser_' || replace(gen_random_uuid()::text, '-', ''), new.series, 1)
          on conflict (series) do update set last_number = credit_note_series.last_number + 1, updated_at = now()
          returning last_number into new.number;
        new.number_text := 'CN/' || new.series || '/' || lpad(new.number::text, greatest(6, length(new.number::text)), '0');
        return new;
      end $$;`
