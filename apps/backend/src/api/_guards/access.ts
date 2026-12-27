/**
 * Who may use which /store route (Task 4.3; PRD §12 Ownership, T34; docs/adr/0015).
 *
 * A route that is missing here answers 404 to everybody, and the sweep test (ownership.spec.ts) fails until it is
 * added. `open` is the only way to skip the ownership check: it needs a reason, and a person must review it.
 */

/** What an id can point to. Each kind has its check in ownership.ts. */
export type Kind = "cart" | "cart_item" | "cart_address" | "order" | "address" | "tax_document"

export type OwnedId = {
  from: "params" | "query" | "body"
  name: string
  kind: Kind
  /** May be left out. Any other id that is missing answers 404. */
  optional?: true
}

export type Access =
  /** For everybody; shows nothing that belongs to one person */
  | { open: string }
  /** For logged-in customers. The route itself uses only the id of the login, and `owns` checks the other ids. */
  | { login: true; owns?: OwnedId[] }
  /** Every id named here must belong to whoever asks */
  | { owns: OwnedId[] }
  /** For nobody: Medusa has the route, the shop doesn't use it */
  | { closed: string }

const id = (kind: Kind, from: OwnedId["from"] = "params", name = "id"): OwnedId => ({
  from,
  name,
  kind,
})
const cart = id("cart")
const cartInBody = id("cart", "body", "cart_id")
const cartAddresses: OwnedId[] = ["shipping_address", "billing_address"].map((name) => ({
  from: "body",
  name,
  kind: "cart_address",
  optional: true,
}))

const CATALOGUE = { open: "The catalogue is the same for every visitor" }
const SHOP = { open: "Facts about the shop, the same for every visitor" }
const CODES = { open: "Logging in; protected by the code itself (ADR 0014)" }
const TRACKING = { open: "Needs the order number and its phone number; details only after a code" }
const NO_TRANSFER = {
  closed:
    "Order transfer isn't in the PRD, and Medusa shows the whole order to whoever asks for it",
}

const OWN_COUPONS = {
  closed: "One coupon per order, with our own conditions: /store/carts/:id/coupon (ADR 0022)",
}

/** Medusa's way to an order holds no pieces and sends money back when something fails (ADR 0024) */
const OWN_CHECKOUT = {
  closed: "Orders are made by /store/carts/:id/pay and a confirmed payment (ADRs 0024 and 0028)",
}

