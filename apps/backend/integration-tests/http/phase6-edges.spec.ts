/// <reference types="jest" />
/**
 * Phase 6, looked at once more before its gate: situations that the specs of each task don't cover (PRD §10; T09 to T42).
 * `it.failing` = a defect that is still in the code (docs/reviews/phase-6-review.md). Take the word away once it is corrected.
 */
import { deleteProductsWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { confirmOrderFromPayment } from "../../src/checkout/confirm-payment"
import { sellAtCounter, findByCode } from "../../src/checkout/counter-sale"
import { closeUnpaidOrders, expireHolds } from "../../src/checkout/expire-holds"
import { finishUnfinished } from "../../src/checkout/unfinished"
import { sqlFrom } from "../../src/lib/db"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { cancelOrder, confirmCashOrder } from "../../src/orders/cancel"
import { chaseCashOrders } from "../../src/orders/cod-calls"
import { reconcileStock } from "../../src/reconciliation/stock"
import { saveSetting, SETTINGS } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart, setStock, stockOf } from "../helpers/holds"
import { newEmail, newPhone } from "../helpers/login"
import { moveTo } from "../helpers/orders"
import { razorpayNow } from "../helpers/razorpay"
import { saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { withSlowDiscounts } from "../helpers/slow-discounts"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, alerts, logIn } = shopVisitors(api, getContainer)

    async function readyCart(quantity = 1, variant = shop().variantId) {
      const email = newEmail()
      const phone = newPhone()
      const cart = await payableCart(
        getContainer(),
        shop(),
        [[variant, quantity]],
        address(phone),
        { email },
      )
      return { cart, email, phone }
    }
    async function tapPay(cart: string, headers: Headers = {}) {
      const { status, data } = await startPaying(cart, headers)
      expect([status, data.message]).toEqual([200, undefined])
      return data.payment.razorpay as { order_id: string; amount_paise: number }
    }
    async function placeCash(cart: string) {
      const { status, data } = await startPaying(cart, {}, "cod")
      expect([status, data.message]).toEqual([200, undefined])
      return data.payment.order as { id: string; number: string }
    }
    const confirm = (id: string) => confirmOrderFromPayment(getContainer(), id, "webhook")
    const count = async (table: string, where = "true") =>
      Number((await sql<{ n: string }>(`select count(*) as n from ${table} where ${where}`))[0]?.n)
    const orderOf = async (cart: string) =>
      (await send(`GET /store/carts/${cart}/payment-status`)).data.payment.order.id as string
    const stock = () => stockOf(getContainer(), shop().variantId)
    /** The time has moved on by so many minutes for this cart */
    const later = (cart: string, minutes: number) =>
      sql(
        `update checkout_hold set expires_at = expires_at - interval '${minutes} minutes', check_at = null,
           updated_at = updated_at - interval '${minutes} minutes' where cart_id = ?`,
        [cart],
      )

    describe("who gets the order", () => {
      it.failing("a mistyped email that is corrected before the second tap on Pay", async () => {
        const { cart } = await readyCart()
        await tapPay(cart)
        const right = newEmail()
        expect((await send(`POST /store/carts/${cart}`, {}, { email: right })).status).toBe(200)
        const { order_id } = await tapPay(cart)
        expect(await confirm(razorpayNow().pay(order_id).id)).toBe("confirmed")
        const [order] = await sql<{ email: string }>(`select email from "order"`)
        expect(order?.email).toBe(right)
      })

      it("a mistyped email that is corrected before the second tap, with cash after a failed online try", async () => {
        const { cart } = await readyCart()
        await tapPay(cart)
        const right = newEmail()
        await send(`POST /store/carts/${cart}`, {}, { email: right })
        await placeCash(cart)
        expect(await sql(`select email from "order"`)).toEqual([{ email: right }])
      })

      it.failing(
        "a guest who logs in between two taps finds the order in the account",
        async () => {
          const { cart } = await readyCart()
          await tapPay(cart)
          const me = await logIn()
          const moved = await send(`POST /store/carts/${cart}/customer`, me.headers, {})
          expect(moved.status).toBe(200)
          const { order_id } = await tapPay(cart, me.headers)
          expect(await confirm(razorpayNow().pay(order_id).id)).toBe("confirmed")
          const [order] = await sql<{ id: string; customer_id: string }>(
            `select id, customer_id from "order"`,
          )
          expect(order?.customer_id).toBe(me.id)
          expect((await send(`GET /store/orders/${order?.id}/summary`, me.headers)).status).toBe(
            200,
          )
        },
      )
    })

    describe("things that change while somebody pays", () => {
      it("the piece is taken out of the cart, or the cart is emptied: what was paid is bought", async () => {
        const { cart } = await readyCart(2)
        const { order_id } = await tapPay(cart)
        const payment = razorpayNow().pay(order_id)
        const [line] = await sql<{ id: string }>(
          "select id from cart_line_item where cart_id = ? and deleted_at is null",
          [cart],
        )
        await send(`DELETE /store/carts/${cart}/line-items/${line?.id}`)
        expect(await confirm(payment.id)).toBe("confirmed")
        expect(await sql("select quantity::int from order_item")).toEqual([{ quantity: 2 }])
        expect((await stock()).promised).toBe(2)
      })

      it("the owner hides the product: the order is made", async () => {
        const { cart } = await readyCart()
        const { order_id } = await tapPay(cart)
        const [product] = await sql<{ id: string }>(
          "select product_id as id from product_variant where id = ?",
          [shop().variantId],
        )
        await updateProductsWorkflow(getContainer()).run({
          input: { products: [{ id: product?.id as string, status: "draft" }] },
        })
        expect(await confirm(razorpayNow().pay(order_id).id)).toBe("confirmed")
        expect(await count("order_ops", "status = 'paid'")).toBe(1)
      })

      it("the owner deletes the product: the customer gets an order or the money back, never nothing", async () => {
        const { cart } = await readyCart()
        const { order_id, amount_paise } = await tapPay(cart)
        const [product] = await sql<{ id: string }>(
          "select product_id as id from product_variant where id = ?",
          [shop().variantId],
        )
        let deleted = true
        await deleteProductsWorkflow(getContainer())
          .run({ input: { ids: [product?.id as string] } })
          .catch(() => {
            deleted = false
          })
        const result = await confirm(razorpayNow().pay(order_id).id)
        expect({ deleted, result: ["confirmed", "sold_out"].includes(result) }).toMatchObject({
          result: true,
        })
        const orders = await count("order_ops", "status = 'paid'")
        const [back] = await sql<{ paise: number }>(
          "select coalesce(sum(amount_paise), 0)::int as paise from refund_request",
        )
        expect([orders, back?.paise]).toEqual(result === "confirmed" ? [1, 0] : [0, amount_paise])
      })

      it("the owner counts fewer pieces than are promised: the paid order stays, and the check says so", async () => {
        const { cart } = await readyCart(3)
        const next = await readyCart()
        const { order_id } = await tapPay(cart)
        await setStock(getContainer(), shop().variantId, 1).catch(() => undefined)
        expect(await confirm(razorpayNow().pay(order_id).id)).toBe("confirmed")
        const now = await stock()
        const run = await reconcileStock(getContainer())
        expect(run?.mismatches).toBe(now.stocked < 3 ? 1 : 0)
        // Nobody else can buy it meanwhile
        expect((await startPaying(next.cart)).status).toBe(now.stocked < 4 ? 409 : 200)
      })
    })

    describe("very small, very large and odd amounts", () => {
      const coupon = (code: string, offer: object) =>
        createCoupon(getContainer(), newCouponSchema.parse({ code, title: code, offer }), "test")

      it("a cheap piece with free delivery and the ₹50 saving: never less than Razorpay's one rupee, and never a dead end", async () => {
        await coupon("FREEDEL", { kind: "free_shipping" })
        const seen: unknown[] = []
        for (const [i, paise] of [100, 4_900, 5_000, 5_050, 5_100].entries()) {
          const id = await saveProduct(
            getContainer(),
            sheetProduct(`SJ-NS-098${i}`, { pricePaise: paise, mrpPaise: paise }),
          )
          const { cart } = await readyCart(1, (await variantIds(getContainer(), id))[0])
          const used = await send(`POST /store/carts/${cart}/coupon`, {}, { code: "FREEDEL" })
          const { totals } = (await send(`GET /store/carts/${cart}/totals?payment=online`)).data
          const { status, data } = await startPaying(cart)
          const asked = [...razorpayNow().orders.values()].at(-1)?.amount
          seen.push([paise, used.status, totals.grand_total_paise, status, data.type, asked])
        }
        const least = (paise: number) => [paise, 200, 100, 200, undefined, 100]
        expect(seen).toEqual([100, 4_900, 5_000, 5_050, 5_100].map(least))
      })

      it("odd prices, a coupon, gift wrap, delivery and the online saving: Medusa, our books and Razorpay say the same", async () => {
        const container = getContainer()
        await saveSetting(
          container,
          "gift_wrap",
          { ...SETTINGS.gift_wrap.parse({}), gift_wrap_price_paise: 4_950 } as never,
          "test",
        )
        await coupon("ODD7", { kind: "percent", value_bp: 700 })
        const pieces: [string, number][] = []
        for (const [i, paise] of [33_333, 9_999, 77_707].entries()) {
          const id = await saveProduct(
            container,
            sheetProduct(`SJ-NS-099${i}`, { pricePaise: paise, mrpPaise: paise }),
          )
          const [variant = ""] = await variantIds(container, id)
          await setStock(container, variant, 20)
          pieces.push([variant, i + 1])
        }
        for (const method of ["online", "cod"] as const) {
          const where = address()
          const cart = await payableCart(container, shop(), pieces, where, { email: newEmail() })
          expect(
            (await send(`POST /store/carts/${cart}/coupon`, {}, { code: "ODD7" })).status,
          ).toBe(200)
          await send(`POST /store/carts/${cart}/gift-wrap`, {}, { message: "For you" })
          const { totals } = (await send(`GET /store/carts/${cart}/totals?payment=${method}`)).data
          expect(totals.gift_wrap_paise).toBe(4_950)
          expect(totals.discount_total_paise).toBeGreaterThan(0)
          if (method === "online") {
            const { order_id, amount_paise } = await tapPay(cart)
            expect(amount_paise).toBe(totals.grand_total_paise)
            expect(await confirm(razorpayNow().pay(order_id).id)).toBe("confirmed")
          } else await placeCash(cart)
          const id = await orderOf(cart)
          const [medusa] = await sql<{ total: string }>(
            `select totals->>'current_order_total' as total from order_summary where order_id = ?`,
            [id],
          )
          expect(Math.round(Number(medusa?.total) * 100)).toBe(totals.grand_total_paise)
        }
        expect(await sql("select type from checkout_exception")).toEqual([])
      })
    })

    describe("two things at the same moment", () => {
      it("online payment arrives while the customer taps cash on delivery: one order, no money kept for nothing", async () => {
        await setStock(getContainer(), shop().variantId, 100)
        for (let round = 0; round < 6; round++) {
          const { cart } = await readyCart()
          const { order_id } = await tapPay(cart)
          const payment = razorpayNow().pay(order_id)
          await Promise.allSettled([confirm(payment.id), startPaying(cart, {}, "cod")])
          await confirm(payment.id)
          expect(await count("checkout_hold", `cart_id = '${cart}' and status = 'converted'`)).toBe(
            1,
          )
          const [row] = await sql<{ outcome: string; method: string; back: number }>(
            `select p.outcome, s.payment_method as method,
               (select count(*)::int from refund_request r where r.payment_id = p.payment_id) as back
             from gateway_payment p join order_ops s on s.cart_id = ? and s.status <> 'closed' where p.payment_id = ?`,
            [cart, payment.id],
          )
          expect(row).toEqual(
            row?.method === "cod"
              ? { outcome: "duplicate", method: "cod", back: 1 }
              : { outcome: "accepted", method: "online", back: 0 },
          )
        }
      })

      it("the customer cancels while staff pack: either cancelled with a refund, or packed without one", async () => {
        const container = getContainer()
        await setStock(container, shop().variantId, 100)
        for (let round = 0; round < 6; round++) {
          const { cart } = await readyCart()
          await confirm(razorpayNow().pay((await tapPay(cart)).order_id).id)
          const id = await orderOf(cart)
          const actor = { type: "customer" } as const
          await Promise.allSettled([
            moveTo(container, id, ["packed"]),
            cancelOrder(container, id, { actor, code: "by_customer" }),
            cancelOrder(container, id, { actor, code: "by_customer" }),
          ])
          const [row] = await sql<{ status: string; back: number; kept: number }>(
            `select status, (select count(*)::int from refund_request where order_id = s.order_id) as back,
               (select count(*)::int from reservation_item r join checkout_hold_line l on l.order_line_id = r.line_item_id
                 where l.hold_id = s.hold_id and r.deleted_at is null) as kept from order_ops s where order_id = ?`,
            [id],
          )
          expect(row).toEqual(
            row?.status === "packed"
              ? { status: "packed", back: 0, kept: 1 }
              : { status: "cancelled", back: 1, kept: 0 },
          )
        }
      })

      it("the customer confirms a cash order in the same moment as the 24 hours end, or cancels it", async () => {
        const container = getContainer()
        await setStock(container, shop().variantId, 100)
        for (let round = 0; round < 6; round++) {
          const { cart } = await readyCart()
          const { id } = await placeCash(cart)
          const actor = { type: "customer" } as const
          const now = new Date(Date.now() + 25 * 3_600_000)
          const [yes] = await Promise.allSettled([
            confirmCashOrder(container, id, { actor, reason: "Button" }),
            chaseCashOrders(container, { now }),
          ])
          const [row] = await sql<{ status: string }>(
            "select status from order_ops where order_id = ?",
            [id],
          )
          // Whoever was told "confirmed" keeps the order
          expect(["cod_confirmed", "on_hold"].includes(row?.status ?? "")).toBe(
            yes.status === "fulfilled",
          )
          if (row?.status !== "cancelled")
            await cancelOrder(container, id, { actor, code: "by_customer" })
        }
        expect((await stock()).promised).toBe(0)
      })

      it("the last piece: one cancels, and the counter, the website and a late payment all want it", async () => {
        const container = getContainer()
        for (let round = 0; round < 5; round++) {
          await setStock(container, shop().variantId, 1)
          const late = await readyCart()
          const old = await tapPay(late.cart)
          await later(late.cart, 61)
          await expireHolds(container)
          await closeUnpaidOrders(container)
          const first = await readyCart()
          const second = await readyCart()
          const { id } = await placeCash(first.cart)
          const payment = razorpayNow().pay(old.order_id)
          const [sku] = await sql<{ sku: string }>("select sku from product_variant where id = ?", [
            shop().variantId,
          ])
          const [piece] = await findByCode(sqlFrom(container), sku?.sku as string)
          if (!piece) throw new Error("no piece")
          const [, sold, online, paid] = await Promise.allSettled([
            cancelOrder(container, id, { actor: { type: "customer" }, code: "by_customer" }),
            sellAtCounter(container, {
              piece,
              quantity: 1,
              key: `edge-key-${round}-0001`,
              by: "test",
            }),
            startPaying(second.cart),
            confirm(payment.id),
          ])
          const winners = [
            sold.status === "fulfilled" && sold.value.sold,
            online.status === "fulfilled" && online.value.status === 200,
            paid.status === "fulfilled" && paid.value === "confirmed",
          ].filter(Boolean).length
          expect(winners).toBeLessThanOrEqual(1)
          await confirm(payment.id).catch(() => undefined)
          const now = await stock()
          expect(now.promised).toBeLessThanOrEqual(now.stocked)
          // Tidy up for the next round
          await later(second.cart, 61)
          await expireHolds(container)
          for (const row of await sql<{ id: string }>(
            "select order_id as id from order_ops where status in ('paid', 'on_hold')",
          )) {
            await cancelOrder(container, row.id, { actor: { type: "system" }, code: "by_shop" })
          }
        }
        expect(alerts()).not.toHaveBeenCalledWith(
          expect.objectContaining({ key: "reconciliation:stock:short" }),
        )
      })
    })

    describe("a coupon and a changing cart", () => {
      it.failing(
        "cash on delivery: the quantity changes at the same moment as Place order: never the discount of ten pieces for one",
        async () => {
          const container = getContainer()
          await setStock(container, shop().variantId, 50)
          await createCoupon(
            container,
            newCouponSchema.parse({
              code: "TEN",
              title: "TEN",
              offer: { kind: "percent", value_bp: 1000 },
            }),
            "test",
          )
          const { cart } = await readyCart()
          await send(`POST /store/carts/${cart}/coupon`, {}, { code: "TEN" })
          const totals = async () =>
            (await send(`GET /store/carts/${cart}/totals?payment=cod`)).data.totals
          const honest = (await totals()).grand_total_paise as number
          const line = (await send(`GET /store/carts/${cart}`)).data.cart.items[0].id
          const setTo = (quantity: number) =>
            send(`POST /store/carts/${cart}/line-items/${line}`, {}, { quantity })
          const placed = async () =>
            (await sql("select 1 from order_ops where status = 'cod_placed'")).length
          await withSlowDiscounts(sql, async () => {
            for (let round = 0; round < 4 && !(await placed()); round++) {
              await setTo(10)
              let done = false
              const change = setTo(1).finally(() => (done = true))
              while (!done) {
                const now = await totals()
                if (now.lines[0]?.quantity === 1 && now.grand_total_paise < honest) {
                  await send(
                    `POST /store/carts/${cart}/pay`,
                    { "x-total-version": now.version },
                    { method: "cod" },
                  )
                  break
                }
              }
              await change
            }
          })
          const orders = await sql<{ amount: number; discount: number }>(
            `select a.amount_paise::int as amount, (a.snapshot->>'discount_total_paise')::int as discount
           from order_ops s join checkout_attempt a on a.id = s.attempt_id where s.status = 'cod_placed'`,
          )
          expect({ honest, cheap: orders.filter(({ amount }) => amount < honest) }).toEqual({
            honest,
            cheap: [],
          })
        },
      )
    })

    describe("money back", () => {
      it("a cancelled order, and then a second payment for it: both go back, each once and in full", async () => {
        const container = getContainer()
        const { cart } = await readyCart()
        const first = await tapPay(cart)
        await send(`POST /store/carts/${cart}`, {}, { shipping_address: address() })
        const second = await tapPay(cart)
        expect(second.order_id).not.toBe(first.order_id)
        const paid = razorpayNow().pay(second.order_id)
        expect(await confirm(paid.id)).toBe("confirmed")
        const id = await orderOf(cart)
        await runConcurrently(5, () =>
          cancelOrder(container, id, { actor: { type: "customer" }, code: "by_customer" }),
        )
        const again = razorpayNow().pay(first.order_id)
        await runConcurrently(4, () => confirm(again.id))
        expect(await confirm(again.id)).toBe("duplicate")
        expect(await confirm(paid.id)).toBe("confirmed")
        expect(
          await sql(
            "select payment_id as id, amount_paise::int as amount, reason from refund_request order by created_at",
          ),
        ).toEqual([
          { id: paid.id, amount: paid.amount, reason: "order_cancelled" },
          { id: again.id, amount: again.amount, reason: "duplicate_payment" },
        ])
        expect(await finishUnfinished(container)).toBe(0)
      })

      it("after the money went back for a sold piece, the same cart can buy something else", async () => {
        const container = getContainer()
        await setStock(container, shop().variantId, 1)
        const { cart } = await readyCart()
        const { order_id } = await tapPay(cart)
        await later(cart, 16)
        await expireHolds(container)
        const other = await readyCart()
        await placeCash(other.cart)
        expect(await confirm(razorpayNow().pay(order_id).id)).toBe("sold_out")
        await setStock(container, shop().variantId, 5)
        const next = await tapPay(cart)
        expect(next.order_id).not.toBe(order_id)
        expect(await confirm(razorpayNow().pay(next.order_id).id)).toBe("confirmed")
        expect(await count("order_ops", "status = 'paid'")).toBe(1)
        expect(await count("refund_request")).toBe(1)
      })
    })
  },
})
