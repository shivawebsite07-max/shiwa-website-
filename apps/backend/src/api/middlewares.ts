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
import { reportRequestError } from "../lib/sentry"
import {
  checkPriceListPrices,
  checkReopenedPriceList,
  limitPerMinute,
  noteWhoChangedPrices,
  refuseUnprovenContact,
  receiveImportFiles,
} from "./_middlewares"

const medusaErrorHandler = errorHandler()

// Reports server errors (5xx) to Sentry, then answers exactly as Medusa would. When Sentry is off,
// captureException does nothing (Task 2A.5).
const reportingErrorHandler: MedusaErrorHandlerFunction = (error, req, res, next) => {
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
    // Logins (Task 4.2, ADR 0014). The first two run before everything else on these paths.
    { matcher: "/store/{*splat}", middlewares: [guardCustomerSession] },
    { matcher: "/auth/{*splat}", middlewares: [staffLoginOnly] },
    // Against floods only; the real limits on codes are in src/auth/codes.ts
    { method: ["POST"], matcher: "/store/auth/otp/{*splat}", middlewares: [limitPerMinute(60)] },
    {
      method: ["POST"],
      matcher: "/store/auth/logout",
      middlewares: [authenticate("customer", ["bearer"])],
    },
    { method: ["POST"], matcher: "/store/customers/me", middlewares: [refuseUnprovenContact] },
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
