"use server"

import { sdk } from "@lib/config"
import { visitorHeaders } from "@lib/util/backend-call"
import { addressFromForm } from "@lib/util/address-form"
import medusaError from "@lib/util/medusa-error"
import { HttpTypes } from "@medusajs/types"
import { STORE_COUNTRY } from "@shiva/shared"
import { revalidateTag } from "next/cache"
import { redirect } from "next/navigation"
import {
  getAuthHeaders,
  getCacheOptions,
  getCacheTag,
  getCartId,
  removeCartId,
  setOrderPass,
  setCartId,
} from "./cookies"
import { getRegion } from "./regions"
import { getLocale } from "./locale-actions"

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/**
 * Retrieves a cart by its ID. If no ID is provided, it will use the cart ID from the cookies.
 * @param cartId - optional - The ID of the cart to retrieve.
 * @returns The cart object if found, or null if not found.
 */
export async function retrieveCart(cartId?: string, fields?: string) {
  const id = cartId || (await getCartId())
  fields ??=
    "*items, *region, *items.product, *items.variant, *items.thumbnail, *items.metadata, +items.total, *promotions, +shipping_methods.name, *shipping_address, *billing_address"

  if (!id) {
    return null
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  const next = {
    ...(await getCacheOptions("carts")),
  }

  return await sdk.client
    .fetch<HttpTypes.StoreCartResponse>(`/store/carts/${id}`, {
      method: "GET",
      query: {
        fields,
      },
      headers,
      next,
      cache: "no-store",
    })
    .then(({ cart }: { cart: HttpTypes.StoreCart }) => cart)
    .catch(() => null)
}

export async function getOrSetCart(countryCode: string) {
  const region = await getRegion(countryCode)

  if (!region) {
    throw new Error(`Region not found for country code: ${countryCode}`)
  }

  let cart = await retrieveCart(undefined, "id,region_id")

  const headers = {
    ...(await getAuthHeaders()),
  }

  if (!cart) {
    const locale = await getLocale()
    const cartResp = await sdk.store.cart.create(
      { region_id: region.id, locale: locale || undefined },
      {},
      headers,
    )
    cart = cartResp.cart

    await setCartId(cart.id)

    const cartCacheTag = await getCacheTag("carts")
    revalidateTag(cartCacheTag, { expire: 0 })
  }

  if (cart && cart?.region_id !== region.id) {
    await sdk.store.cart.update(cart.id, { region_id: region.id }, {}, headers)
    const cartCacheTag = await getCacheTag("carts")
    revalidateTag(cartCacheTag, { expire: 0 })
  }

  return cart
}

export async function updateCart(data: HttpTypes.StoreUpdateCart) {
  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("No existing cart found, please create one before updating")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  return sdk.store.cart
    .update(cartId, data, {}, headers)
    .then(async ({ cart }: { cart: HttpTypes.StoreCart }) => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })

      return cart
    })
    .catch(medusaError)
}

export async function addToCart({
  variantId,
  quantity,
  countryCode,
}: {
  variantId: string
  quantity: number
  countryCode: string
}) {
  if (!variantId) {
    throw new Error("Missing variant ID when adding to cart")
  }

  const cart = await getOrSetCart(countryCode)

  if (!cart) {
    throw new Error("Error retrieving or creating cart")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  await sdk.store.cart
    .createLineItem(
      cart.id,
      {
        variant_id: variantId,
        quantity,
      },
      {},
      headers,
    )
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })
    })
    .catch(medusaError)
}

export async function updateLineItem({ lineId, quantity }: { lineId: string; quantity: number }) {
  if (!lineId) {
    throw new Error("Missing lineItem ID when updating line item")
  }

  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("Missing cart ID when updating line item")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  await sdk.store.cart
    .updateLineItem(cartId, lineId, { quantity }, {}, headers)
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })
    })
    .catch(medusaError)
}

export async function deleteLineItem(lineId: string) {
  if (!lineId) {
    throw new Error("Missing lineItem ID when deleting line item")
  }

  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("Missing cart ID when deleting line item")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  await sdk.store.cart
    .deleteLineItem(cartId, lineId, {}, headers)
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })
    })
    .catch(medusaError)
}

export async function setShippingMethod({
  cartId,
  shippingMethodId,
}: {
  cartId: string
  shippingMethodId: string
}) {
  const headers = {
    ...(await getAuthHeaders()),
  }

  return sdk.store.cart
    .addShippingMethod(cartId, { option_id: shippingMethodId }, {}, headers)
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })
    })
    .catch(medusaError)
}

/** The login, and the visitor's address: for the backend's limits and the checks of an order (AD-17) */
const callerHeaders = async () => ({ ...(await getAuthHeaders()), ...(await visitorHeaders()) })

/** Everything a cart costs, worked out by the server in whole paise (docs/pricing.md in the project's root). */
export type CheckoutTotals = {
  version: string
  subtotal_paise: number
  discount_total_paise: number
  prepaid_saving_paise: number
  shipping_paise: number
  shipping_is_estimate: boolean
  gift_wrap_paise: number
  cod_fee_paise: number
  grand_total_paise: number
  coupon: { code: string; label: string; free_delivery: boolean } | null
  online_saving_text: string | null
  warnings: { code: string; text: string; blocking: boolean; line_id?: string }[]
  can_pay: boolean
}

/** Ask for this before `retrieveCart`: it also brings the prices of the cart up to date. */
export async function getTotals(payment?: "online" | "cod"): Promise<CheckoutTotals | null> {
  const cartId = await getCartId()
  if (!cartId) return null
  return sdk.client
    .fetch<{ totals: CheckoutTotals }>(`/store/carts/${cartId}/totals`, {
      query: payment ? { payment } : {},
      headers: await callerHeaders(),
      cache: "no-store",
    })
    .then(({ totals }) => totals)
    .catch(() => null)
}

