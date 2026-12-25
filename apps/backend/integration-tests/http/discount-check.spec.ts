/// <reference types="jest" />
/**
 * The shop works out every discount a second time, by itself, and nobody can pay while the two differ (docs/adr/0032; T08, T33). So both must
 * always come to the same amount, or an honest customer couldn't pay: random carts, compared with what Medusa really saves.
 */
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { TOTAL_VERSION_HEADER } from "../../src/api/_middlewares"
import { sqlFrom } from "../../src/lib/db"
import { chooseCoupon, chosenCoupon } from "../../src/offers/cart-coupon"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { discountIsRight, type DiscountedLine } from "../../src/offers/rules"
import { newEmail } from "../helpers/login"
import { payableCart, setStock } from "../helpers/holds"
import { saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { withSlowDiscounts } from "../helpers/slow-discounts"
import { shopVisitors } from "../helpers/visitors"

jest.setTimeout(240 * 1000)

const SEED = Number(process.env.DISCOUNT_SEED ?? 20261225)
const CARTS = Number(process.env.DISCOUNT_CARTS ?? 60)

/** Always the same row of numbers for one seed, so a failure can be repeated */
function dice(seed: number) {
  let state = seed
  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff
    return Math.floor((state / 0x80000000) * below)
  }
}

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop } = shopVisitors(api, getContainer)

    it(`${CARTS} random carts, seed ${SEED}: our amount and Medusa's are the same, before and after a change`, async () => {
      const container = getContainer()
      const roll = dice(SEED)
      const BANGLES = { category: "Bangles & Kadas", subCategory: "Gram-gold bangles" }
      // Odd prices, because a share of them is never a whole paisa
      const prices = [100, 9_999, 33_333, 49_900, 77_701, 100_001, 149_950, 1_234_567]
      const variants: string[] = []
      for (const [index, pricePaise] of prices.entries()) {
        const id = await saveProduct(
          container,
          sheetProduct(`SJ-NS-12${String(index).padStart(2, "0")}`, {
            pricePaise,
            mrpPaise: pricePaise,
            sizes: [{ size: "Free size", stock: 500 }],
            ...(index % 3 === 0 ? BANGLES : {}),
          } as object),
        )
        variants.push((await variantIds(container, id))[0] as string)
        // The owner has marked one product as never discounted
        if (index === 4) await sql("update product set discountable = false where id = ?", [id])
      }
      const [bangles] = await sql<{ id: string }>(
        "select id from product_category where name = 'Bangles & Kadas' and deleted_at is null",
      )
      const offers = [
        ...[100, 333, 1_000, 1_234, 5_000, 9_000].map((value_bp) => ({
          kind: "percent",
          value_bp,
        })),
        ...[100, 9_999, 20_000, 777_777].map((value_paise) => ({ kind: "flat", value_paise })),
        { kind: "buy_get", buy_quantity: 1, get_quantity: 1 },
        { kind: "buy_get", buy_quantity: 2, get_quantity: 3 },
        { kind: "free_shipping" },
      ]
      const codes: string[] = []
      for (const [index, offer] of offers.entries()) {
        for (const category_ids of [[], [bangles?.id as string]]) {
          if (offer.kind === "free_shipping" && category_ids.length > 0) continue
          // The shop refuses a coupon that could pay for a whole order
          const min_order_paise = "value_paise" in offer ? offer.value_paise + 101 : 0
          const code = `SEED${index}${category_ids.length ? "B" : "A"}`
          await createCoupon(
            container,
            newCouponSchema.parse({ code, title: code, offer, category_ids, min_order_paise }),
            "test",
          )
          codes.push(code)
        }
      }

      const seen = { settled: 0, refused: 0, changed: 0, noticed: 0 }
      for (let round = 0; round < CARTS; round++) {
        const wanted = new Map<string, number>()
        for (let i = 0; i <= roll(prices.length); i++) {
          wanted.set(variants[roll(prices.length)] as string, 1 + roll(roll(4) === 0 ? 12 : 3))
        }
        const cart = await payableCart(container, shop(), [...wanted], address(), {
          email: newEmail(),
        })
        const code = codes[round % codes.length] as string
        const about = { SEED, round, code }
        const problem = await chooseCoupon(container, cart, code)
        const look = () => chosenCoupon(sqlFrom(container), cart, null)
        const chosen = await look()
        if (problem) {
          seen.refused += 1
          continue
        }
        expect({ ...about, settled: chosen?.settled }).toEqual({ ...about, settled: true })
        seen.settled += 1

        // Our own check would notice each other coupon's discount, unless it comes to the same amounts
        const lines = chosen?.facts.lines ?? []
        const saved = lines.reduce((sum, { discount_paise }) => sum + discount_paise, 0)
        if (saved > 1) {
          const asIf: DiscountedLine[] = lines.map((line) => ({ ...line, fits: true }))
          expect(discountIsRight(null, asIf)).toBe(false)
          seen.noticed += 1
        }

        // Medusa works out the discount again by itself after a change of the cart
        const line = lines[roll(lines.length)]
        const quantity = 1 + roll(9)
        const change = await send(
          `POST /store/carts/${cart}/line-items/${line?.id}`,
          {},
          { quantity },
        )
        expect(change.status).toBe(200)
        expect({ ...about, quantity, settled: (await look())?.settled }).toEqual({
          ...about,
          quantity,
          settled: true,
        })
        seen.changed += 1
        if (round % 6 === 0) {
          const { status, data } = await send(`GET /store/carts/${cart}/totals?payment=online`)
          expect({ ...about, status, problem: data.message }).toEqual({ ...about, status: 200 })
        }
      }
      console.info(`discounts compared: ${JSON.stringify(seen)}`)
      // Most of the carts really had a discount to compare
      expect(seen.settled).toBeGreaterThan(CARTS / 2)
      expect(seen.noticed).toBeGreaterThan(CARTS / 3)
    })

    it(`T33, T35: pieces, coupon and Pay all at once, seed ${SEED}: every amount that can be paid is right`, async () => {
      const container = getContainer()
      const roll = dice(SEED + 1)
      const percent: Record<string, number> = { STORM10: 1_000, STORM25: 2_500, STORM50: 5_000 }
      for (const [code, value_bp] of Object.entries(percent)) {
        const offer = { kind: "percent", value_bp }
        await createCoupon(container, newCouponSchema.parse({ code, title: code, offer }), "test")
      }
      await setStock(container, shop().variantId, 500)
      const items: [string, number][] = [[shop().variantId, 1]]
      const carts: { id: string; line: string }[] = []
      for (let i = 0; i < 3; i++) {
        const id = await payableCart(container, shop(), items, address(), { email: newEmail() })
        const line = (await send(`GET /store/carts/${id}`)).data.cart.items[0].id as string
        carts.push({ id, line })
      }
      const answers: Record<string, number> = {}
      const count = (name: string, { status, data }: { status: number; data: any }) => {
        const key = `${name} ${status} ${data.type ?? ""}`.trim()
        answers[key] = (answers[key] ?? 0) + 1
      }
      type Paid = {
        amount: number
        code: string | null
        quantity: number
        price: number
        shipping: number
        discount: number
        saving: number
      }
      const shown: Paid[] = []
      type Cart = (typeof carts)[number]
      const changes = [
        async ({ id, line }: Cart) => {
          const quantity = 1 + roll(10)
          count(
            "quantity",
            await send(`POST /store/carts/${id}/line-items/${line}`, {}, { quantity }),
          )
        },
        async ({ id }: Cart) => {
          const code = Object.keys(percent)[roll(3)]
          count("coupon", await send(`POST /store/carts/${id}/coupon`, {}, { code }))
        },
        async ({ id }: Cart) => count("no coupon", await send(`DELETE /store/carts/${id}/coupon`)),
      ]
      async function lookAndPay({ id }: Cart) {
        const seen = await send(`GET /store/carts/${id}/totals?payment=online`)
        count("total", seen)
        const { totals } = seen.data
        if (!totals) return
        const [{ quantity, unit_price_paise: price }] = totals.lines
        shown.push({
          amount: totals.grand_total_paise,
          code: totals.coupon?.code ?? null,
          quantity,
          price,
          shipping: totals.shipping_paise,
          discount: totals.discount_total_paise,
          saving: totals.prepaid_saving_paise,
        })
        const version = { [TOTAL_VERSION_HEADER]: totals.version }
        count("pay", await send(`POST /store/carts/${id}/pay`, version, { method: "online" }))
      }
      // Every cart is changed again and again, and all the time somebody looks at it and pays. Medusa's gap between the pieces and their
      // discount is a little longer here, so that this often falls into it
      const storm = async () => {
        const end = Date.now() + 30_000
        await Promise.all(
          carts.map(async (cart) => {
            while (Date.now() < end) {
              let done = false
              const change = (changes[roll(4) % 3] as (typeof changes)[number])(cart)
                .then(() => (changes[roll(4) % 3] as (typeof changes)[number])(cart))
                .finally(() => (done = true))
              while (!done) await lookAndPay(cart)
              await change
            }
          }),
        )
      }
      await withSlowDiscounts(sql, storm, 0.3)
      // Worked out here from the pieces, not with the shop's own function
      const paid = await sql<Paid>(
        `select a.amount_paise::int as amount, a.snapshot->'coupon'->>'code' as code, (a.snapshot->'lines'->0->>'quantity')::int as quantity,
           (a.snapshot->'lines'->0->>'unit_price_paise')::int as price, (a.snapshot->>'shipping_paise')::int as shipping,
           (a.snapshot->>'discount_total_paise')::int as discount, (a.snapshot->>'prepaid_saving_paise')::int as saving
         from checkout_attempt a`,
      )
      const wrong = [...paid, ...shown].filter(
        ({ amount, code, quantity, price, shipping, discount, saving }) => {
          const pieces = price * quantity
          const right = Math.round((pieces * (code ? (percent[code] as number) : 0)) / 10_000)
          return (
            price !== 150_000 ||
            Math.abs(discount - right) > 1 ||
            amount !== pieces - discount - saving + shipping
          )
        },
      )
      expect({ wrong, answers }).toEqual({ wrong: [], answers })
      expect(Object.keys(answers).filter((answer) => / 5\d\d/.test(answer))).toEqual([])
      expect(paid.length).toBeGreaterThan(5)
      expect(shown.length).toBeGreaterThan(20)
      // The storm is over: everybody can pay
      for (const { id } of carts) {
        const { status, data } = await startPaying(id)
        expect([status, data.message]).toEqual([200, undefined])
      }
      if (process.env.DISCOUNT_REPORT) {
        const { appendFileSync } = await import("node:fs")
        const line = { seed: SEED, amounts: paid.length, shown: shown.length, ...answers }
        appendFileSync(process.env.DISCOUNT_REPORT, `${JSON.stringify(line)}\n`)
      }
    })
  },
})
