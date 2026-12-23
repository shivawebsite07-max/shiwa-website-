/**
 * Customer sessions (Task 4.2, ADR 0014). The token is Medusa's own kind, so its routes accept it, plus the id of
 * our session row. Medusa itself never asks whether a token was logged out; guardCustomerSession does.
 */
import type {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { getAuthContextFromJwtToken } from "@medusajs/framework/http"
import type { ConfigModule, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, generateJwtToken } from "@medusajs/framework/utils"

import { getSetting } from "../settings"
import type { Account } from "./account"
import { loginsOf } from "./codes"

const httpOf = (container: MedusaContainer) =>
  container.resolve<ConfigModule>(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig.http

export async function openSession(container: MedusaContainer, account: Account): Promise<string> {
  const { jwtSecret, jwtOptions } = httpOf(container)
  const { stay_logged_in_days: days } = await getSetting(container, "login_codes")
  const session_id = await loginsOf(container).openSession(account.customer_id, days)
  if (!session_id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This account has just been deleted. Ask for a new code to start again.",
    )
  }
  return generateJwtToken(
    {
      actor_id: account.customer_id,
      actor_type: "customer",
      auth_identity_id: account.auth_identity_id,
      app_metadata: { customer_id: account.customer_id },
      user_metadata: {},
      session_id,
    },
    { secret: jwtSecret, expiresIn: `${days}d`, jwtOptions },
  )
}

type AuthContext = { actor_id?: string; actor_type?: string; session_id?: string }
type MaybeLoggedIn = MedusaRequest & {
  auth_context?: AuthContext
  session?: { auth_context?: AuthContext }
}

/** Session id of the customer who sent this request. Only behind guardCustomerSession. */
export const sessionOf = (req: AuthenticatedMedusaRequest): string =>
  (req.auth_context as AuthContext).session_id as string

function forgetLogin(req: MaybeLoggedIn): void {
  delete req.auth_context
  delete req.headers.authorization
  if (req.session) delete req.session.auth_context
}

/** On every /store route: a customer token without an open session counts as not logged in. */
export async function guardCustomerSession(
  request: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
): Promise<void> {
  const req = request as MaybeLoggedIn
  const { actor_id, session_id } = req.auth_context ?? {}
  if (req.auth_context) {
    const open =
      typeof actor_id === "string" &&
      typeof session_id === "string" &&
      (await loginsOf(req.scope).isSessionOpen(session_id, actor_id))
    if (!open) forgetLogin(req)
  }
  next()
}

/** Medusa's /auth routes serve staff only; customers log in through /store/auth. */
export function staffLoginOnly(
  request: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
): void {
  const req = request as MaybeLoggedIn
  // The whole address: Express cuts the matched part off req.path
  const [, , first = ""] = (req.originalUrl.split("?")[0] ?? "").split("/")
  if (!["user", "session", "token", "mfa", "verification"].includes(first.toLowerCase())) {
    res.status(404).json({ type: "not_found", message: "Not found" })
    return
  }
  const customer = getAuthContextFromJwtToken(
    req.headers.authorization,
    httpOf(req.scope).jwtSecret as string,
    ["bearer"],
    ["customer"],
  )
  if (customer || req.session?.auth_context?.actor_type === "customer") forgetLogin(req)
  next()
}
