import {
  allowFields,
  authenticate,
  configureStoreSearch,
  defineMiddlewares,
  errorHandler,
  getHttpResponseFromError,
  type MedusaErrorHandlerFunction,
} from "@medusajs/framework/http"
import * as Sentry from "@sentry/node"
import { guardCustomerSession, staffLoginOnly } from "../auth/session"
import { Refusal } from "../checkout/refusal"
import { reportRequestError } from "../lib/sentry"
import { invitedStaffOnly } from "../auth/staff-invite"
import { lockExchangeCarts } from "./_guards/exchange-carts"
import { refuseOddInput } from "./_guards/odd-input"
import { guardOwnership } from "./_guards/ownership"
import { ownerOnly } from "./_guards/owner-only"
import { peopleOnly } from "./_guards/people-only"
import {
  checkCartAddresses,
  checkPriceListPrices,
  checkReopenedPriceList,
  checkSavedAddress,
  closedRoute,
  knownDelivery,
  limitPerMinute,
  noteWhoChangedPrices,
  refusePromoCodes,
  refuseUnprovenContact,
  refusePrices,
  useCouponsPage,
  readOnlyRoute,
  receiveImportFiles,
  wholePieces,
} from "./_middlewares"

const medusaErrorHandler = errorHandler()
/** Shared by the three tracking routes */
const limitTracking = limitPerMinute(10)

// Reports server errors (5xx) to Sentry, then answers exactly as Medusa would. When Sentry is off,
// captureException does nothing (Task 2A.5).
const reportingErrorHandler: MedusaErrorHandlerFunction = (error, req, res, next) => {
  if (error instanceof Refusal) {
    res.setHeader("Cache-Control", "no-store")
    res.status(error.status).json(error.body)
    return
  }
  // A web address with broken %-coding is the visitor's mistake, not a server error
  if (error instanceof URIError) {
    res.status(400).json({ type: "invalid_data", message: "This address is not valid." })
    return
  }
  reportRequestError(
    error,
    getHttpResponseFromError(error).statusCode,
    req,
    Sentry.captureException,
  )
  medusaErrorHandler(error, req, res, next)
}

