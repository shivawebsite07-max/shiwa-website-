/**
 * What the test page for payments shows of one cart (Task 6.9; docs/adr/0031). Only on a developer's computer and on staging: the page is
 * for people who test, and shows the shop's own records. Nothing about a person is in it.
 */
import type { Sql } from "../lib/db"
import type { Env } from "../lib/env"
import { appEnv } from "../lib/live-key-guard"

/** Never in production, whatever DEV_HARNESS says. The backend doesn't even start there with it (medusa-config.ts). */
export const testPageOpen = (env: Env): boolean =>
  env.DEV_HARNESS?.trim() === "true" && appEnv(env) !== "production"

/** Every table is read with a fixed list of columns, so a new column never shows up here by itself */
export async function checkoutRecords(sql: Sql, cartId: string) {
  const ofCart = "select id from checkout_hold where cart_id = ?"
  const gatewayOrders =
    "select gateway_order_id from checkout_attempt where cart_id = ? and gateway_order_id is not null"
  const orders = "select order_id from order_cart where cart_id = ? and deleted_at is null"
  const [holds, pieces, attempts, payments, events, order, history, ledger, refunds, points] =
    await Promise.all([
      sql(
        `select status, expires_at, created_at, id, order_id from checkout_hold where cart_id = ? order by created_at, id`,
        [cartId],
      ),
      sql(
        `select v.sku as code, l.quantity, s.stocked_quantity::int as in_shop, s.reserved_quantity::int as reserved, l.backorder, l.hold_id
         from checkout_hold_line l join product_variant v on v.id = l.variant_id
         left join inventory_level s on s.inventory_item_id = l.inventory_item_id and s.location_id = l.location_id and s.deleted_at is null
         where l.hold_id in (${ofCart}) order by l.created_at, l.id`,
        [cartId],
      ),
      sql(
        `select method, status, amount_paise::float8 as amount_paise, created_at, gateway_order_id, id
         from checkout_attempt where cart_id = ? order by created_at, id`,
        [cartId],
      ),
      sql(
        `select outcome, source, method, amount_paise::float8 as amount_paise, created_at, payment_id, gateway_order_id
         from gateway_payment where gateway_order_id in (${gatewayOrders}) order by created_at, id`,
        [cartId],
      ),
      sql(
        `select type, payment_id, coalesce(result, status) as result, event_id not like 'sha256:%' as has_event_id, created_at
         from payment_event where gateway_order_id in (${gatewayOrders}) order by created_at, id`,
        [cartId],
      ),
      sql(
        `select o.display_id as number, p.status, p.payment_method, p.review_reasons, p.placed_at, p.order_id
         from order_ops p join "order" o on o.id = p.order_id where p.order_id in (${orders})`,
        [cartId],
      ),
      sql(
        `select from_status, to_status, actor_type, reason, created_at from order_ops_history
         where order_id in (${orders}) order by created_at, id`,
        [cartId],
      ),
      sql(
        `select type, amount_paise::float8 as amount_paise, reference, occurred_at from money_ledger
         where order_id in (${orders}) order by occurred_at, id`,
        [cartId],
      ),
      sql(
        `select reason, payment_id, amount_paise::float8 as amount_paise, status, created_at from refund_request
         where payment_id in (select payment_id from gateway_payment where gateway_order_id in (${gatewayOrders})) order by created_at, id`,
        [cartId],
      ),
      sql(
        `select type, reference, state, created_at from checkout_exception where cart_id = ? order by created_at, id`,
        [cartId],
      ),
    ])
  return {
    holds,
    pieces,
    attempts,
    payments,
    events,
    order,
    history,
    ledger,
    refunds,
    open_points: points,
  }
}
