import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261222221045 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "login_code" drop constraint if exists "login_code_purpose_check";`,
    )

    this.addSql(
      `alter table if exists "login_code" add constraint "login_code_purpose_check" check("purpose" in ('login', 'add_contact', 'order_details', 'delete_account'));`,
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "login_code" drop constraint if exists "login_code_purpose_check";`,
    )

    this.addSql(
      `alter table if exists "login_code" add constraint "login_code_purpose_check" check("purpose" in ('login', 'add_contact', 'order_details'));`,
    )
  }
}