export const STORE_ACCESS: Record<string, Access> = {
  "GET /store/products": CATALOGUE,
  "GET /store/products/:id": CATALOGUE,
  "GET /store/product-variants": CATALOGUE,
  "GET /store/product-variants/:id": CATALOGUE,
  "GET /store/product-categories": CATALOGUE,
  "GET /store/product-categories/:id": CATALOGUE,
  "GET /store/product-options": CATALOGUE,
  "GET /store/product-options/:id": CATALOGUE,
  "GET /store/product-tags": CATALOGUE,
  "GET /store/product-tags/:id": CATALOGUE,
  "GET /store/product-types": CATALOGUE,
  "GET /store/product-types/:id": CATALOGUE,
  "GET /store/collections": CATALOGUE,
  "GET /store/collections/:id": CATALOGUE,
  "GET /store/catalog/products": CATALOGUE,
  "GET /store/catalog/products/:handle": CATALOGUE,
  "GET /store/catalog/categories": CATALOGUE,
  "GET /store/catalog/collections": CATALOGUE,
  "GET /store/search": CATALOGUE,
  "POST /store/search": CATALOGUE,
  "GET /store/search/suggest": CATALOGUE,
  "GET /store/search/popular": CATALOGUE,
  "POST /store/search/clicks": CATALOGUE,

  "GET /store/currencies": SHOP,
  "GET /store/currencies/:code": SHOP,
  "GET /store/locales": SHOP,
  "GET /store/regions": SHOP,
  "GET /store/regions/:id": SHOP,
  "GET /store/payment-providers": SHOP,
  "GET /store/return-reasons": SHOP,
  "GET /store/return-reasons/:id": SHOP,
  "GET /store/redirects/resolve": SHOP,
  "GET /store/settings": SHOP,
  "GET /store/offers": SHOP,
  "GET /store/pincode/:pin": { open: "India Post's list, the same for every visitor" },

  "GET /store/auth/methods": CODES,
  "POST /store/auth/otp/request": CODES,
  "POST /store/auth/otp/verify": CODES,
  "POST /store/auth/logout": { login: true },

  "GET /store/consent": SHOP,
  "POST /store/consent": { open: "A visitor's own cookie choice; the answer shows nothing stored" },

  "POST /store/consent/email": {
    open: "Works only with the encrypted link from our email; the answer shows nothing stored",
  },

  "POST /store/customers": { closed: "Accounts are made by logging in with a code (ADR 0014)" },
  "GET /store/customers/me": { login: true },
  "POST /store/customers/me": { login: true },
  "POST /store/customers/me/contacts/code": { login: true },
  "POST /store/customers/me/contacts": { login: true },
  "POST /store/customers/me/contacts/verify": { login: true },
  "GET /store/customers/me/preferences": { login: true },
  "PUT /store/customers/me/preferences": { login: true },
  "GET /store/customers/me/export": { login: true },
  "GET /store/customers/me/delete-request": { login: true },
  "POST /store/customers/me/delete-request": { login: true },
  "POST /store/customers/me/delete-request/code": { login: true },
  "GET /store/customers/me/addresses": { login: true },
  "POST /store/customers/me/addresses": { login: true },
  "GET /store/customers/me/store-credit": { login: true },
  "GET /store/customers/me/addresses/:address_id": {
    login: true,
    owns: [id("address", "params", "address_id")],
  },
  "POST /store/customers/me/addresses/:address_id": {
    login: true,
    owns: [id("address", "params", "address_id")],
  },
  "DELETE /store/customers/me/addresses/:address_id": {
    login: true,
    owns: [id("address", "params", "address_id")],
  },

  /** The test page for payments: closed in production by the route itself (docs/adr/0031) */
  "GET /store/dev/checkouts/:id": { owns: [cart] },

  "POST /store/carts": { owns: cartAddresses },
  "GET /store/carts/:id": { owns: [cart] },
  "POST /store/carts/:id": { owns: [cart, ...cartAddresses] },
  "POST /store/carts/:id/complete": OWN_CHECKOUT,
  "POST /store/carts/:id/customer": { login: true, owns: [cart] },
  "POST /store/carts/:id/line-items": { owns: [cart] },
  "POST /store/carts/:id/line-items/:line_id": {
    owns: [cart, id("cart_item", "params", "line_id")],
  },
  "DELETE /store/carts/:id/line-items/:line_id": {
    owns: [cart, id("cart_item", "params", "line_id")],
  },
  "POST /store/carts/:id/consent": { owns: [cart] },
  "POST /store/carts/:id/order-access": { owns: [cart] },
  "GET /store/carts/:id/totals": { owns: [cart] },
  "POST /store/carts/:id/pay": { owns: [cart] },
  "POST /store/carts/:id/payment-callback": { owns: [cart] },
  "GET /store/carts/:id/payment-status": { owns: [cart] },
  "POST /store/payment-link": {
    open: "Works only with the sealed key from our message; an account's cart also needs its login (ADR 0028)",
  },
  "POST /store/carts/:id/gift-wrap": { owns: [cart] },
  "DELETE /store/carts/:id/gift-wrap": { owns: [cart] },
  "POST /store/carts/:id/store-credit": { owns: [cart] },
  "GET /store/carts/:id/offers": { owns: [cart] },
  "POST /store/carts/:id/coupon": { owns: [cart] },
  "DELETE /store/carts/:id/coupon": { owns: [cart] },
  "POST /store/carts/:id/promotions": OWN_COUPONS,
  "DELETE /store/carts/:id/promotions": OWN_COUPONS,
  "POST /store/carts/:id/shipping-methods": { owns: [cart] },
  "GET /store/carts/:id/delivery": { owns: [cart] },
  "GET /store/carts/:id/checkout-rules": { owns: [cart] },
  "POST /store/carts/:id/tax-identity": { owns: [cart] },
  "POST /store/carts/:id/taxes": { owns: [cart] },
  "GET /store/shipping-options": { owns: [id("cart", "query", "cart_id")] },
  "POST /store/shipping-options/:id/calculate": { owns: [cartInBody] },
  "POST /store/payment-collections": OWN_CHECKOUT,
  "POST /store/payment-collections/:id/payment-sessions": OWN_CHECKOUT,
  "POST /store/payment-collections/:id/payment-sessions/:session_id": OWN_CHECKOUT,

  "GET /store/orders": { login: true },
  "GET /store/orders/:id": { owns: [id("order")] },
  "GET /store/orders/summaries": { login: true },
  "GET /store/orders/:id/summary": { owns: [id("order")] },
  "POST /store/orders/:id/cancel": { owns: [id("order")] },
  "GET /store/orders/:id/tax-documents": { owns: [id("order")] },
  "GET /store/orders/:id/tax-documents/:document_id": {
    owns: [id("order"), id("tax_document", "params", "document_id")],
  },
  "GET /store/orders/:id/money-back": { owns: [id("order")] },
  "POST /store/orders/:id/money-back": { owns: [id("order")] },
  "GET /store/orders/:id/returns": { owns: [id("order")] },
  "POST /store/orders/:id/returns": { owns: [id("order")] },
  "POST /store/orders/:id/return-files": { owns: [id("order")] },
  "POST /store/orders/track": TRACKING,
  "POST /store/orders/track/code": TRACKING,
  "POST /store/orders/track/verify": TRACKING,
  "POST /store/orders/:id/transfer/request": NO_TRANSFER,
  "POST /store/orders/:id/transfer/accept": NO_TRANSFER,
  "POST /store/orders/:id/transfer/decline": NO_TRANSFER,
  "POST /store/orders/:id/transfer/cancel": NO_TRANSFER,
  "POST /store/returns": {
    closed:
      "In Medusa's route the browser chooses the price. Ours: /store/orders/:id/returns (ADR 0037)",
  },
}

