"use server"

import { sdk } from "@lib/config"
import { messageOf } from "@lib/util/backend-call"
import medusaError from "@lib/util/medusa-error"
import type { OrderStatus } from "@lib/util/order-status"
import type { PriceParts } from "@modules/common/components/price-rows"
import { revalidatePath } from "next/cache"
import { getAuthHeaders, getOrderPass } from "./cookies"
import { HttpTypes } from "@medusajs/types"

type OrderHead = {
  order_id: string
  /** "SJ10482" */
  number: string
  status: OrderStatus
  payment_method: "online" | "cod"
  placed_at: string
  grand_total_paise: number
}
/** Status and amounts from our own records. Medusa's totals are never shown (docs/adr/0019 and 0028). */
export type OrderSummary = OrderHead &
  PriceParts & { can_cancel: boolean; delivery: { label: string; by: string } | null }
/** An invoice or credit note. `ready`: its PDF can be opened */
export type TaxDocument = {
  id: string
  kind: "invoice" | "credit_note"
  number: string
  issued_at: string
  total_paise: number
  ready: boolean
}
export type OrderPage = Order<OrderSummary> & { documents: TaxDocument[] }
export type Order<Summary = OrderHead> = { order: HttpTypes.StoreOrder; summary: Summary }

/** Orders are never cached: they open only for their customer, or for a short while with a guest's pass. */
export const retrieveOrder = async (id: string): Promise<OrderPage> => {
  const headers = {
    ...(await getAuthHeaders()),
    ...(await getOrderPass()),
  }
  const path = `/store/orders/${encodeURIComponent(id)}`
  return Promise.all([
    sdk.client.fetch<HttpTypes.StoreOrderResponse>(path, {
      method: "GET",
      query: { fields: "*items,*items.metadata,*items.variant,*items.product" },
      headers,
      cache: "no-store",
    }),
    sdk.client.fetch<{ summary: OrderSummary }>(`${path}/summary`, { headers, cache: "no-store" }),
    // Without them the rest of the page is still worth showing
    sdk.client
      .fetch<{ documents: TaxDocument[] }>(`${path}/tax-documents`, { headers, cache: "no-store" })
      .catch(() => ({ documents: [] })),
  ])
    .then(([{ order }, { summary }, { documents }]) => ({ order, summary, documents }))
    .catch((err) => medusaError(err))
}

export const listOrders = async (
  limit: number = 10,
  offset: number = 0,
  filters?: Record<string, unknown>,
): Promise<Order[]> => {
  const headers = {
    ...(await getAuthHeaders()),
  }

  return Promise.all([
    sdk.client.fetch<HttpTypes.StoreOrderListResponse>(`/store/orders`, {
      method: "GET",
      query: {
        limit,
        offset,
        order: "-created_at",
        fields: "*items,+items.metadata,*items.variant,*items.product",
        ...filters,
      },
      headers,
      cache: "no-store",
    }),
    sdk.client.fetch<{ summaries: OrderHead[] }>("/store/orders/summaries", {
      headers,
      cache: "no-store",
    }),
  ])
    .then(([{ orders }, { summaries }]) =>
      orders.flatMap((order) => {
        const summary = summaries.find(({ order_id }) => order_id === order.id)
        return summary ? [{ order, summary }] : []
      }),
    )
    .catch((err) => medusaError(err))
}

/** The address of an invoice's PDF, for a few minutes. Null: it isn't theirs, or it is still being made */
export async function documentAddress(orderId: string, documentId: string): Promise<string | null> {
  const [order, document] = [orderId, documentId].map(encodeURIComponent)
  return sdk.client
    .fetch<{ url: string | null }>(`/store/orders/${order}/tax-documents/${document}`, {
      headers: { ...(await getAuthHeaders()), ...(await getOrderPass()) },
      cache: "no-store",
    })
    .then(({ url }) => url)
    .catch(() => null)
}

/** The customer cancels before the order is packed (OP-04). The shop decides whether it is still possible. */
export async function cancelOrder(
  _state: { error: string | null },
  form: FormData,
): Promise<{ error: string | null }> {
  const reason = String(form.get("reason") ?? "")
  try {
    await sdk.client.fetch(
      `/store/orders/${encodeURIComponent(String(form.get("order_id") ?? ""))}/cancel`,
      {
        method: "POST",
        headers: { ...(await getAuthHeaders()), ...(await getOrderPass()) },
        body: { reason: reason || null },
      },
    )
  } catch (error) {
    // The backend's sentence, for example that it is packed already
    return { error: messageOf(error) }
  }
  revalidatePath("/[countryCode]/account", "layout")
  return { error: null }
}
