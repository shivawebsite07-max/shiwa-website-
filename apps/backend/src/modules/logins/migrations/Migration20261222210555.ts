import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261222210555 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "login_code" drop constraint if exists "login_code_purpose_check";`,
    )

    this.addSql(
      `alter table if exists "login_code" add constraint "login_code_purpose_check" check("purpose" in ('login', 'add_contact', 'order_details'));`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "login_code" drop constraint if exists "login_code_purpose_check";`,
    )

    this.addSql(
      `alter table if exists "login_code" add constraint "login_code_purpose_check" check("purpose" in ('login', 'add_contact'));`,
    )
  }
}
