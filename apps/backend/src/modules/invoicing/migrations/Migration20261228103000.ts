import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * GST invoices and credit notes (Task 8.1; AD-05, OP-03; PRD §20; ADR 0040). The tables are generated, with BIGINT for amounts; the rules by hand.
 */
export class Migration20261228103000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "credit_note" ("id" text not null, "series" text not null, "number" integer not null, "number_text" text not null, "issued_at" timestamptz not null, "invoice_id" text not null, "order_id" text not null, "source" text not null, "reason" text check ("reason" in ('cancelled', 'returned', 'undelivered', 'refund', 'goodwill')) not null, "reduces_gst" boolean not null, "taxable_paise" bigint not null, "cgst_paise" bigint not null, "sgst_paise" bigint not null, "igst_paise" bigint not null, "tax_paise" bigint not null, "total_paise" bigint not null, "total_in_words" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "credit_note_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_credit_note_deleted_at" ON "credit_note" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `create table if not exists "credit_note_line" ("id" text not null, "credit_note_id" text not null, "position" integer not null, "invoice_line_id" text null, "description" text not null, "hsn_sac" text null, "quantity" integer not null, "gst_rate_bp" integer not null, "taxable_paise" bigint not null, "cgst_paise" bigint not null, "sgst_paise" bigint not null, "igst_paise" bigint not null, "tax_paise" bigint not null, "total_paise" bigint not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "credit_note_line_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_credit_note_line_deleted_at" ON "credit_note_line" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `create table if not exists "credit_note_series" ("id" text not null, "series" text not null, "last_number" integer not null default 0, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "credit_note_series_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_credit_note_series_deleted_at" ON "credit_note_series" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `create table if not exists "invoice" ("id" text not null, "order_id" text not null, "series" text not null, "number" integer not null, "number_text" text not null, "issued_at" timestamptz not null, "order_number" text not null, "ordered_at" timestamptz not null, "seller" jsonb not null, "buyer" jsonb not null, "ship_to" jsonb null, "buyer_gstin" text null, "place_of_supply" text not null, "supply" text check ("supply" in ('intra_state', 'inter_state')) not null, "payment_method" text check ("payment_method" in ('online', 'cod')) not null, "store_credit_paise" bigint not null default 0, "tax_identity" text check ("tax_identity" in ('pan', 'form97')) null, "needs_eway_bill" boolean not null default false, "gross_paise" bigint not null, "discount_paise" bigint not null, "taxable_paise" bigint not null, "cgst_paise" bigint not null, "sgst_paise" bigint not null, "igst_paise" bigint not null, "tax_paise" bigint not null, "total_paise" bigint not null, "total_in_words" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "invoice_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_invoice_deleted_at" ON "invoice" ("deleted_at") WHERE deleted_at IS NULL;`,
    )
    this.addSql(
      `create table if not exists "invoice_line" ("id" text not null, "invoice_id" text not null, "position" integer not null, "kind" text check ("kind" in ('product', 'shipping', 'gift_wrap', 'cod_fee')) not null, "order_line_id" text null, "description" text not null, "product_code" text null, "hsn_sac" text not null, "quantity" integer not null, "unit_price_paise" bigint not null, "gross_paise" bigint not null, "discount_paise" bigint not null, "taxable_paise" bigint not null, "gst_rate_bp" integer not null, "cgst_paise" bigint not null, "sgst_paise" bigint not null, "igst_paise" bigint not null, "tax_paise" bigint not null, "total_paise" bigint not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "invoice_line_pkey" primary key ("id"));`,
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_invoice_line_deleted_at" ON "invoice_line" ("deleted_at") WHERE deleted_at IS NULL;`,
    )

    // ---- Hand-written from here on ----
    // Nothing here is ever changed or deleted. A wrong invoice is corrected with a credit note
    this
      .addSql(`create or replace function tax_document_is_final() returns trigger language plpgsql as $$
      begin raise exception '% rows can not be changed or deleted', tg_table_name; end $$;`)
    for (const table of ["invoice", "invoice_line", "credit_note", "credit_note_line"]) {
      this.addSql(
        `create trigger "${table}_final" before update or delete on "${table}" for each row execute function tax_document_is_final();`,
      )
    }

    // ---- Invoices ----
    this.addSql(`alter table "invoice" add constraint "invoice_order" unique (order_id),
      add constraint "invoice_once" unique (series, number),
      add constraint "invoice_number_text" unique (number_text),
      add constraint "invoice_number_form" check (number > 0 and series ~ '^[0-9]{2}-[0-9]{2}$' and number_text ~ '^SJ/[0-9]{2}-[0-9]{2}/[0-9]{6,7}$'),
      add constraint "invoice_place" check (place_of_supply ~ '^[0-9]{2}$' and (supply = 'intra_state') = (place_of_supply = seller->>'state_code')),
      add constraint "invoice_store_credit" check (store_credit_paise between 0 and total_paise),
      ${AMOUNTS("invoice")};`)
    this.addSql(`create index "invoice_issued" on "invoice" (issued_at, id);`)
    this
      .addSql(`alter table "invoice_line" add constraint "invoice_line_invoice" foreign key (invoice_id) references "invoice" (id),
      add constraint "invoice_line_position" unique (invoice_id, position),
      add constraint "invoice_line_quantity" check (quantity > 0 and unit_price_paise >= 0 and gross_paise = unit_price_paise * quantity),
      add constraint "invoice_line_product" check ((kind = 'product') = (order_line_id is not null)),
      add constraint "invoice_line_rate" check (gst_rate_bp between 0 and 10000 and hsn_sac ~ '^[0-9]{4,8}$'),
      ${AMOUNTS("invoice_line")};`)
    // The number is the one that the counter gave to this order (src/modules/order-ops)
    this.addSql(`create or replace function invoice_rules() returns trigger language plpgsql as $$
      begin
        if not exists (select 1 from invoice_number n where n.order_id = new.order_id and n.series = new.series and n.number = new.number)
          then raise exception 'invoice % does not have the number of its order', new.number_text; end if;
        if new.number_text <> 'SJ/' || new.series || '/' || lpad(new.number::text, greatest(6, length(new.number::text)), '0')
          then raise exception 'invoice % is not written like its number', new.number_text; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger "invoice_rules" before insert on "invoice" for each row execute function invoice_rules();`,
    )
    this.addSql(sumsFunction("invoice", "invoice_line", "invoice_id", ["gross", "discount"]))

    // ---- Credit notes: numbers without gaps, as for invoices ----
    this
      .addSql(`alter table "credit_note_series" add constraint "credit_note_series_series" unique (series),
      add constraint "credit_note_series_name" check (series ~ '^[0-9]{2}-[0-9]{2}$');`)
    this
      .addSql(`create or replace function credit_note_series_rules() returns trigger language plpgsql as $$
      begin
        if tg_op = 'DELETE' or pg_trigger_depth() < 2 then raise exception 'credit_note_series only counts together with a credit note'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger "credit_note_series_rules" before insert or update or delete on "credit_note_series" for each row execute function credit_note_series_rules();`,
    )
    this
      .addSql(`alter table "credit_note" add constraint "credit_note_invoice" foreign key (invoice_id) references "invoice" (id),
      add constraint "credit_note_once" unique (series, number),
      add constraint "credit_note_number_text" unique (number_text),
      add constraint "credit_note_source" unique (source),
      add constraint "credit_note_source_form" check (source ~ '^(refund|refused):[A-Za-z0-9_]+$'),
      add constraint "credit_note_total" check (total_paise > 0),
      ${CREDITED("credit_note", "reduces_gst")};`)
    this.addSql(`create index "credit_note_of_invoice" on "credit_note" (invoice_id);`)
    this.addSql(`create index "credit_note_issued" on "credit_note" (issued_at, id);`)
    // Never more than the invoice. Whoever writes one holds the invoice, so two at once can't both see enough room
    this
      .addSql(`create or replace function credit_note_rules() returns trigger language plpgsql as $$
      declare of_order text; most bigint; before bigint;
      begin
        select order_id, total_paise into of_order, most from invoice where id = new.invoice_id for update;
        if not found or of_order <> new.order_id then raise exception 'a credit note needs the invoice of its order'; end if;
        select coalesce(sum(total_paise), 0) into before from credit_note where invoice_id = new.invoice_id;
        if before + new.total_paise > most then raise exception 'more than the invoice can not be credited'; end if;
        insert into credit_note_series (id, series, last_number) values ('cser_' || replace(gen_random_uuid()::text, '-', ''), new.series, 1)
          on conflict (series) do update set last_number = credit_note_series.last_number + 1, updated_at = now()
          returning last_number into new.number;
        new.number_text := 'CN/' || new.series || '/' || lpad(new.number::text, greatest(6, length(new.number::text)), '0');
        return new;
      end $$;`)
    this.addSql(
      `create trigger "credit_note_rules" before insert on "credit_note" for each row execute function credit_note_rules();`,
    )
    this
      .addSql(`alter table "credit_note_line" add constraint "credit_note_line_note" foreign key (credit_note_id) references "credit_note" (id),
      add constraint "credit_note_line_of" foreign key (invoice_line_id) references "invoice_line" (id),
      add constraint "credit_note_line_position" unique (credit_note_id, position),
      add constraint "credit_note_line_quantity" check (quantity >= 0),
      add constraint "credit_note_line_total" check (total_paise > 0),
      ${CREDITED("credit_note_line", "invoice_line_id is not null")};`)
    this.addSql(
      `create index "credit_note_line_of_line" on "credit_note_line" (invoice_line_id) where invoice_line_id is not null;`,
    )
    this
      .addSql(`create or replace function credit_note_line_rules() returns trigger language plpgsql as $$
      declare note credit_note; line invoice_line; done record;
      begin
        select * into note from credit_note where id = new.credit_note_id;
        if note.reduces_gst <> (new.invoice_line_id is not null) then raise exception 'a credit note that reduces GST names the lines of its invoice'; end if;
        if new.invoice_line_id is null then return new; end if;
        select * into line from invoice_line where id = new.invoice_line_id;
        if line.invoice_id <> note.invoice_id or line.gst_rate_bp <> new.gst_rate_bp then raise exception 'this line is not on the invoice'; end if;
        select coalesce(sum(quantity), 0) as quantity, coalesce(sum(total_paise), 0) as total, coalesce(sum(taxable_paise), 0) as taxable,
          coalesce(sum(cgst_paise), 0) as cgst, coalesce(sum(sgst_paise), 0) as sgst, coalesce(sum(igst_paise), 0) as igst
          into done from credit_note_line where invoice_line_id = new.invoice_line_id;
        if done.quantity + new.quantity > line.quantity or done.total + new.total_paise > line.total_paise or done.taxable + new.taxable_paise > line.taxable_paise
          or done.cgst + new.cgst_paise > line.cgst_paise or done.sgst + new.sgst_paise > line.sgst_paise or done.igst + new.igst_paise > line.igst_paise
          then raise exception 'more than a line of the invoice can not be credited'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger "credit_note_line_rules" before insert on "credit_note_line" for each row execute function credit_note_line_rules();`,
    )
    this.addSql(sumsFunction("credit_note", "credit_note_line", "credit_note_id", []))
    for (const [head, line] of [
      ["invoice", "invoice_line"],
      ["credit_note", "credit_note_line"],
    ]) {
      for (const table of [head, line]) {
        this.addSql(
          `create constraint trigger "${table}_sums" after insert on "${table}" deferrable initially deferred for each row execute function ${head}_sums();`,
        )
      }
    }
  }

  override async down(): Promise<void> {
    for (const table of [
      "credit_note_line",
      "credit_note",
      "credit_note_series",
      "invoice_line",
      "invoice",
    ]) {
      this.addSql(`drop table if exists "${table}" cascade;`)
    }
    for (const name of [
      "tax_document_is_final",
      "invoice_rules",
      "invoice_sums",
      "credit_note_series_rules",
      "credit_note_rules",
      "credit_note_line_rules",
      "credit_note_sums",
    ]) {
      this.addSql(`drop function if exists ${name}();`)
    }
  }
}

