/**
 * POST /store/auth/otp/verify { email | phone, request_id, code, cart_id? }: logs in, and makes the account the first
 * time (AC-01, CO-02). The storefront keeps the token in an HttpOnly cookie.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { accountOf } from "../../../../../auth/account"
import { bringCart } from "../../../../../auth/cart"
import { readReceiver } from "../../../../../auth/receiver"
import { openSession } from "../../../../../auth/session"
import { parse } from "../../../../_lib"
import { acceptCode, codeFields } from "../../_lib"

const bodySchema = z
  .object({
    ...codeFields,
    cart_id: z
      .string()
      .regex(/^cart_\w{1,64}$/)
      .optional(),
  })
  .strict()

export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { request_id, code, cart_id, ...input } = parse(bodySchema, req.body)
  const receiver = readReceiver(input)
  if (!(await acceptCode(req, res, { purpose: "login", receiver }, { request_id, code }))) return
  const account = await accountOf(req.scope, receiver)
  const token = await openSession(req.scope, account)
  const cartId = await bringCart(req.scope, account.customer_id, cart_id ?? null)
  res.status(200).json({ token, is_new: account.is_new, cart_id: cartId })
}
