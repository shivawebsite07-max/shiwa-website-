/// <reference types="jest" />
/** Old data goes by itself, and what the law wants stays (Task 8.3; PRD §19 and §20, AC-05; docs/adr/0042). */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { flagOldDocuments, keptUntil } from "../../src/invoicing/keep"
import { privacyOf } from "../../src/privacy/consent"
import { CURRENT_NOTICE } from "../../src/privacy/notice"
import { anonymiseGuests, removeLostReplacements } from "../../src/privacy/old-carts"
import { RETENTION_RULES, runRetention } from "../../src/privacy/retention"
import { documentsOf } from "../helpers/invoices"
import { newEmail } from "../helpers/login"
import { buy, fullCart } from "../helpers/orders"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { sql, logIn, address, shop, alerts } = shopVisitors(api, getContainer)
    const guest = () => ({ email: newEmail(), address: address() })
    const age = async (days: number) => {
      for (const table of ["cart", "cart_line_item", "cart_address", "customer"]) {
        await sql(
          `update ${table} set created_at = now() - make_interval(days => ?::int), updated_at = now() - make_interval(days => ?::int)`,
          [String(days), String(days)],
        )
      }
    }
    const cartOf = async (id: string) =>
      (
        await sql<Record<string, unknown>>(
          `select c.email, c.customer_id, c.metadata, a.first_name, a.phone, (select count(*)::int from cart_line_item i where i.cart_id = c.id) as pieces
           from cart c left join cart_address a on a.id = c.shipping_address_id where c.id = ?`,
          [id],
        )
      )[0]
    const EMPTY = { email: null, customer_id: null, metadata: null, first_name: null, phone: null }

    it("Q8: after 90 days a guest's cart keeps its pieces and loses the person", async () => {
      const container = getContainer()
      const [left, back, agreed] = [guest(), guest(), guest()]
      const old = await fullCart(container, shop(), left)
      const used = await fullCart(container, shop(), back)
      const third = await fullCart(container, shop(), agreed)
      const me = await logIn()
      const mine = await fullCart(container, shop(), {
        customer_id: me.id,
        email: me.email,
        address: address(),
      })
      const buyer = guest()
      const bought = await buy(container, shop(), buyer)
      const consenting = (await cartOf(third.cartId))?.customer_id as string
      await privacyOf(container).recordChoices(
        { customer_id: consenting },
        { marketing_email: true },
        {
          source: "email_link",
          notice_version: CURRENT_NOTICE,
          ip_hash: "0".repeat(64),
          user_agent_hash: "0".repeat(64),
        },
      )

      await age(89)
      expect(await anonymiseGuests(container)).toBe(0)
      await age(91)
      // This visitor came back yesterday and changed a quantity
      await sql("update cart_line_item set updated_at = now() - interval '1 day' where id = ?", [
        used.itemId,
      ])
      const before = await cartOf(mine.cartId)
      // Two carts, and the guest of the first one. The other guest wants our offers
      expect(await anonymiseGuests(container)).toBe(3)
      expect(await cartOf(old.cartId)).toEqual({ ...EMPTY, pieces: 1 })
      expect(await cartOf(third.cartId)).toEqual({ ...EMPTY, pieces: 1 })
      expect(await cartOf(used.cartId)).toMatchObject({ email: back.email, pieces: 1 })
      expect(await cartOf(mine.cartId)).toEqual(before)
      expect(await cartOf(bought.cartId)).toMatchObject({ email: buyer.email })
      expect(await sql("select 1 from cart_address where id = ?", [old.addressId])).toEqual([])
      const emails = (
        await sql<{ email: string | null }>("select email from customer order by email")
      ).flatMap(({ email }) => email ?? [])
      expect(emails.sort()).toEqual([back.email, agreed.email, buyer.email, me.email].sort())
      const [order] = await sql<{ email: string }>(`select email from "order" where id = ?`, [
        bought.orderId,
      ])
      expect(order?.email).toBe(buyer.email)
      expect(await anonymiseGuests(container)).toBe(0)
    })

    it("a cart that the shop made for a replacement and then forgot goes after a day", async () => {
      const container = getContainer()
      const me = await logIn()
      const who = { customer_id: me.id, email: me.email, address: address() }
      const lost = await fullCart(container, shop(), who)
      const own = await fullCart(container, shop(), who)
      await sql(`update cart set metadata = '{"exchange_id":"rexc_lost"}' where id = ?`, [
        lost.cartId,
      ])
      expect(await removeLostReplacements(container)).toBe(0)
      await age(2)
      expect(await removeLostReplacements(container)).toBe(1)
      expect(await cartOf(lost.cartId)).toBeUndefined()
      expect(await sql("select 1 from cart_address where id = ?", [lost.addressId])).toEqual([])
      expect(await cartOf(own.cartId)).toMatchObject({ email: me.email })
    })

    it("GL-06: cookie choices of unknown browsers end after 12 months; a customer's never by themselves", async () => {
      const insert = (id: string, column: string, months: number) =>
        sql(
          `insert into consent_record (id, ${column}, purpose, action, source, notice_version, created_at)
           values (?, ?, 'analytics_cookies', 'given', 'banner', '2026-12-22', now() - make_interval(months => ?::int))`,
          [id, `${column}_${id}`, String(months)],
        )
      await insert("cons_old", "anonymous_id", 13)
      await insert("cons_new", "anonymous_id", 11)
      await insert("cons_customer", "customer_id", 13)
      expect(await privacyOf(getContainer()).forgetOldVisitors()).toBe(1)
      const left = await sql<{ id: string }>("select id from consent_record order by id")
      expect(left.map(({ id }) => id)).toEqual(["cons_customer", "cons_new"])
      // The database holds on to them
      for (const { id } of left) {
        await expect(sql("delete from consent_record where id = ?", [id])).rejects.toThrow(
          "can not be changed",
        )
      }
      await expect(sql("update consent_record set action = 'withdrawn'")).rejects.toThrow()
    })

    it("invoices: after 72 months the owner is told, once a month, and nothing is deleted", async () => {
      const container = getContainer()
      const { orderId } = await buy(container, shop(), guest())
      const { invoice } = await documentsOf(container, orderId)
      const last = keptUntil(/^SJ\/(\d\d-\d\d)\//.exec(invoice?.number_text ?? "")?.[1] ?? "")
      const noon = Date.parse(`${last}T06:30:00Z`)
      const flag = (days: number) => flagOldDocuments(container, new Date(noon + days * 86_400_000))
      const told = () =>
        alerts().mock.calls.filter(([alert]) => alert.key === "documents:old").length
      expect([await flag(0), told()]).toEqual([0, 0])
      expect([await flag(1), told()]).toEqual([1, 1])
      expect([await flag(2), told()]).toEqual([1, 1])
      expect((await documentsOf(container, orderId)).invoice).toEqual(invoice)
      await expect(sql("delete from invoice")).rejects.toThrow()
    })

    it("every rule runs on real tables and writes down only how many", async () => {
      const container = getContainer()
      await sql(
        `insert into search_log (id, query, results_count, session_hash, created_at) values ('slog_old', 'kada', 1, 'a', now() - interval '366 days'),
           ('slog_new', 'kada', 1, 'a', now() - interval '364 days')`,
      )
      await runRetention(container)
      const runs = await sql<{ details: Record<string, unknown> }>(
        "select details from privacy_event where event = 'retention_run' order by position",
      )
      const expected = RETENTION_RULES.flatMap((rule): object[] =>
        "run" in rule
          ? [{ rule: rule.name, deleted: rule.name === "search_log" ? 1 : 0 }]
          : "flag" in rule
            ? [{ rule: rule.name, to_review: 0 }]
            : [],
      )
      expect(runs.map(({ details }) => details)).toEqual(expected)
      expect(alerts()).not.toHaveBeenCalled()
    })
  },
})
