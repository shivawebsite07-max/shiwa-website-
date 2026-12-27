import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Money and store credit of one return are decided one by one (review of Phase 7; ADR 0039). Was one of them refused, only its pieces get another
 * round: each piece knows in which round its worth was asked for, and what of it has gone back before.
 */
export class Migration20261227230000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table "return_piece" add column if not exists "round" integer not null default 1, add column if not exists "paid_paise" integer not null default 0;`,
    )
    this.addSql(
      `update "return_piece" p set round = r.round from "return_request" r where r.id = p.return_id and r.round > 1 and r.status <> 'settled';`,
    )
    this.addSql(
      `alter table "return_piece" add constraint "return_piece_paid" check (round >= 1 and paid_paise between 0 and value_paise);`,
    )
    this
      .addSql(`create or replace function return_piece_rounds() returns trigger language plpgsql as $$
      begin
        if (new.round, new.paid_paise) is not distinct from (old.round, old.paid_paise) then return new; end if;
        if new.round <= old.round or new.paid_paise < old.paid_paise then raise exception 'the rounds of a returned piece only go forward'; end if;
        if (select status from return_request where id = new.return_id) <> 'checked' then raise exception 'this return is not being paid for'; end if;
        return new;
      end $$;`)
    this.addSql(
      `create trigger "return_piece_rounds" before update on "return_piece" for each row execute function return_piece_rounds();`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop trigger if exists "return_piece_rounds" on "return_piece";`)
    this.addSql(`drop function if exists return_piece_rounds();`)
    this.addSql(
      `alter table "return_piece" drop constraint if exists "return_piece_paid", drop column if exists "round", drop column if exists "paid_paise";`,
    )
  }
}
