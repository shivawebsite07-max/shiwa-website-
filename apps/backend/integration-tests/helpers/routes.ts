import path from "node:path"

type Route = { matcher: string | RegExp; method: string }
type Loader = { prototype: { getRoutes(this: unknown): Route[] } }

/**
 * The routes that Medusa's router really gets: its own, those of plugins and ours. Load this file before the app
 * starts. Medusa doesn't export the class, so it is taken from the file next to the public one.
 */
const { RoutesLoader } = require(
  path.join(path.dirname(require.resolve("@medusajs/framework/http")), "routes-loader.js"),
) as { RoutesLoader: Loader }

let routes: Route[] = []
const original = RoutesLoader.prototype.getRoutes
RoutesLoader.prototype.getRoutes = function (this: unknown) {
  const found = original.call(this)
  if (found.length) routes = found
  return found
}

/** For example "GET /store/orders/:id" */
export const storeRoutes = (): string[] =>
  [...new Set(routes.map(({ method, matcher }) => `${method} ${String(matcher)}`))]
    .filter((route) => route.includes(" /store/"))
    .sort()