/** Everything adds up, and nothing is below zero */
const AMOUNTS = (table: string): string => `add constraint "${table}_amounts" check (
        least(gross_paise, discount_paise, total_paise, taxable_paise, tax_paise, cgst_paise, sgst_paise, igst_paise) >= 0
        and gross_paise - discount_paise = total_paise and taxable_paise + tax_paise = total_paise
        and cgst_paise + sgst_paise + igst_paise = tax_paise and (igst_paise = 0 or cgst_paise + sgst_paise = 0))`

/** The same for a credit note. One that leaves the GST alone has no taxable value and no tax */
const CREDITED = (
  table: string,
  reducesGst: string,
): string => `add constraint "${table}_amounts" check (
        least(taxable_paise, tax_paise, cgst_paise, sgst_paise, igst_paise) >= 0
        and cgst_paise + sgst_paise + igst_paise = tax_paise and (igst_paise = 0 or cgst_paise + sgst_paise = 0)
        and taxable_paise + tax_paise = case when ${reducesGst} then total_paise else 0 end)`

/** At the end of the transaction: the document is exactly the sum of its lines, and has at least one */
const sumsFunction = (head: string, line: string, key: string, more: string[]): string => {
  const names = [...more, "taxable", "cgst", "sgst", "igst", "tax", "total"].map(
    (name) => `${name}_paise`,
  )
  return `create or replace function ${head}_sums() returns trigger language plpgsql as $$
      declare of_id text;
      begin
        of_id := case when tg_table_name = '${head}' then to_jsonb(new)->>'id' else to_jsonb(new)->>'${key}' end;
        if not exists (select 1 from ${head} h join (select ${names.map((name) => `sum(${name}) as ${name}`).join(", ")} from ${line} where ${key} = of_id) l
          on (${names.map((name) => `l.${name}`).join(", ")}) = (${names.map((name) => `h.${name}`).join(", ")}) where h.id = of_id)
          then raise exception '${head} % is not the sum of its lines', of_id; end if;
        return null;
      end $$;`
}
