import {
  configureStoreSearch,
  defineMiddlewares,
  errorHandler,
  getHttpResponseFromError,
  type MedusaErrorHandlerFunction,
} from "@medusajs/framework/http"
import * as Sentry from "@sentry/node"
import { reportRequestError } from "../lib/sentry"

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
  ],
})
