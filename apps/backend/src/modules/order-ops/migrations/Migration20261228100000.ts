import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * An invoice number is only taken together with its invoice (Task 8.1; AD-05; rule 5; ADR 0040): otherwise there would be a gap in the invoices. Looked at
 * when the transaction ends. Numbers from
 * before get their invoices from the minute job (`writeMissingInvoices`).
 */
export class Migration20261228100000 extends Migration {
  override async up(): Promise<void> {
    this
      .addSql(`create or replace function invoice_number_used() returns trigger language plpgsql as $$
      begin
        if not exists (select 1 from invoice i where i.order_id = new.order_id and i.series = new.series and i.number = new.number)
          then raise exception 'invoice number % of % has no invoice', new.number, new.series; end if;
        return null;
      end $$;`)
    this.addSql(
      `create constraint trigger "invoice_number_used" after insert on "invoice_number" deferrable initially deferred for each row execute function invoice_number_used();`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop trigger if exists "invoice_number_used" on "invoice_number";`)
    this.addSql(`drop function if exists invoice_number_used();`)
  }
}