/**
 * `totalVersion` says which total the customer has in front of them. If another one is right by now, the server refuses
 * and the page shows the new one. The error comes back as a value: Next.js hides the text of thrown ones.
 */
export async function initiatePaymentSession(
  cart: HttpTypes.StoreCart,
  data: HttpTypes.StoreInitializePaymentSession,
  totalVersion: string,
): Promise<{ error: string | null }> {
  const headers = { ...(await callerHeaders()), "x-total-version": totalVersion }
  let error: string | null = null
  try {
    await sdk.store.payment.initiatePaymentSession(cart, data, {}, headers)
  } catch (problem) {
    error = errorMessage(problem)
  }
  revalidateTag(await getCacheTag("carts"), { expire: 0 })
  return { error }
}

/** What the shop answers about the coupon of a cart (docs/adr/0022). Phase 13.3 also shows the list and the saving. */
export type CartOffers = {
  coupon: {
    code: string
    title: string
    label: string
    applied: boolean
    problem: { code: string; text: string } | null
  } | null
}

/** Errors come back as a value: Next.js hides the text of thrown ones from the browser. */
async function askOffers(
  path: string,
  method: "GET" | "POST" | "DELETE",
  body?: { code: string },
): Promise<{ offers: CartOffers | null; error: string }> {
  const cartId = await getCartId()
  if (!cartId) return { offers: null, error: "" }
  try {
    const { offers } = await sdk.client.fetch<{ offers: CartOffers }>(
      `/store/carts/${cartId}/${path}`,
      {
        method,
        ...(body ? { body } : {}),
        headers: await callerHeaders(),
        cache: "no-store",
      },
    )
    if (method !== "GET") {
      for (const name of ["carts", "fulfillment"]) {
        revalidateTag(await getCacheTag(name), { expire: 0 })
      }
    }
    return { offers, error: "" }
  } catch (error) {
    return { offers: null, error: errorMessage(error) }
  }
}

export async function getOffers() {
  return askOffers("offers", "GET")
}
export async function applyCoupon(code: string) {
  return askOffers("coupon", "POST", { code })
}
export async function removeCoupon() {
  return askOffers("coupon", "DELETE")
}

// TODO: Pass a POJO instead of a form entity here
export async function setAddresses(currentState: unknown, formData: FormData) {
  try {
    if (!formData) {
      throw new Error("No form data found when setting addresses")
    }
    const cartId = getCartId()
    if (!cartId) {
      throw new Error("No existing cart found when setting addresses")
    }

    const shippingAddress = addressFromForm(formData, "shipping_address.")
    const sameAsBilling = formData.get("same_as_billing") === "on"
    const data: HttpTypes.StoreUpdateCart = {
      shipping_address: shippingAddress,
      billing_address: sameAsBilling
        ? shippingAddress
        : addressFromForm(formData, "billing_address."),
      email: String(formData.get("email") ?? ""),
    }
    await updateCart(data)
  } catch (e: unknown) {
    return errorMessage(e)
  }

  redirect(`/${STORE_COUNTRY}/checkout?step=delivery`)
}

/**
 * Places an order for a cart. If no cart ID is provided, it will use the cart ID from the cookies.
 * @param cartId - optional - The ID of the cart to place an order for.
 * @returns The cart object if the order was successful, or null if not.
 */
export async function placeOrder(cartId?: string) {
  const id = cartId || (await getCartId())

  if (!id) {
    throw new Error("No existing cart found when placing an order")
  }

  const headers = {
    ...(await callerHeaders()),
  }

  const cartRes = await sdk.store.cart
    .complete(id, {}, headers)
    .then(async (cartRes) => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })
      return cartRes
    })
    .catch(medusaError)

  if (cartRes?.type === "order") {
    const countryCode = cartRes.order.shipping_address?.country_code?.toLowerCase()

    // The account page shows the customer together with their orders
    revalidateTag(await getCacheTag("customers"), { expire: 0 })

    // A guest has no login, so the thank-you page needs a pass for this one order
    if (!("authorization" in headers)) {
      await sdk.client
        .fetch<{ token: string }>(`/store/carts/${id}/order-access`, { method: "POST", body: {} })
        .then(({ token }) => setOrderPass(token))
        .catch(() => null)
    }

    await removeCartId()
    redirect(`/${countryCode}/order/${cartRes?.order.id}/confirmed`)
  }

  return cartRes.cart
}

/**
 * Updates the countrycode param and revalidates the regions cache
 * @param regionId
 * @param countryCode
 */
export async function updateRegion(countryCode: string, currentPath: string) {
  const cartId = await getCartId()
  const region = await getRegion(countryCode)

  if (!region) {
    throw new Error(`Region not found for country code: ${countryCode}`)
  }

  if (cartId) {
    await updateCart({ region_id: region.id })
    const cartCacheTag = await getCacheTag("carts")
    revalidateTag(cartCacheTag, { expire: 0 })
  }

  const regionCacheTag = await getCacheTag("regions")
  revalidateTag(regionCacheTag, { expire: 0 })

  const productsCacheTag = await getCacheTag("products")
  revalidateTag(productsCacheTag, { expire: 0 })

  redirect(`/${countryCode}${currentPath}`)
}

export async function listCartOptions() {
  const cartId = await getCartId()
  const headers = {
    ...(await getAuthHeaders()),
  }
  const next = {
    ...(await getCacheOptions("shippingOptions")),
  }

  return await sdk.client.fetch<{
    shipping_options: HttpTypes.StoreCartShippingOption[]
  }>("/store/shipping-options", {
    query: { cart_id: cartId },
    next,
    headers,
    cache: "no-store",
  })
}
