/**
 * Medusa saves a changed cart in two steps: first the pieces, a moment later the discount. Here "a moment" takes 0.4 seconds (or `seconds`), so a test
 * meets the time in between for certain and not by luck.
 */
export async function withSlowDiscounts<T>(
  sql: (text: string) => Promise<unknown[]>,
  work: () => Promise<T>,
  seconds = 0.4,
): Promise<T> {
  await sql(
    `create function slow_discount() returns trigger language plpgsql as
     $$ begin perform pg_sleep(${seconds}); return null; end $$`,
  )
  await sql(
    `create trigger slow_discount before insert or update or delete on cart_line_item_adjustment
     for each statement execute function slow_discount()`,
  )
  try {
    return await work()
  } finally {
    await sql("drop trigger slow_discount on cart_line_item_adjustment")
    await sql("drop function slow_discount()")
  }
}
