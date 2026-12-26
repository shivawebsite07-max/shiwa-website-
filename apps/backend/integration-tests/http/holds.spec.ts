/// <reference types="jest" />
/** Setting pieces aside while somebody pays (Task 6.4; CO-10, CO-15, CT-05, AD-22, T12, T33, T34; docs/adr/0024 section 2, 0027). */
import { TOTAL_VERSION_HEADER } from "../../src/api/_middlewares"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { savePayment } from "../../src/checkout/gateway-payments"
import { endHold, expireHolds, WAIT_FOR_BANK_MS } from "../../src/checkout/expire-holds"
import {
  convertHoldToOrder,
  forgetOldHolds,
  holdOfCart,
  keepHoldForPayment,
  LAST_PIECES_MINUTES,
  MAX_OPEN_PER_PERSON,
  PAUSE_MINUTES,
} from "../../src/checkout/holds"
import { startPayment } from "../../src/checkout/start-payment"
import { sqlFrom } from "../../src/lib/db"
import { chooseCoupon } from "../../src/offers/cart-coupon"
import { createCoupon, newCouponSchema } from "../../src/offers/coupons"
import { exportData } from "../../src/privacy/export"
import { SETTINGS, saveSetting, type Setting, type SettingName } from "../../src/settings"
import { keepForCounter, payableCart, setStock, stockOf } from "../helpers/holds"
import { IP_HEADER, newEmail, newIp, newPhone } from "../helpers/login"
import { fakeRazorpay } from "../helpers/razorpay"
import { saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { MARKER, shopVisitors } from "../helpers/visitors"

jest.setTimeout(120 * 1000)
const MINUTE = 60_000

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, startPaying, sql, address, shop, logIn } = shopVisitors(api, getContainer)
    let razorpay: ReturnType<typeof fakeRazorpay>
    beforeEach(() => {
      razorpay = fakeRazorpay()
    })
    afterEach(() => razorpay.stop())

    async function piece(code: string, stock = 1, more: object = {}) {
      const sizes = [{ size: "Free size" as const, stock }]
      const id = await saveProduct(getContainer(), sheetProduct(code, { sizes, ...more }))
      return (await variantIds(getContainer(), id))[0] as string
    }
    const cartOf = (items: [string, number][], who?: object, place: object = address()) =>
      payableCart(getContainer(), shop(), items, place, who)
    const version = async (cart: string, headers = {}) =>
      (await send(`GET /store/carts/${cart}/totals?payment=online`, headers)).data.totals.version
    const pay = async (cart: string, headers: Record<string, string> = {}, body?: object) =>
      send(
        `POST /store/carts/${cart}/pay`,
        { [TOTAL_VERSION_HEADER]: await version(cart, headers), ...headers },
        body ?? { method: "online" },
      )
    const stock = (variant: string) => stockOf(getContainer(), variant)
    const holdNow = async (cart: string) => holdOfCart(sqlFrom(getContainer()), cart)
    const holds = (cart: string) =>
      sql<{ id: string; status: string; released: boolean }>(
        "select id, status, released_at is not null as released from checkout_hold where cart_id = ? order by created_at",
        [cart],
      )
    const later = (minutes: number) => new Date(Date.now() + minutes * MINUTE)
    const set = <Name extends SettingName>(name: Name, change: object) =>
      saveSetting(
        getContainer(),
        name,
        { ...SETTINGS[name].parse({}), ...change } as Setting<Name>,
        "test",
      )

    it("CO-06, CO-10: Pay sets the pieces aside and gives what Razorpay's window needs", async () => {
      const [ring, set_] = [await piece("SJ-RG-6401", 3), await piece("SJ-NS-6402", 1)]
      const cart = await cartOf([
        [ring, 2],
        [set_, 1],
      ])
      const other = await cartOf([[set_, 1]])
      const { status, data } = await pay(cart)
      expect(status).toBe(200)
      const totals = (await send(`GET /store/carts/${cart}/totals?payment=online`)).data.totals
      expect(data.payment).toEqual({
        method: "online",
        order: null,
        held_until: expect.any(String),
        razorpay: {
          key_id: "rzp_test_FakeFakeFake12",
          order_id: "order_Fake000001",
          amount_paise: totals.grand_total_paise,
          currency: "INR",
          timeout_seconds: expect.any(Number),
          hidden_methods: [],
        },
      })
      expect(data.payment.razorpay.timeout_seconds).toBeGreaterThan(14 * 60)
      expect(data.payment.razorpay.timeout_seconds).toBeLessThanOrEqual(15 * 60)
      expect(await stock(ring)).toMatchObject({ stocked: 3, promised: 2, counter: 2 })
      expect(await stock(set_)).toMatchObject({ stocked: 1, promised: 1, counter: 1 })
      // Each reservation has the id that the line of the order will have
      const [ids] = await sql<{ same: boolean }>(
        `select array_agg(l.order_line_id order by l.order_line_id) = (select array_agg(line_item_id order by line_item_id)
           from reservation_item where created_by = 'checkout') as same from checkout_hold_line l`,
      )
      expect(ids?.same).toBe(true)
      // The customer's own hold doesn't make the last piece look sold out to them, but it is for everybody else
      expect(totals).toMatchObject({ can_pay: true, warnings: [] })
      expect((await pay(other)).data).toMatchObject({ type: "sold_out" })
      expect(await holds(other)).toEqual([])
    })

    it("tapping Pay again gives the same hold and the same Razorpay order, also twice at once", async () => {
      const ring = await piece("SJ-RG-6403", 1)
      const cart = await cartOf([[ring, 1]])
      const both = await Promise.all([pay(cart), pay(cart)])
      const again = await pay(cart)
      const answers = [...both, again].map(({ data }) => data.payment)
      expect(new Set(answers.map(({ razorpay: r }) => r.order_id)).size).toBe(1)
      // It doesn't make the 15 minutes longer
      expect(new Set(answers.map(({ held_until }) => held_until)).size).toBe(1)
      expect(razorpay.orders.size).toBe(1)
      expect(await holds(cart)).toHaveLength(1)
      expect((await stock(ring)).promised).toBe(1)
      expect(await sql("select 1 from payment_session")).toHaveLength(1)
    })

    it("another address or gift card is a new attempt on the same hold; other pieces are a new hold", async () => {
      const [ring, chain] = [await piece("SJ-RG-6404", 1), await piece("SJ-NS-6405", 1)]
      const cart = await cartOf([[ring, 1]])
      const first = (await pay(cart)).data.payment
      const seen = await version(cart)
      // Only the address: the same amount, but the total's version changes with it
      await send(
        `POST /store/carts/${cart}`,
        {},
        { shipping_address: { ...address(), address_1: "2" } },
      )
      expect(await version(cart)).not.toBe(seen)
      const old = await send(
        `POST /store/carts/${cart}/pay`,
        { [TOTAL_VERSION_HEADER]: seen },
        { method: "online" },
      )
      expect([old.status, old.data.type]).toEqual([409, "total_changed"])
      const second = (await pay(cart)).data.payment
      expect(second.razorpay.order_id).not.toBe(first.razorpay.order_id)
      expect(await holds(cart)).toHaveLength(1)
      const attempts = await sql<{ status: string; line: string }>(
        `select status, buyer->'shipping_address'->>'address_1' as line from checkout_attempt order by created_at`,
      )
      expect(attempts).toEqual([
        { status: "superseded", line: "1" },
        { status: "open", line: "2" },
      ])

      await send(`POST /store/carts/${cart}/line-items`, {}, { variant_id: chain, quantity: 1 })
      expect((await pay(cart)).status).toBe(200)
      expect((await holds(cart)).map(({ status, released }) => [status, released])).toEqual([
        ["closed", true],
        ["active", false],
      ])
      expect([(await stock(ring)).promised, (await stock(chain)).promised]).toEqual([1, 1])
    })

    it("CT-05: one piece short means nothing is held, and the answer names the line", async () => {
      const [ring, few] = [await piece("SJ-RG-6406", 1), await piece("SJ-NS-6407", 3)]
      const cart = await cartOf([
        [ring, 1],
        [few, 3],
      ])
      const seen = await version(cart)
      await setStock(getContainer(), few, 2)
      const { status, data } = await send(
        `POST /store/carts/${cart}/pay`,
        { [TOTAL_VERSION_HEADER]: seen },
        { method: "online" },
      )
      expect([status, data.type]).toEqual([409, "sold_out"])
      expect(data.lines).toEqual([
        {
          line_id: expect.any(String),
          reason: "less_stock",
          text: expect.stringMatching(/^Only 2 of /),
        },
      ])
      expect(data.message).toContain("Nothing was charged")
      expect((await stock(ring)).promised).toBe(0)
      expect(razorpay.calls).toEqual([])
    })

    it("the reserve of a bestseller stays in the shop; made-to-order pieces need no stock", async () => {
      const best = await piece("SJ-RG-6408", 3)
      await keepForCounter(getContainer(), best, 1)
      const three = await cartOf([[best, 3]])
      const refused = (await pay(three)).data
      expect(refused).toMatchObject({ type: "sold_out" })
      expect(refused.lines[0].text).toMatch(/^Only 2 of /)
      expect((await pay(await cartOf([[best, 2]]))).status).toBe(200)

      const made = await piece("SJ-NS-6409", 0, { madeToOrderDays: 5, returnable: false })
      const cart = await cartOf([[made, 1]])
      expect((await pay(cart)).status).toBe(200)
      expect(
        await sql("select backorder from checkout_hold_line where variant_id = ?", [made]),
      ).toEqual([{ backorder: true }])
      expect((await stock(made)).promised).toBe(1)
    })

    it("no address, no delivery, switched off, another total, a price in the body: nothing starts (T33)", async () => {
      const ring = await piece("SJ-RG-6410", 5)
      const { data } = await send(
        "POST /store/carts",
        {},
        { region_id: shop().regionId, items: [{ variant_id: ring, quantity: 1 }] },
      )
      const bare = data.cart.id as string
      const why = async (cart: string, body?: object) => {
        const answer = await pay(cart, {}, body)
        return [answer.status, answer.data.type]
      }
      expect(await why(bare)).toEqual([409, "address_needed"])
      await send(`POST /store/carts/${bare}`, {}, { shipping_address: address() })
      expect(await why(bare)).toEqual([409, "delivery_needed"])

      const cart = await cartOf([[ring, 1]])
      expect(await why(cart, { method: "online", amount: 1 })).toEqual([400, "invalid_data"])
      expect(await why(cart, { method: "bank" })).toEqual([400, "invalid_data"])
      expect(await why(cart, { method: "online", hold: "x" })).toEqual([400, "invalid_data"])
      const blind = await send(`POST /store/carts/${cart}/pay`, {}, { method: "online" })
      expect([blind.status, blind.data.type]).toEqual([409, "total_changed"])
      await set("switches", { online_payment_enabled: false })
      expect(await why(cart)).toEqual([503, "online_payment_off"])
      await set("switches", { checkout_paused: true, checkout_paused_message: "Back at 5" })
      expect(await why(cart)).toEqual([503, "checkout_paused"])
      expect((await stock(ring)).promised).toBe(0)
      expect(razorpay.calls).toEqual([])
    })

    it("AD-22: hidden ways to pay are named for Razorpay's window; if all are hidden nobody can pay", async () => {
      const cart = await cartOf([[await piece("SJ-RG-6411", 5), 1]])
      await set("switches", { payment_methods_hidden: ["emi", "wallet"] })
      expect((await pay(cart)).data.payment.razorpay.hidden_methods).toEqual(["emi", "wallet"])
      const all = ["upi", "card", "netbanking", "wallet", "emi", "paylater"]
      await set("switches", { payment_methods_hidden: all })
      expect((await pay(cart)).data.type).toBe("online_payment_off")
      expect((await send("GET /store/settings")).data.settings.online_payment.enabled).toBe(false)
    })

    it("T34: somebody else's cart can't be paid for or looked at", async () => {
      const me = await logIn()
      const other = await logIn()
      const cart = await cartOf([[await piece("SJ-RG-6412", 5), 1]], { customer_id: me.id })
      for (const headers of [{}, other.headers]) {
        const { status } = await send(`POST /store/carts/${cart}/pay`, headers, {
          method: "online",
        })
        expect(status).toBe(404)
      }
      expect((await pay(cart, me.headers)).status).toBe(200)
    })

    it("Razorpay can't be reached: the pieces stay held, and the next tap works", async () => {
      const ring = await piece("SJ-RG-6413", 1)
      const cart = await cartOf([[ring, 1]])
      razorpay.before = async () => {
        throw new Error("no connection")
      }
      const failed = await pay(cart)
      expect([failed.status, failed.data.type]).toEqual([503, "payment_unavailable"])
      expect((await stock(ring)).promised).toBe(1)
      expect(await sql("select 1 from payment_collection where deleted_at is null")).toEqual([])
      razorpay.before = async () => {}
      expect((await pay(cart)).status).toBe(200)
      expect(await sql("select 1 from checkout_attempt")).toHaveLength(1)
    })

    it("one person can't block the whole shop", async () => {
      const ring = await piece("SJ-RG-6414", 20)
      const mine = address()
      const home = { [IP_HEADER]: newIp() }
      const answers = []
      for (let i = 0; i <= MAX_OPEN_PER_PERSON; i++) {
        answers.push(await pay(await cartOf([[ring, 1]], undefined, mine), home))
      }
      expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 429])
      expect(answers[3]?.data.type).toBe("too_many_open")
      expect((await stock(ring)).promised).toBe(3)
    })

    describe("one person can't keep the last pieces from everybody (ADR 0033)", () => {
      /** So many minutes go by for every hold, and the job of every minute has run */
      async function wait(minutes: number) {
        await sql(
          `update checkout_hold set expires_at = expires_at - make_interval(mins => ?), released_at = released_at - make_interval(mins => ?),
             held_since = held_since - make_interval(mins => ?), check_at = null`,
          [minutes, minutes, minutes] as unknown as string[],
        )
        await expireHolds(getContainer())
      }
      const kinds = [
        ["the same cart", 16, false],
        ["the same cart, changed before the 15 minutes are over", 14, true],
      ] as const
      for (const [who, gap, change] of kinds) {
        it(`${who}: after ${LAST_PIECES_MINUTES} minutes it is somebody else's turn, and later theirs again`, async () => {
          const [ring, other] = [await piece("SJ-RG-6461", 1), await piece("SJ-RG-6462", 50)]
          const cart = await cartOf([[ring, 1]])
          const next = await cartOf([[ring, 1]])
          for (let minutes = 0; minutes < LAST_PIECES_MINUTES; minutes += gap) {
            const { status, data } = await pay(cart)
            expect([minutes, status, data.message]).toEqual([minutes, 200, undefined])
            if (change) {
              const line = { variant_id: other, quantity: 1 }
              expect((await send(`POST /store/carts/${cart}/line-items`, {}, line)).status).toBe(
                200,
              )
            }
            await wait(gap)
          }
          const refused = await pay(cart)
          expect([refused.status, refused.data.type]).toEqual([429, "held_too_long"])
          expect(refused.data.message).toMatch(
            /^These are the last pieces, and we have kept them for you for 45 minutes\. Now others get a chance too\. Please try again at \d{1,2}:\d\d [ap]m\.$/,
          )
          await wait(2)
          expect((await stock(ring)).promised).toBe(0)
          expect((await pay(next)).status).toBe(200)
          await wait(PAUSE_MINUTES + 1)
          expect((await pay(cart)).status).toBe(200)
        })
      }

      it("the same account in another cart, and the same guest on the same network: also refused; others aren't", async () => {
        const ring = await piece("SJ-RG-6463", 1)
        const me = await logIn()
        const mine = { customer_id: me.id, email: me.email }
        const ip = { [IP_HEADER]: newIp() }
        const place = address(newPhone())
        const people = [
          { headers: me.headers, cart: () => cartOf([[ring, 1]], mine) },
          { headers: ip, cart: () => cartOf([[ring, 1]], undefined, place) },
        ]
        for (const { headers, cart } of people) {
          for (let turn = 0; turn < 3; turn++) {
            expect((await pay(await cart(), headers)).status).toBe(200)
            await wait(16)
          }
          expect((await pay(await cart(), headers)).data.type).toBe("held_too_long")
        }
        // Somebody else on the same network, and the same phone number and email typed in elsewhere
        const stranger = { email: newEmail() }
        expect((await pay(await cartOf([[ring, 1]], stranger), ip)).status).toBe(200)
        await wait(16)
        expect((await pay(await cartOf([[ring, 1]], undefined, place))).status).toBe(200)
      })

      it("nobody is refused while there are pieces for others, for made-to-order pieces, or for a cash order", async () => {
        const [many, made] = [
          await piece("SJ-RG-6464", 2),
          await piece("SJ-RG-6465", 0, { madeToOrderDays: 5, returnable: false }),
        ]
        const last = await piece("SJ-RG-6466", 1)
        const [a, b, c] = [
          await cartOf([[many, 1]]),
          await cartOf([[made, 1]]),
          await cartOf([[last, 1]]),
        ]
        for (let turn = 0; turn < 5; turn++) {
          for (const cart of turn < 3 ? [a, b, c] : [a, b])
            expect((await pay(cart)).status).toBe(200)
          await wait(16)
          if (turn === 2) {
            expect((await pay(c)).data.type).toBe("held_too_long")
            const cash = await startPaying(c, {}, "cod")
            expect([cash.status, cash.data.message]).toEqual([200, undefined])
          }
        }
      })
    })

    it("T12 part 1, CO-10: an unpaid hold ends after 15 minutes; running the job twice changes nothing", async () => {
      const ring = await piece("SJ-RG-6415", 1)
      const cart = await cartOf([[ring, 1]])
      await createCoupon(
        getContainer(),
        newCouponSchema.parse({
          code: "HOLD10",
          title: "Ten off",
          offer: { kind: "percent", value_bp: 1000 },
        }),
        "test",
      )
      expect(await chooseCoupon(getContainer(), cart, "HOLD10")).toBeNull()
      expect((await pay(cart)).status).toBe(200)
      const couponHeld = async () =>
        (await sql<{ held: boolean }>("select held_until is not null as held from cart_coupon"))[0]
          ?.held
      expect(await couponHeld()).toBe(true)
      expect(await expireHolds(getContainer(), { now: later(14) })).toBe(0)
      expect((await stock(ring)).promised).toBe(1)

      const twice = await Promise.all([
        expireHolds(getContainer(), { now: later(15.1) }),
        expireHolds(getContainer(), { now: later(15.1) }),
      ])
      expect(twice.sort()).toEqual([0, 1])
      expect(await stock(ring)).toMatchObject({ stocked: 1, promised: 0, counter: 0 })
      expect(await couponHeld()).toBe(false)
      expect(await expireHolds(getContainer(), { now: later(20) })).toBe(0)
      expect(await stock(ring)).toMatchObject({ stocked: 1, promised: 0, counter: 0 })

      // Trying again after that: the same hold with a new quarter of an hour, if the piece is still there
      expect((await pay(cart)).status).toBe(200)
      expect((await holds(cart)).map(({ status }) => status)).toEqual(["active"])
      expect((await stock(ring)).promised).toBe(1)
      await expireHolds(getContainer(), { now: later(15.1) })
      await setStock(getContainer(), ring, 0)
      expect((await pay(cart)).data.type).toBe("sold_out")
    })

    it("the setting for the time is used", async () => {
      await set("payment", { reservation_minutes: 5 })
      const cart = await cartOf([[await piece("SJ-RG-6416", 1), 1]])
      await pay(cart)
      expect(await expireHolds(getContainer(), { now: later(4.9) })).toBe(0)
      expect(await expireHolds(getContainer(), { now: later(5.1) })).toBe(1)
    })

    it("a hold isn't ended when the money has arrived, or while the bank still works on it", async () => {
      const ring = await piece("SJ-RG-6417", 1)
      const cart = await cartOf([[ring, 1]])
      const order = (await pay(cart)).data.payment.razorpay.order_id
      const payment = razorpay.pay(order, { status: "authorized" })
      expect(await expireHolds(getContainer(), { now: later(16) })).toBe(0)
      expect((await stock(ring)).promised).toBe(1)
      // Never decided by the bank: after 5 more minutes the piece is free again
      await expireHolds(getContainer(), { now: later(15 + WAIT_FOR_BANK_MS / MINUTE + 1) })
      expect((await stock(ring)).promised).toBe(0)

      // The webhook got lost, and the job finds the money before it ends the hold (Task 6.5)
      const second = (await pay(cart)).data.payment.razorpay.order_id
      expect(second).toBe(order)
      payment.status = "captured"
      expect(await expireHolds(getContainer(), { now: later(18) })).toBe(0)
      expect((await stock(ring)).promised).toBe(1)
      expect((await holds(cart))[0]?.status).toBe("converted")
      expect(await sql("select source from gateway_payment")).toEqual([{ source: "timer" }])
    })

    it("no answer from Razorpay doesn't keep a piece for ever", async () => {
      const ring = await piece("SJ-RG-6418", 1)
      await pay(await cartOf([[ring, 1]]))
      razorpay.before = async () => {
        throw new Error("no connection")
      }
      expect(await expireHolds(getContainer(), { now: later(16) })).toBe(1)
      expect((await stock(ring)).promised).toBe(0)
    })

    it("a process that died halfway: the pieces come back, whatever was the last step", async () => {
      const ring = await piece("SJ-RG-6419", 1)
      const cart = await cartOf([[ring, 1]])
      await pay(cart)
      // Ended, but the pieces weren't given back yet
      await sql(
        "update checkout_hold set status = 'expired', updated_at = now() - interval '1 minute'",
      )
      expect(await expireHolds(getContainer())).toBe(1)
      expect((await stock(ring)).promised).toBe(0)
      // Written, but never got as far as "active"
      await sql(
        "update checkout_hold set status = 'opening', released_at = null, check_at = null, updated_at = now() - interval '2 minutes'",
      )
      expect(await expireHolds(getContainer())).toBe(1)
      expect((await holds(cart))[0]).toMatchObject({ status: "expired", released: true })
    })

    it("from hold to order: no moment without a reservation, and only once", async () => {
      const ring = await piece("SJ-RG-6420", 1)
      const cart = await cartOf([[ring, 1]])
      await pay(cart)
      const { id = "" } = (await holdNow(cart)) ?? {}
      const reserved = () =>
        sql("select id, updated_at from reservation_item where deleted_at is null")
      const before = await reserved()
      await expect(convertHoldToOrder(sqlFrom(getContainer()), id)).rejects.toThrow(
        "not confirming",
      )
      expect(await keepHoldForPayment(getContainer(), id)).toBe("kept")
      expect(await keepHoldForPayment(getContainer(), id)).toBe("kept")
      expect(await expireHolds(getContainer(), { now: later(60) })).toBe(0)
      expect((await pay(cart)).data.type).toBe("already_paid")
      const db = sqlFrom(getContainer())
      await expect(convertHoldToOrder(db, id)).rejects.toThrow("needs a payment")
      const [attempt] = await sql<{ id: string; order: string }>(
        `select a.id, h.order_id as "order" from checkout_attempt a join checkout_hold h on h.id = a.hold_id where h.id = ?`,
        [id],
      )
      await savePayment(db, razorpay.pay("order_Fake000001"), {
        attemptId: attempt?.id ?? null,
        holdId: id,
        orderId: attempt?.order ?? null,
        outcome: "accepted",
        source: "webhook",
      })
      expect(await convertHoldToOrder(db, id)).toBe(true)
      expect(await convertHoldToOrder(sqlFrom(getContainer()), id)).toBe(false)
      expect(await keepHoldForPayment(getContainer(), id)).toBe("converted")
      expect((await pay(cart)).data.type).toBe("already_paid")
      // Not one statement touched the stock
      expect(await reserved()).toEqual(before)
    })

    it("money after the end: the pieces are taken again, or it says clearly that they are sold", async () => {
      const ring = await piece("SJ-RG-6421", 1)
      const [cart, other] = [await cartOf([[ring, 1]]), await cartOf([[ring, 1]])]
      await pay(cart)
      const { id = "" } = (await holdNow(cart)) ?? {}
      await expireHolds(getContainer(), { now: later(16) })
      expect((await pay(other)).status).toBe(200)
      expect(await keepHoldForPayment(getContainer(), id)).toBe("sold_out")
      expect((await stock(ring)).promised).toBe(1)
      await expireHolds(getContainer(), { now: later(16) })
      expect(await keepHoldForPayment(getContainer(), id)).toBe("kept")
      expect((await stock(ring)).promised).toBe(1)
    })

    it("what somebody pays for can't be changed any more, not even in the database", async () => {
      const cart = await cartOf([[await piece("SJ-RG-6422", 1), 1]])
      await pay(cart)
      const refused = (text: string) =>
        sql(text).then(
          () => "",
          (error: Error) => error.message,
        )
      expect(await refused(`update checkout_attempt set snapshot = '{}'`)).toContain("snapshot")
      expect(await refused(`update checkout_attempt set buyer = '{}'`)).toContain("only be emptied")
      expect(await refused("delete from checkout_hold")).toContain("can not be deleted")
      expect(await refused("update checkout_hold_line set quantity = 9")).toContain(
        "can not be changed",
      )
      expect(await refused("update checkout_hold set status = 'converted'")).toContain(
        "can not go from",
      )
      const [row] = await sql<{ snapshot: any }>("select snapshot from checkout_attempt")
      expect(row?.snapshot).toMatchObject({
        payment: "online",
        chosen_delivery: { code: "standard", latest: expect.anything() },
        lines: [{ quantity: 1, order_line_id: expect.stringMatching(/^ordli_/) }],
      })
      // Nothing about the person in the part that stays
      expect(JSON.stringify(row?.snapshot)).not.toContain(MARKER)
    })

    it("privacy: in the export, emptied after 7 days, and a running payment ends before a deletion", async () => {
      const me = await logIn()
      const ring = await piece("SJ-RG-6423", 1)
      const cart = await cartOf([[ring, 1]], { customer_id: me.id, email: me.email })
      expect((await pay(cart, me.headers)).status).toBe(200)
      const data = await exportData(getContainer(), me.id)
      expect(data?.started_payments).toMatchObject([
        { method: "online", email: me.email, delivery_address: { first_name: MARKER } },
      ])
      const hold = await holdNow(cart)
      expect(await endHold(getContainer(), hold as never, { now: later(16) })).toBe("ended")
      const forget = () => forgetOldHolds(sqlFrom(getContainer()))
      expect(await forget()).toBe(0)
      await sql("update checkout_hold set updated_at = now() - interval '8 days'")
      expect(await forget()).toBe(1)
      expect(await forget()).toBe(0)
      expect(await sql("select buyer from checkout_attempt")).toEqual([{ buyer: null }])
      // Coming back after that starts a new attempt, with an address
      expect((await pay(cart, me.headers)).status).toBe(200)
      expect(await sql("select 1 from checkout_attempt where buyer is not null")).toHaveLength(1)
    })

    it("a cash order takes the pieces too, without Razorpay (more in cod.spec.ts)", async () => {
      const ring = await piece("SJ-RG-6424", 1)
      const cart = await cartOf([[ring, 1]])
      const { totals } = (await send(`GET /store/carts/${cart}/totals?payment=cod`)).data
      const started = await startPayment(getContainer(), cart, {
        method: "cod",
        seen: totals.version,
        ip: "192.0.2.7",
      })
      expect(started).toMatchObject({
        razorpay: null,
        hold: { status: "converted" },
        attempt: { method: "cod", status: "accepted" },
        order: { number: expect.stringMatching(/^SJ\d+$/) },
      })
      expect((await stock(ring)).promised).toBe(1)
      expect(razorpay.calls).toEqual([])
      expect(await sql("select 1 from order_signal where cart_id = ?", [cart])).toHaveLength(1)
    })
  },
})