// The product index declares filterable `status` and `sales_channel_ids`, so
// the route narrows it to published products in the key's sales channels.
export default defineMiddlewares({
  errorHandler: reportingErrorHandler,
  routes: [
    // Before everything that asks the database, also before the logins
    ...["/store/{*splat}", "/admin/{*splat}", "/auth/{*splat}"].map((matcher) => ({
      matcher,
      middlewares: [refuseOddInput],
    })),
    // Every change by the staff names a person (Phase 7 review, ADR 0039)
    { matcher: "/admin/{*splat}", middlewares: [peopleOnly] },
    // Logins and ownership (Tasks 4.2 and 4.3, ADRs 0014 and 0015). The first two run before everything else on these paths.
    {
      matcher: "/store/{*splat}",
      middlewares: [guardCustomerSession, guardOwnership, refusePrices],
    },
    { matcher: "/store/carts/{*splat}", middlewares: [lockExchangeCarts] },
    { matcher: "/auth/{*splat}", middlewares: [staffLoginOnly] },
    { matcher: "/auth/:actor_type/:auth_provider/register", middlewares: [invitedStaffOnly] },
    // Payment webhooks (Task 6.3, ADR 0026). The signature is over the message exactly as it came. Medusa's own way is closed.
    {
      method: ["POST"],
      matcher: "/hooks/razorpay",
      bodyParser: { preserveRawBody: true, sizeLimit: "1mb" },
    },
    { matcher: "/hooks/payment/{*splat}", middlewares: [closedRoute] },
    // Against floods only; the real limits on codes are in src/auth/codes.ts
    { method: ["POST"], matcher: "/store/auth/otp/{*splat}", middlewares: [limitPerMinute(60)] },
    // Nobody can try many phone numbers for one order (TR-01)
    { method: ["POST"], matcher: "/store/orders/track", middlewares: [limitTracking] },
    { method: ["POST"], matcher: "/store/orders/track/{*splat}", middlewares: [limitTracking] },
    {
      method: ["POST"],
      matcher: "/store/auth/logout",
      middlewares: [authenticate("customer", ["bearer"])],
    },
    { method: ["POST"], matcher: "/store/customers/me", middlewares: [refuseUnprovenContact] },
    // Every address a customer can save or send is checked, and gets its state from the pincode (Task 4.4, ADR 0016)
    ...["/store/customers/me/addresses", "/store/customers/me/addresses/:address_id"].map(
      (matcher) => ({ method: ["POST" as const], matcher, middlewares: [checkSavedAddress] }),
    ),
    ...["/store/carts", "/store/carts/:id"].map((matcher) => ({
      method: ["POST" as const],
      matcher,
      middlewares: [checkCartAddresses],
    })),
    // Whole pieces only (Phase 6 review): Medusa takes 0.01 of a piece and saves it as 0
    ...["/store/carts", "/store/carts/:id/line-items", "/store/carts/:id/line-items/:line_id"].map(
      (matcher) => ({ method: ["POST" as const], matcher, middlewares: [wholePieces] }),
    ),
    {
      method: ["POST"],
      matcher: "/store/shipping-options/:id/calculate",
      middlewares: [knownDelivery],
    },
    // Coupons (Task 5.5, ADR 0022): only our own routes and our own admin page, and nobody can guess codes for long
    ...["/store/carts", "/store/carts/:id"].map((matcher) => ({
      method: ["POST" as const],
      matcher,
      middlewares: [refusePromoCodes],
    })),
    { method: ["POST"], matcher: "/store/carts/:id/pay", middlewares: [limitPerMinute(20)] },
    {
      method: ["POST"],
      matcher: "/store/carts/:id/payment-callback",
      middlewares: [limitPerMinute(30)],
    },
    {
      method: ["POST"],
      matcher: "/store/payment-link",
      middlewares: [
        limitPerMinute(20),
        authenticate("customer", ["bearer"], { allowUnauthenticated: true }),
      ],
    },
    // Orders change only through OrderOpsService, and pieces only through our locks (Task 6.5, ADR 0024, section 5; test N13)
    ...[
      "orders",
      "draft-orders",
      "order-edits",
      "order-changes",
      "payments",
      "payment-collections",
      "returns",
      "claims",
      "exchanges",
      "reservations",
      "fulfillments",
      // "Run a workflow" and "finish its step" can do everything that is closed above, by the name of the workflow
      "workflows-executions",
    ].flatMap((name) =>
      [`/admin/${name}`, `/admin/${name}/{*splat}`].map((matcher) => ({
        matcher,
        middlewares: [readOnlyRoute],
      })),
    ),
    {
      method: ["POST"],
      matcher: "/admin/order-ops/:id/release",
      middlewares: [ownerOnly],
    },
    { method: ["POST"], matcher: "/store/orders/:id/returns", middlewares: [limitPerMinute(20)] },
    {
      method: ["POST"],
      matcher: "/store/orders/:id/return-files",
      middlewares: [limitPerMinute(40)],
    },
    // Every new account is a message to the owner
    {
      method: ["POST"],
      matcher: "/store/orders/:id/money-back",
      middlewares: [limitPerMinute(10)],
    },
    {
      method: ["POST"],
      matcher: "/store/carts/:id/store-credit",
      middlewares: [limitPerMinute(30)],
    },
    { method: ["POST"], matcher: "/store/carts/:id/coupon", middlewares: [limitPerMinute(30)] },
    { method: ["POST"], matcher: "/store/carts/:id/gift-wrap", middlewares: [limitPerMinute(30)] },
    ...["promotions", "campaigns"].flatMap((name) =>
      [`/admin/${name}`, `/admin/${name}/{*splat}`].map((matcher) => ({
        // Without "method" it runs before Medusa's own check of the form
        matcher,
        middlewares: [useCouponsPage],
      })),
    ),
    {
      method: ["POST"],
      matcher: "/store/carts/:id/tax-identity",
      middlewares: [limitPerMinute(20)],
    },
    { matcher: "/admin/payment-events", middlewares: [ownerOnly] },
    { matcher: "/admin/ledger", middlewares: [ownerOnly] },
    { matcher: "/admin/disputes", middlewares: [ownerOnly] },
    // The month's invoices and the files for the accountant. One invoice (`/:id/file`) stays open to the staff: it travels with the parcel
    { matcher: "/admin/tax-documents", middlewares: [ownerOnly] },
    { matcher: "/admin/tax-documents/export", middlewares: [ownerOnly] },
    { matcher: "/admin/order-ops/:id/evidence", middlewares: [ownerOnly] },
    // Bank details of customers, and money that the owner sends by hand (Task 7.3)
    { matcher: "/admin/refund-requests/:id/account", middlewares: [ownerOnly] },
    { matcher: "/admin/refund-requests/:id/account/check", middlewares: [ownerOnly] },
    { matcher: "/admin/refund-requests/:id/paid-out", middlewares: [ownerOnly] },
    { matcher: "/admin/ledger/{*splat}", middlewares: [ownerOnly] },
    { matcher: "/admin/shop-settings", middlewares: [ownerOnly] },
    { matcher: "/admin/shop-settings/{*splat}", middlewares: [ownerOnly] },
    // Privacy (Task 4.5). Many phones in India share one address, so the banner's limit is generous.
    { method: ["POST"], matcher: "/store/consent", middlewares: [limitPerMinute(120)] },
    { method: ["POST"], matcher: "/store/consent/email", middlewares: [limitPerMinute(30)] },
    { method: ["GET"], matcher: "/store/customers/me/export", middlewares: [limitPerMinute(10)] },
    { method: ["GET"], matcher: "/store/pincode/:pin", middlewares: [limitPerMinute(120)] },
    {
      method: ["POST"],
      matcher: "/store/search",
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
    // Medusa's own product routes may also show our details: ?fields=*product_details.* (Task 3.1, ADR 0007)
    // Without "method" it runs before Medusa's own check of `fields`, and also covers /store/products/:id.
    {
      matcher: "/store/products",
      middlewares: [
        allowFields(
          "product_details",
          "product_details.*",
          "*product_details",
          "variants.variant_details",
          "variants.variant_details.*",
          "*variants.variant_details",
        ),
      ],
    },
    // Generous, because many phones in India share one address; a person typing never reaches it (Task 3.6)
    { method: ["GET"], matcher: "/store/search/suggest", middlewares: [limitPerMinute(120)] },
    { method: ["GET"], matcher: "/store/search", middlewares: [limitPerMinute(60)] },
    { method: ["POST"], matcher: "/store/search/clicks", middlewares: [limitPerMinute(60)] },
    { method: ["POST"], matcher: "/admin/catalogue/imports", middlewares: [receiveImportFiles] },
    { method: ["POST"], matcher: "/admin/price-lists", middlewares: [checkPriceListPrices] },
    { method: ["POST"], matcher: "/admin/price-lists/:id", middlewares: [checkReopenedPriceList] },
    {
      method: ["POST"],
      matcher: "/admin/price-lists/:id/prices/batch",
      middlewares: [checkPriceListPrices],
    },
    ...[
      "/admin/products",
      "/admin/products/{*splat}",
      "/admin/product-variants/{*splat}",
      "/admin/price-lists",
      "/admin/price-lists/{*splat}",
    ].map((matcher) => ({
      method: ["POST" as const, "DELETE" as const],
      matcher,
      middlewares: [noteWhoChangedPrices],
    })),
  ],
})
