"use server"

import { sdk } from "@lib/config"
import { setShippingMethod, updateCart } from "@lib/data/cart"
import { getAuthHeaders, getPayingCart, setPayingCart } from "@lib/data/cookies"
import { listCartShippingMethods } from "@lib/data/fulfillment"
import { addressFromForm } from "@lib/util/address-form"
import { activateCart, createCartWithItems, resolveRegion } from "@lib/util/server-cart"
import { harnessOn } from "../../../../dev-harness"

/** Server actions can be called without opening the page, so each one checks for itself */
function onlyForTests() {
  if (!harnessOn(process.env)) throw new Error("Not found")
}

/** Steps 1 and 2: one new cart with one piece, the test address and the first way of delivery */
export async function newTestCart(
  _state: { error: string | null },
  form: FormData,
): Promise<{ error: string | null }> {
  onlyForTests()
  try {
    const found = await resolveRegion()
    if (!found) return { error: "The shop has no region. Run pnpm db:seed." }
    const cartId = await createCartWithItems(found.region.id, [
      {
        variant_id: String(form.get("variant") ?? ""),
        quantity: Number(form.get("quantity")) || 1,
      },
    ])
    await activateCart(cartId)
    const address = addressFromForm(form)
    await updateCart({
      email: String(form.get("email") ?? ""),
      shipping_address: address,
      billing_address: address,
    })
    const [option] = (await listCartShippingMethods(cartId)) ?? []
    if (!option) return { error: "No delivery to this pincode." }
    const { error } = await setShippingMethod({ cartId, shippingMethodId: option.id })
    if (error) return { error }
    // The records below follow this cart, also after it is bought
    await setPayingCart(cartId)
    return { error: null }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

export type Row = Record<string, unknown>

type Records = { records: Record<string, Row[]>; razorpay_keys: boolean }

/** The shop's records of the cart: GET /store/dev/checkouts/:id, which production doesn't have */
export async function testRecords(): Promise<Records | null> {
  onlyForTests()
  const cartId = await getPayingCart()
  if (!cartId) return null
  return sdk.client
    .fetch<Records>(`/store/dev/checkouts/${encodeURIComponent(cartId)}`, {
      headers: await getAuthHeaders(),
      cache: "no-store",
    })
    .catch(() => null)
}
