import { expect, it, vi } from "vitest"

import { findAccess } from "../../api/_guards/access"
import { parseOrderNumber, trackingReceiver } from "../../orders/find-for-tracking"
import { orderAccess, opensOrder } from "../order-access"

vi.stubEnv("COOKIE_SECRET", "a-fake-secret-for-tests")
const now = Date.parse("2026-12-23T10:00:00Z")
const minutes = (n: number) => now + n * 60_000

it("a pass opens its own order for 30 minutes", () => {
  const { token, expires_at } = orderAccess("order_A", 30, now)
  expect(expires_at).toBe("2026-12-23T10:30:00.000Z")
  expect(opensOrder(token, "order_A", minutes(29))).toBe(true)
  expect(opensOrder(token, "order_A", minutes(30))).toBe(false)
  expect(opensOrder(token, "order_B", now)).toBe(false)
})

it("a pass lasts as long as the owner set", () => {
  const { token, expires_at } = orderAccess("order_A", 5, now)
  expect(expires_at).toBe("2026-12-23T10:05:00.000Z")
  expect(opensOrder(token, "order_A", minutes(4))).toBe(true)
  expect(opensOrder(token, "order_A", minutes(5))).toBe(false)
})

it("a changed, broken or missing pass opens nothing", () => {
  const { token } = orderAccess("order_A", 30, now)
  const [, until = "", signature = ""] = token.split(".")
  const changed = [
    `order_B.${until}.${signature}`,
    `order_A.${Number(until) + 9999}.${signature}`,
    `order_A.${until}.${"0".repeat(64)}`,
    `order_A.${until}`,
    `${token}0`,
    "",
    undefined,
  ]
  for (const wrong of changed) {
    expect(opensOrder(wrong, "order_A", now)).toBe(false)
    expect(opensOrder(wrong, "order_B", now)).toBe(false)
  }
})

it("a pass made with another secret opens nothing", () => {
  const { token } = orderAccess("order_A", 30, now)
  vi.stubEnv("COOKIE_SECRET", "another-fake-secret")
  expect(opensOrder(token, "order_A", now)).toBe(false)
  vi.stubEnv("COOKIE_SECRET", "a-fake-secret-for-tests")
})

it("reads order numbers the way people type them", () => {
  for (const typed of ["10482", "SJ10482", "sj 10482", "#10482", "# SJ-10482 "]) {
    expect(parseOrderNumber(typed)).toBe(10482)
  }
  for (const typed of ["", "SJ", "10482x", "1e5", "-", "1234567890", "10 482"]) {
    expect(parseOrderNumber(typed)).toBeNull()
  }
})

it("sends the code to the order's own phone or email, never to a typed one", () => {
  const order = {
    id: "order_A",
    number: 1,
    placed_at: new Date(now),
    status: "placed" as const,
    email: "Priya@Example.com",
    phone: "+919800000010",
  }
  expect(trackingReceiver(order, false)).toEqual({ channel: "email", to: "priya@example.com" })
  expect(trackingReceiver(order, true)).toEqual({ channel: "whatsapp", to: "+919800000010" })
  expect(trackingReceiver({ ...order, email: null }, false)).toBeNull()
})

it("finds the rule of a route like the router does, and none for an unknown route", () => {
  const route = (method: string, path: string) => findAccess(method, path)?.route
  expect(route("GET", "/store/orders/order_A")).toBe("GET /store/orders/:id")
  expect(route("head", "/Store/ORDERS/order_A/")).toBe("GET /store/orders/:id")
  expect(findAccess("GET", "/store/orders/order%5FA")?.params).toEqual({ id: "order_A" })
  for (const path of [
    "/store",
    "/store/orders//",
    "/store/orders/a/b",
    "/store/new-route",
    "/store/orders/%E0%A4%A",
    "/store/orders/order_A//",
  ]) {
    expect(route("GET", path)).toBeUndefined()
  }
  expect(route("PUT", "/store/orders/order_A")).toBeUndefined()
})
