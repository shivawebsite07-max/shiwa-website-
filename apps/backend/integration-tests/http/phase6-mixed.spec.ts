/// <reference types="jest" />
/**
 * Everything of Phase 6 at once, in a random order (PRD §10, the five promises; T07, T10 to T12, T14, T20, T24, T29 to T33, T39, T42): customers who
 * tap, pay, pay twice, come back late, change their mind and cancel; staff who sell the same pieces; messages that are lost or repeated;
 * timers; and, in the second test, a process that stops at any step. At the end the books must be right to the paisa and to the piece.
 *
 * The same MIX_SEED gives the same choices again (not the same timing). MIX_ROUNDS makes it longer.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment, TryLater } from "../../src/checkout/confirm-payment"
import { findByCode, sellAtCounter } from "../../src/checkout/counter-sale"
import { closeUnpaidOrders, expireHolds } from "../../src/checkout/expire-holds"
import { LockBusy } from "../../src/checkout/stock"
import { finishUnfinished } from "../../src/checkout/unfinished"
import { sqlFrom } from "../../src/lib/db"
import { cancelOrder, confirmCashOrder, finishCancellations } from "../../src/orders/cancel"
import { chaseCashOrders } from "../../src/orders/cod-calls"
import { MoveRefused } from "../../src/orders/order-ops"
import { reconcilePayments } from "../../src/reconciliation/payments"
import { reconcileStock } from "../../src/reconciliation/stock"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail } from "../helpers/login"
import { razorpayNow, type FakePayment } from "../helpers/razorpay"
import { saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(400 * 1000)

const SEED = Number(process.env.MIX_SEED ?? 1)
const ROUNDS = Number(process.env.MIX_ROUNDS ?? 25)
const CARTS = 14

/** Mulberry32: small, and the same numbers for the same seed */
function numbers(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    chance: (p: number) => next() < p,
    upTo: (n: number) => Math.floor(next() * n),
    one: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T,
  }
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop } = shopVisitors(api, getContainer)

    async function mixed(seed: number, powerCuts: boolean) {
      const dice = numbers(seed)
      const container = getContainer()
      const razorpay = razorpayNow()
      // Scarce pieces make people fight for them; with more of them, more orders get through
      const plenty = dice.one([1, 1, 5])
      const start: Record<string, number> = {}
      const variants: string[] = []
      for (const [i, [paise, pieces]] of (
        [
          [33_333, 4],
          [149_900, 3],
          [9_999, 7],
        ] as const
      ).entries()) {
        const id = await saveProduct(
          container,
          sheetProduct(`SJ-NS-07${seed % 10}${i}`, { pricePaise: paise, mrpPaise: paise }),
        )
        const [variant = ""] = await variantIds(container, id)
        await setStock(container, variant, 200)
        start[variant] = pieces * plenty
        variants.push(variant)
      }
      const carts: string[] = []
      let person = 0
      for (let i = 0; i < CARTS; i++) {
        const first = dice.one(variants)
        const second = dice.one(variants.filter((one) => one !== first))
        const wanted: [string, number][] = [[first, 1 + dice.upTo(2)]]
        if (dice.chance(0.4)) wanted.push([second, 1])
        // Ten digits, everybody another one
        const phone = `97000000${String(person++).padStart(2, "0")}`
        carts.push(
          await payableCart(container, shop(), wanted, address(phone), { email: newEmail() }),
        )
      }
      for (const variant of variants) await setStock(container, variant, start[variant] as number)

      const windows: { cart: string; order: string }[] = []
      const odd: string[] = []
      const expected = (error: unknown) =>
        error instanceof TryLater ||
        error instanceof LockBusy ||
        error instanceof MoveRefused ||
        (powerCuts && /power went out/.test(String(error)))
      const attempt = async (name: string, work: () => Promise<unknown>) => {
        try {
          return await work()
        } catch (error) {
          if (!expected(error)) odd.push(`${name}: ${String(error).slice(0, 200)}`)
          return undefined
        }
      }
      const http = (name: string, { status, data }: { status: number; data: any }) => {
        if (status >= 500 && !powerCuts)
          odd.push(`${name}: ${status} ${JSON.stringify(data).slice(0, 200)}`)
        return data
      }
      const orders = (where: string) =>
        sql<{ id: string }>(
          `select order_id as id from order_ops where ${where} order by created_at`,
        )
      const minutesPass = (cart: string, minutes: number) => {
        // What was paid by now was paid so many minutes earlier. A later payment for the same window can then be too late
        const paid = windows.filter((window) => window.cart === cart).map(({ order }) => order)
        for (const payment of razorpay.payments) {
          if (paid.includes(payment.order_id)) payment.created_at -= minutes * 60
        }
        return sql(
          `update checkout_hold set expires_at = expires_at - interval '${minutes} minutes', check_at = null,
             updated_at = updated_at - interval '${minutes} minutes' where cart_id = ?`,
          [cart],
        )
      }
      const told: string[] = []
      let sale = 0

      const actions: Record<string, [weight: number, work: () => Promise<unknown>]> = {
        tapOnline: [
          8,
          async () => {
            const cart = dice.one(carts)
            const data = http("pay", await startPaying(cart))
            const order = data.payment?.razorpay?.order_id
            if (order) windows.push({ cart, order })
          },
        ],
        tapCash: [3, async () => http("cash", await startPaying(dice.one(carts), {}, "cod"))],
        payInAWindow: [
          8,
          async () => {
            const window = windows.length > 0 ? dice.one(windows) : undefined
            if (!window) return
            // Razorpay lets one payment per order succeed
            const before = razorpay.payments.some(
              ({ order_id, status }) => order_id === window.order && status !== "failed",
            )
            if (before) return
            const payment = razorpay.pay(window.order, {
              status: dice.one(["captured", "captured", "captured", "authorized", "failed"]),
            })
            const back = razorpay.callback(payment)
            const how = dice.upTo(5)
            // 0: neither webhook nor browser. The regular check must find it
            if (how === 1 || how === 3) {
              http(
                "callback",
                await send(`POST /store/carts/${window.cart}/payment-callback`, {}, back),
              )
            }
            if (how === 2 || how === 3)
              await confirmOrderFromPayment(container, payment.id, "webhook")
            if (how === 4) {
              await Promise.allSettled(
                [1, 2, 3].map(() => confirmOrderFromPayment(container, payment.id, "webhook")),
              )
            }
          },
        ],
        lateMessage: [
          4,
          async () => {
            if (razorpay.payments.length === 0) return
            const payment = dice.one(razorpay.payments)
            if (payment.status === "authorized") payment.status = "captured"
            await confirmOrderFromPayment(container, payment.id, "webhook")
          },
        ],
        otherAddress: [
          2,
          async () => {
            const phone = `97000000${String(person++).padStart(2, "0")}`
            return http(
              "address",
              await send(
                `POST /store/carts/${dice.one(carts)}`,
                {},
                { shipping_address: address(phone) },
              ),
            )
          },
        ],
        otherPieces: [
          2,
          async () => {
            const cart = dice.one(carts)
            const [line] = await sql<{ id: string }>(
              "select id from cart_line_item where cart_id = ? and deleted_at is null order by random() limit 1",
              [cart],
            )
            if (line) {
              http(
                "quantity",
                await send(
                  `POST /store/carts/${cart}/line-items/${line.id}`,
                  {},
                  { quantity: 1 + dice.upTo(3) },
                ),
              )
            }
          },
        ],
        cancel: [
          3,
          async () => {
            const all = await orders("status in ('paid', 'cod_placed', 'cod_confirmed', 'on_hold')")
            if (all.length > 0) {
              await cancelOrder(container, dice.one(all).id, {
                actor: { type: "customer" },
                code: "by_customer",
              })
            }
          },
        ],
        confirmCash: [
          2,
          async () => {
            const all = await orders("status in ('cod_placed', 'cancelled')")
            if (all.length > 0) {
              await confirmCashOrder(container, dice.one(all).id, {
                actor: { type: "customer" },
                reason: "Button",
              })
            }
          },
        ],
        counter: [
          2,
          async () => {
            const variant = dice.one(variants)
            const [row] = await sql<{ sku: string }>(
              "select sku from product_variant where id = ?",
              [variant],
            )
            const [piece] = await findByCode(sqlFrom(container), row?.sku as string)
            if (!piece) throw new Error("No piece")
            const key = `mix-${seed}-${String(sale++).padStart(6, "0")}`
            // Staff tap twice. Whoever is told "sold" is right, also when the other tap found the shop busy
            const both = await Promise.allSettled(
              [1, 2].map(() => sellAtCounter(container, { piece, quantity: 1, key, by: "test" })),
            )
            if (both.some((tap) => tap.status === "fulfilled" && tap.value.sold)) told.push(key)
            for (const tap of both) if (tap.status === "rejected") throw tap.reason
          },
        ],
        minutesPass: [4, async () => minutesPass(dice.one(carts), dice.one([5, 16, 16, 61]))],
        timers: [
          5,
          async () => {
            await Promise.all([
              expireHolds(container, { stopAt: Date.now() + 3_000 }),
              expireHolds(container, { stopAt: Date.now() + 3_000 }),
              finishUnfinished(container, { stopAt: Date.now() + 3_000 }),
            ])
            await closeUnpaidOrders(container, { stopAt: Date.now() + 2_000 })
            await finishCancellations(container, { stopAt: Date.now() + 2_000 })
          },
        ],
        regularCheck: [
          1,
          async () =>
            reconcilePayments(container, { hours: 2, now: new Date(Date.now() + 6 * 60_000) }),
        ],
      }
      const bag = Object.entries(actions).flatMap(([name, [weight]]) =>
        Array<string>(weight).fill(name),
      )

      // A power cut: the next call of one of these stops, before or after its work
      const breakable = [
        [Modules.INVENTORY, "createReservationItems"],
        [Modules.INVENTORY, "deleteReservationItemsByLineItem"],
        [Modules.PAYMENT, "createPaymentCollections"],
        [Modules.PAYMENT, "createPaymentSession"],
        [Modules.PAYMENT, "authorizePaymentSession"],
        [Modules.ORDER, "createOrders"],
        [Modules.ORDER, "addOrderTransactions"],
        [Modules.ORDER, "updateOrders"],
        [Modules.ORDER, "cancel"],
        [ContainerRegistrationKeys.LINK, "create"],
        [Modules.EVENT_BUS, "emit"],
        [Modules.CART, "updateCarts"],
      ] as const
      const spies: jest.SpyInstance[] = []
      let cuts = 0
      const cutPower = () => {
        const [name, method] = dice.one(breakable)
        const after = dice.chance(0.5)
        const service = container.resolve(name) as unknown as Record<
          string,
          (...args: unknown[]) => Promise<unknown>
        >
        const real = service[method]?.bind(service) as (...args: unknown[]) => Promise<unknown>
        spies.push(
          jest.spyOn(service, method).mockImplementationOnce(async (...args) => {
            cuts += 1
            if (after) await real(...args)
            throw new Error("The power went out")
          }),
        )
      }

      const did: Record<string, number> = {}
      for (let round = 0; round < ROUNDS; round++) {
        if (powerCuts && dice.chance(0.6)) cutPower()
        razorpay.before = async () => {
          if (powerCuts && dice.chance(0.04)) throw new TypeError("fetch failed")
        }
        const names = Array.from({ length: 3 + dice.upTo(5) }, () => dice.one(bag))
        await Promise.all(
          names.map((name) => {
            did[name] = (did[name] ?? 0) + 1
            return attempt(name, (actions[name] as [number, () => Promise<unknown>])[1])
          }),
        )
      }

      // The storm is over: the bank finishes, the hours pass, and the jobs run as they do every minute
      for (const spy of spies) spy.mockRestore()
      razorpay.before = async () => {}
      for (const payment of razorpay.payments) {
        if (payment.status === "authorized") payment.status = "captured"
      }
      for (let run = 0; run < 4; run++) {
        for (const cart of carts) await minutesPass(cart, 61)
        // 24 hours, as the shop does once an hour. Four hours pass here: a payment that no message told us of, for an order that is closed,
        // is only found by this list, and 2 hours would be too short for it (GitHub, 25 Dec 2026)
        await reconcilePayments(container, { hours: 24, now: new Date(Date.now() + 6 * 60_000) })
        await finishUnfinished(container)
        await expireHolds(container)
        await closeUnpaidOrders(container)
        // The database doesn't let anybody change this date; here it stands for a minute of waiting
        await sql("alter table order_cancellation disable trigger user")
        await sql(
          "update order_cancellation set created_at = created_at - interval '2 minutes' where finished_at is null",
        )
        await sql("alter table order_cancellation enable trigger user")
        await finishCancellations(container)
        await sql(
          "update gateway_payment set updated_at = updated_at - interval '2 minutes' where announced_at is null",
        )
      }
      return { odd, told, start, variants, did, cuts }
    }

    async function checkBooks({
      odd,
      told: counted,
      start,
      variants,
      did,
      cuts,
    }: Awaited<ReturnType<typeof mixed>>) {
      const container = getContainer()
      const captured = razorpayNow().payments.filter(({ status }) => status === "captured")
      const none = async (what: string, text: string) =>
        expect([what, await sql(text)]).toEqual([what, []])

      // Promise 1 and 2: every payment is one order or goes back in full, and no cart has two orders
      const books = await sql<{
        id: string
        outcome: string
        order_status: string | null
        back: number
        ledger: number
      }>(
        `select p.payment_id as id, p.outcome, s.status as order_status,
           (select coalesce(sum(amount_paise), 0)::int from refund_request r where r.payment_id = p.payment_id) as back,
           (select coalesce(sum(amount_paise), 0)::int from money_ledger l where l.reference = p.payment_id) as ledger
         from gateway_payment p left join order_ops s on s.order_id = p.order_id`,
      )
      expect(books.map(({ id }) => id).sort()).toEqual(captured.map(({ id }) => id).sort())
      const wrong = captured.flatMap((payment: FakePayment) => {
        const book = books.find(({ id }) => id === payment.id)
        const kept = book?.outcome === "accepted" && book.order_status !== "cancelled"
        const right =
          book !== undefined &&
          ["accepted", "duplicate", "sold_out", "too_late"].includes(book.outcome) &&
          book.back === (kept ? 0 : payment.amount) &&
          book.ledger === (book.outcome === "accepted" ? payment.amount : 0)
        return right ? [] : [{ payment, book }]
      })
      expect(wrong).toEqual([])
      await none(
        "two orders for one cart",
        "select cart_id from checkout_hold where status = 'converted' group by cart_id having count(*) > 1",
      )
      await none(
        "an order without its payment",
        `select s.order_id from order_ops s where s.payment_method = 'online' and s.placed_at is not null
        and not exists (select 1 from gateway_payment p where p.order_id = s.order_id and p.outcome = 'accepted')`,
      )
      await none(
        "an order that isn't in Medusa, or still a draft",
        `select s.order_id from order_ops s left join "order" o on o.id = s.order_id
        where s.placed_at is not null and (o.id is null or o.is_draft_order or (o.status = 'canceled') <> (s.status = 'cancelled'))`,
      )
      await none(
        "another total in Medusa",
        `select o.id from "order" o join order_ops s on s.order_id = o.id join checkout_attempt a on a.id = s.attempt_id
        join order_summary y on y.order_id = o.id where s.placed_at is not null and s.status <> 'cancelled'
          and round((y.totals->>'current_order_total')::numeric * 100) <> (a.snapshot->>'grand_total_paise')::numeric`,
      )
      await none(
        "exceptions nobody expects",
        "select type from checkout_exception where type not in ('duplicate_payment', 'paid_but_sold', 'paid_too_late')",
      )

      // Promise 3: never more promised than there is, and every piece is somewhere
      const sales = await sql<{ key: string; variant_id: string }>(
        "select key, variant_id from counter_sale",
      )
      expect(counted.filter((key) => !sales.some((one) => one.key === key))).toEqual([])
      for (const variant of variants) {
        const { stocked, promised, counter } = await stockOf(container, variant)
        const [live] = await sql<{ n: number }>(
          `select coalesce(sum(l.quantity), 0)::int as n from checkout_hold_line l join checkout_hold h on h.id = l.hold_id
           join order_ops s on s.order_id = h.order_id where l.variant_id = ? and h.status = 'converted' and s.status <> 'cancelled'`,
          [variant],
        )
        expect({ stocked, promised, counter }).toEqual({
          stocked:
            (start[variant] as number) -
            sales.filter(({ variant_id }) => variant_id === variant).length,
          promised: live?.n,
          counter: live?.n,
        })
        expect(promised).toBeLessThanOrEqual(stocked)
      }
      await none(
        "a payment that never ended",
        "select id, status from checkout_hold where status not in ('converted', 'closed') or (status = 'closed' and released_at is null)",
      )
      await none(
        "an order that waits for ever",
        `select order_id, status from order_ops where status = 'pending_payment'`,
      )
      expect(await reconcileStock(container)).toMatchObject({ mismatches: 0, fixed: 0 })

      // Invoice numbers without gaps, one per paid order; and every customer is told once
      const numbers = await sql<{ n: number }>(
        "select number::int as n from invoice_number order by number",
      )
      expect(numbers.map(({ n }) => n)).toEqual(numbers.map((_, i) => i + 1))
      expect(numbers).toHaveLength(books.filter(({ outcome }) => outcome === "accepted").length)
      const told = await sql<{ template: string; n: number }>(
        "select template, count(*)::int as n from message_log where channel = 'email' group by template",
      )
      const said = (template: string) => told.find((one) => one.template === template)?.n ?? 0
      const [should] = await sql<{ online: number; cod: number; cancelled: number; back: number }>(
        `select count(*) filter (where placed_at is not null and payment_method = 'online')::int as online,
           count(*) filter (where placed_at is not null and payment_method = 'cod')::int as cod,
           count(*) filter (where status = 'cancelled')::int as cancelled,
           (select count(*)::int from gateway_payment where outcome in ('duplicate', 'sold_out', 'too_late')) as back from order_ops`,
      )
      expect({
        online: said("order_confirmed"),
        cod: said("cod_placed"),
        cancelled: said("order_cancelled"),
        back: said("payment_returned"),
      }).toEqual(should)
      expect(odd).toEqual([])
      if (process.env.MIX_REPORT) {
        const line = {
          seed: SEED,
          did,
          cuts,
          captured: captured.length,
          ...should,
          too_late: books.filter(({ outcome }) => outcome === "too_late").length,
          sold: sales.length,
        }
        const { appendFileSync } = await import("node:fs")
        appendFileSync(process.env.MIX_REPORT, `${JSON.stringify(line)}\n`)
      }
    }

    it("everything at once: every payment has an order or goes back, and every piece is somewhere", async () => {
      await checkBooks(await mixed(SEED, false))
    })

    it("everything at once, and the process stops at any step: the jobs bring all of it to the right end", async () => {
      await checkBooks(await mixed(SEED + 1000, true))
    })
  },
})