export type FoundAccess = { route: string; access: Access; params: Record<string, string> }

const ROUTES = Object.entries(STORE_ACCESS)
  .map(([route, access]) => {
    const [method = "", path = ""] = route.split(" ")
    return { route, access, method, segments: path.split("/") }
  })
  // A fixed word goes before a parameter in the same place, as in Medusa's router
  .sort((a, b) => {
    const at = a.segments.findIndex(
      (segment, i) => segment.startsWith(":") !== (b.segments[i] ?? "").startsWith(":"),
    )
    return at < 0 ? 0 : a.segments[at]?.startsWith(":") ? 1 : -1
  })

/** Reads an address the way Express does: capitals and one slash at the end make no difference. */
export function findAccess(method: string, path: string): FoundAccess | null {
  const wanted = method.toUpperCase() === "HEAD" ? "GET" : method.toUpperCase()
  const parts = path.replace(/\/$/, "").split("/")
  for (const { route, access, method, segments } of ROUTES) {
    if (method !== wanted || segments.length !== parts.length) continue
    const params: Record<string, string> = {}
    const fits = segments.every((segment, i) => {
      const part = parts[i] as string
      if (!segment.startsWith(":")) return segment === part.toLowerCase()
      try {
        params[segment.slice(1)] = decodeURIComponent(part)
      } catch {
        return false
      }
      return part !== ""
    })
    if (fits) return { route, access, params }
  }
  return null
}
