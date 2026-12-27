/// <reference types="jest" />
/**
 * Second audit of Phases 1 to 5 (26 Dec 2026). Odd input to every route, with real ids, so it gets past the ownership check: no answer may be a
 * server error (5xx), and none may show statements of the database or places in the code (rules 8 and 10).
 */
// First, before the app starts
import { storeRoutes } from "../helpers/routes"

import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { STORE_ACCESS } from "../../src/api/_guards/access"
import { CURRENT_NOTICE } from "../../src/privacy/notice"
import { buy, fullCart } from "../helpers/orders"
import { adminHeaders } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

// ODD_SECONDS=700 sends everything; without it a mixed part of it. ODD_REPORT=<folder> keeps the answers
const SECONDS = Number(process.env.ODD_SECONDS ?? 120)
jest.setTimeout((SECONDS + 120) * 1000)

const ZERO = "a\u0000b"
const LONG = "x".repeat(20_000)
const ODD: unknown[] = [
  ZERO,
  "' or 1=1 --",
  "%",
  "\\",
  "\u202e💍झुमका",
  LONG,
  "",
  " ",
  -1,
  0,
  0.5,
  1e21,
  2 ** 53,
  null,
  true,
  [],
  ["x"],
  {},
  { a: { b: ZERO } },
  "2026-13-45",
  "NaN",
]
const ODD_QUERY = [
  "",
  "%00",
  "%27%20or%201%3D1",
  "-1",
  "0",
  "0.5",
  "1e9",
  "99999999999999999999",
  "NaN",
  "%F0%9F%92%8D%20%E0%A4%9D%E0%A5%81",
  "x".repeat(3000),
  "%5C",
  "null",
  "true",
]
const ODD_IDS = [
  "x",
  "%00",
  "%27%20or%201%3D1",
  "%F0%9F%92%8D",
  "a".repeat(400),
  "..%2Fadmin",
  "%5C",
  "null",
  "0",
]
const INSIDES =
  /\b(insert into|select .* from |update "\w+" set)|syntax error at|violates|invalid byte sequence|node_modules|\/src\/|\bat \w+.*:\d+:\d+/i

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, logIn, address, shop } = shopVisitors(api, getContainer)

    async function sweep(
      name: string,
      jobs: { route: string; headers: Headers; body?: unknown }[],
    ) {
      const until = Date.now() + SECONDS * 1000
      const answers: Record<string, number> = {}
      const problems = new Map<string, string>()
      let sent = 0
      let at = 0
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          while (at < jobs.length && Date.now() < until) {
            const { route, headers, body } = jobs[at++] as (typeof jobs)[number]
            const began = Date.now()
            const answer = await send(route, headers, body).catch((error: Error) => ({
              status: 0,
              data: String(error),
            }))
            sent++
            answers[answer.status] = (answers[answer.status] ?? 0) + 1
            const text =
              typeof answer.data === "string" ? answer.data : JSON.stringify(answer.data ?? "")
            const bad =
              answer.status >= 500 || answer.status === 0
                ? "server error"
                : INSIDES.test(text)
                  ? "shows insides"
                  : Date.now() - began > 8000
                    ? "slow"
                    : ""
            const key = `${bad} ${route.split("?")[0]?.slice(0, 90)}`
            if (bad && !problems.has(key)) {
              problems.set(
                key,
                `${bad}: ${route.slice(0, 140)} body=${JSON.stringify(body)?.slice(0, 200)} -> ${answer.status} ${text.slice(0, 200)}`,
              )
            }
          }
        }),
      )
      if (process.env.ODD_REPORT)
        writeFileSync(
          `${process.env.ODD_REPORT}/odd-${name}.json`,
          JSON.stringify(
            { planned: jobs.length, sent, answers, problems: [...problems.values()] },
            null,
            1,
          ),
        )
      return { sent, planned: jobs.length, problems: [...problems.values()] }
    }
    const mutated = (valid: Record<string, unknown>): unknown[] => [
      [],
      "text",
      null,
      { ...valid, __proto__x: 1 },
      ...Object.keys(valid).flatMap((field) => ODD.map((odd) => ({ ...valid, [field]: odd }))),
    ]

    it("the shop's routes answer odd input with a refusal", async () => {
      const me = await logIn()
      const buyer = { customer_id: me.id, email: me.email, address: address() }
      const saved = await send("POST /store/customers/me/addresses", me.headers, address())
      const cart = await fullCart(getContainer(), shop(), buyer)
      const { orderId } = await buy(getContainer(), shop(), buyer)
      const ids: Record<string, string> = {
        address_id: saved.data.customer.addresses[0].id,
        line_id: cart.itemId,
      }
      const code = {
        email: "odd@example.com",
        phone: "9811122233",
        request_id: `code_${"a".repeat(32)}`,
        code: "123456",
      }
      const token = "a".repeat(60)
      const order = {
        order_number: "SJ10001",
        email: me.email,
        phone: "9811122233",
        number: "SJ10001",
        contact: me.email,
      }
      const VALID: Record<string, Record<string, unknown>> = {
        "POST /store/auth/otp/request": { email: "odd@example.com", turnstile_token: "t" },
        "POST /store/auth/otp/verify": { ...code, cart_id: "cart_x" },
        "POST /store/consent": {
          analytics_cookies: true,
          ads_cookies: false,
          notice_version: CURRENT_NOTICE,
          anonymous_id: `anon_${"a".repeat(32)}`,
        },
        "POST /store/consent/email": { token, marketing_email: true },
        "POST /store/search": { q: "jhumka", filters: {} },
        "POST /store/search/clicks": { search_id: `slog_${"a".repeat(20)}`, product_id: "prod_x" },
        "POST /store/customers/me": {
          first_name: "A",
          last_name: "B",
          phone: "9811122233",
          metadata: { a: 1 },
        },
        "POST /store/customers/me/addresses": address(),
        "POST /store/customers/me/addresses/:address_id": address(),
        "PUT /store/customers/me/preferences": {
          marketing_email: true,
          marketing_whatsapp: true,
          notice_version: CURRENT_NOTICE,
          source: "account",
        },
        "POST /store/customers/me/contacts": { ...code, turnstile_token: "t" },
        "POST /store/customers/me/contacts/code": { turnstile_token: "t" },
        "POST /store/customers/me/contacts/verify": code,
        "POST /store/customers/me/delete-request/code": { turnstile_token: "t" },
        "POST /store/customers/me/delete-request": { request_id: code.request_id, code: code.code },
        "POST /store/carts": {
          region_id: "reg_x",
          email: "odd@example.com",
          items: [{ variant_id: "variant_x", quantity: 1 }],
          shipping_address: address(),
          metadata: { utm_source: "x" },
        },
        "POST /store/carts/:id": {
          email: "odd@example.com",
          shipping_address: address(),
          billing_address: address(),
          metadata: { utm_source: "x" },
          promo_codes: ["X"],
          region_id: "reg_x",
        },
        "POST /store/carts/:id/store-credit": { use: true },
        "POST /store/orders/:id/money-back": {
          refund_id: "rreq_x",
          way: "bank",
          name: "Asha Kumari",
          account_number: "001234567890",
          ifsc: "HDFC0001234",
        },
        "POST /store/carts/:id/line-items": {
          variant_id: shop().variantId,
          quantity: 1,
          metadata: { a: 1 },
        },
        "POST /store/carts/:id/line-items/:line_id": { quantity: 1, metadata: { a: 1 } },
        "POST /store/carts/:id/consent": { marketing_email: true, notice_version: CURRENT_NOTICE },
        "POST /store/carts/:id/pay": { method: "online" },
        "POST /store/carts/:id/payment-callback": {
          razorpay_payment_id: "pay_Fake000001",
          razorpay_order_id: "order_Fake000001",
          razorpay_signature: "0".repeat(64),
        },
        "POST /store/payment-link": { token, cart_id: "cart_x" },
        "POST /store/carts/:id/gift-wrap": { message: "Hello" },
        "POST /store/carts/:id/coupon": { code: "DIWALI10" },
        "POST /store/carts/:id/shipping-methods": { option_id: shop().optionId, data: { a: 1 } },
        "POST /store/carts/:id/tax-identity": { kind: "pan", pan: "ABCDE1234F" },
        "POST /store/shipping-options/:id/calculate": { cart_id: cart.cartId, data: { a: 1 } },
        "POST /store/orders/:id/cancel": { reason: "changed_mind" },
        "POST /store/orders/:id/return-files": { type: "image/jpeg", size: 1000 },
        "POST /store/orders/:id/returns": {
          pieces: [
            { order_line_id: "ordli_x", quantity: 1, reason: "damaged", outcome: "exchange" },
          ],
          files: [`proof_${"a".repeat(32)}`],
          note: "Broken",
        },
        "POST /store/orders/track": order,
        "POST /store/orders/track/code": { ...order, turnstile_token: "t" },
        "POST /store/orders/track/verify": {
          ...order,
          request_id: code.request_id,
          code: code.code,
        },
      }
      const QUERY = [
        "limit",
        "offset",
        "fields",
        "order",
        "q",
        "id",
        "category",
        "min_price",
        "max_price",
        "sort",
        "size",
        "path",
        "payment",
        "seen",
        "shipping_option_id",
        "pincode",
        "variant_id",
        "product_id",
        "cart_id",
        "region_id",
        "handle",
        "created_at[$gt]",
        "limit[]",
        "q[a]",
      ]
      const skip = ["POST /store/auth/logout"]
      const jobs = storeRoutes()
        .filter((route) => !skip.includes(route) && !("closed" in (STORE_ACCESS[route] ?? {})))
        .flatMap((route) => {
          const [method = "", url = ""] = route.split(" ")
          const headers = me.headers
          const real = url.replace(
            /:(\w+)/g,
            (_, name: string) =>
              ids[name] ??
              (url.includes("/orders/")
                ? orderId
                : url.includes("/carts/") || url.includes("/dev/")
                  ? cart.cartId
                  : url.includes("shipping-options")
                    ? shop().optionId
                    : name === "pin"
                      ? "110043"
                      : "x"),
          )
          const other = url.includes(":")
            ? ODD_IDS.map((id) => ({
                route: `${method} ${url.replace(/:\w+/g, id)}`,
                headers,
                body: method === "GET" ? undefined : (VALID[route] ?? {}),
              }))
            : []
          if (method === "GET")
            return [
              ...other,
              ...QUERY.flatMap((name) =>
                ODD_QUERY.map((value) => ({ route: `GET ${real}?${name}=${value}`, headers })),
              ),
            ]
          if (method === "DELETE") return other
          return [
            ...other,
            ...mutated(VALID[route] ?? { a: 1 }).map((body) => ({
              route: `${method} ${real}`,
              headers,
              body,
            })),
          ]
        })
      // Mixed, so a time limit leaves out a little of everything instead of the last routes
      const mixed = jobs
        .map((job, i) => ({ job, at: (i * 7919) % jobs.length }))
        .sort((a, b) => a.at - b.at)
        .map(({ job }) => job)
      const result = await sweep("store", mixed)
      expect(result.problems).toEqual([])
    })

    it("the admin's own routes answer odd input with a refusal, and nobody without a login gets in", async () => {
      const { headers } = await adminHeaders(getContainer())
      const root = path.resolve(__dirname, "../../src/api")
      const files = (readdirSync(`${root}/admin`, { recursive: true }) as string[])
        .filter((file) => path.basename(file) === "route.ts")
        .map((file) => `${root}/admin/${file}`)
      const routes = files.flatMap((file) =>
        [
          ...readFileSync(file, "utf8").matchAll(
            /export (?:async function|const) (GET|POST|PUT|DELETE)/g,
          ),
        ].map(
          ([, method]) =>
            `${method} ${file
              .slice(root.length)
              .replace("/route.ts", "")
              .replace(/\[(\w+)\]/g, ":$1")}`,
        ),
      )
      expect(routes.length).toBeGreaterThan(40)
      const open: string[] = []
      for (const route of routes) {
        const { status } = await send(
          route.replace(/:\w+/g, "x"),
          {},
          route.startsWith("GET") ? undefined : {},
        )
        if (status !== 401) open.push(`${route} ${status}`)
      }
      const note = { reason: "a reason" }
      const VALID: Record<string, Record<string, unknown>> = {
        "POST /admin/checkout-exceptions/:id/resolve": { note: "a note" },
        "POST /admin/cod-blocks": { who: "9811122233", reason: "refused twice" },
        "POST /admin/counter-sales": { product_code: "SJ-NS-0901", qty: 1, key: "abcdefgh1" },
        "POST /admin/coupons": {
          code: "ODD10",
          title: "Ten off",
          offer: { kind: "percent", value_bp: 1000 },
          min_order_paise: 0,
          per_customer_limit: 1,
          total_limit: 1,
          starts_at: null,
          ends_at: null,
          category_ids: [],
          listed: false,
          first_order_only: false,
          online_only: false,
        },
        "POST /admin/coupons/:id": { active: false, listed: true, total_limit: 5, ends_at: null },
        "POST /admin/ledger/adjustments": {
          key: "abcdefgh1",
          direction: "+",
          amount_paise: 100,
          ...note,
        },
        "POST /admin/ledger/cod-remittances": {
          utr: "UTR000001",
          received_at: "2026-12-01T00:00:00Z",
          orders: [{ order_id: "order_1", amount_paise: 100 }],
        },
        "POST /admin/ledger/:id/reverse": note,
        "POST /admin/order-ops/:id/cancel": { by: "shop", ...note },
        "POST /admin/order-ops/:id/confirm": note,
        "POST /admin/order-ops/:id/hold": note,
        "POST /admin/order-ops/:id/release": note,
        "POST /admin/order-ops/:id/files": { purpose: "packing", type: "video/mp4", size: 1000 },
        "POST /admin/order-ops/:id/packing": {
          pieces: [{ order_line_id: "ordli_x", tag_number: "SJ 1001", weight_dg: 250 }],
          files: [`proof_${"a".repeat(32)}`],
        },
        "POST /admin/return-requests/:id/approve": {},
        "POST /admin/return-requests/:id/received": {},
        "POST /admin/return-requests/:id/refuse": note,
        "POST /admin/return-requests/:id/sent-back": { note: "a note" },
        "POST /admin/return-requests/:id/check": {
          pieces: [
            { id: "rpiece_x", tag_number: "SJ1001", weight_dg: 250, photos_match: true, note: "a" },
          ],
          files: [`proof_${"a".repeat(32)}`],
        },
        "POST /admin/return-requests/:id/outcome": {
          pieces: [{ id: "rpiece_x", outcome: "refund" }],
        },
        "POST /admin/payment-checks": { payment_id: "pay_Fake000001" },
        "POST /admin/product-codes": { prefix: "SJ-NS" },
        "POST /admin/reconciliation-runs": { hours: 1 },
        "POST /admin/redirects": { from_path: "/old-page/", to_path: "/new-page/" },
        "POST /admin/refund-requests": {
          key: "abcdefgh1",
          order_id: "order_1",
          type: "goodwill",
          amount_paise: 100,
          note: "a note",
        },
        "POST /admin/refund-requests/:id/approve": {},
        "POST /admin/refund-requests/:id/reject": note,
        "POST /admin/refund-requests/:id/retry": {},
        "POST /admin/refund-requests/:id/done": { gateway_refund_id: "rfnd_Fake00001" },
        "POST /admin/search-synonyms": {
          term: "jhumka",
          synonyms: ["jumka"],
          words: ["jumka", "jhumka"],
          is_active: true,
        },
        "POST /admin/search-synonyms/:id": {
          term: "jhumka",
          synonyms: ["jumka"],
          words: ["jumka", "jhumka"],
          is_active: true,
        },
        "POST /admin/shop-settings/:name": { value: {}, version: 0 },
        "POST /admin/login-codes": { email_per_day: 5, whatsapp_per_day: 5, whatsapp_login: false },
        "POST /admin/catalogue/imports": { image_source: "zip", publish: false },
      }
      const QUERY = [
        "limit",
        "offset",
        "status",
        "type",
        "payment_id",
        "days",
        "kind",
        "state",
        "price_list_id",
        "to_check",
        "month",
        "order_id",
        "day",
        "q",
      ]
      const jobs = routes.flatMap((route) => {
        const [method = "", url = ""] = route.split(" ")
        const real = url.replace(":name", "codes").replace(/:\w+/g, "x1")
        const other = url.includes(":")
          ? ODD_IDS.map((id) => ({
              route: `${method} ${url.replace(/:\w+/g, id)}`,
              headers,
              body: method === "GET" ? undefined : (VALID[route] ?? {}),
            }))
          : []
        if (method === "GET")
          return [
            ...other,
            ...QUERY.flatMap((name) =>
              ODD_QUERY.map((value) => ({ route: `GET ${real}?${name}=${value}`, headers })),
            ),
          ]
        if (method === "DELETE") return other
        return [
          ...other,
          ...mutated(VALID[route] ?? { a: 1 }).map((body) => ({
            route: `${method} ${real}`,
            headers,
            body,
          })),
        ]
      })
      const mixed = jobs
        .map((job, i) => ({ job, at: (i * 7919) % jobs.length }))
        .sort((a, b) => a.at - b.at)
        .map(({ job }) => job)
      const result = await sweep("admin", mixed)
      expect({ open, problems: result.problems }).toEqual({ open: [], problems: [] })
    })
  },
})
