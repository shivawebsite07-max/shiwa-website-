import { sdk } from "@lib/config"
import { getTotals, retrieveCart } from "@lib/data/cart"
import { resolveRegion } from "@lib/util/server-cart"
import { HttpTypes } from "@medusajs/types"
import CheckoutHarness, { type TestCart } from "@modules/dev/checkout-harness"
import { Metadata } from "next"
import { notFound } from "next/navigation"

import { harnessOn } from "../../../../../dev-harness"

export const metadata: Metadata = {
  title: "Test page for payments",
  robots: { index: false, follow: false },
}
// Whether the page is there is decided at each visit, never while building
export const dynamic = "force-dynamic"

async function listVariants() {
  const region = await resolveRegion()
  const { products } = await sdk.client.fetch<{ products: HttpTypes.StoreProduct[] }>(
    "/store/products",
    {
      query: {
        limit: 100,
        region_id: region?.region.id,
        fields: "id,title,variants.id,variants.sku,variants.title",
      },
      cache: "no-store",
    },
  )
  return products.flatMap(({ title, variants }) =>
    (variants ?? []).map(({ id, sku, title: size }) => ({
      id,
      label: `${sku ?? "no code"} · ${title}${(variants ?? []).length > 1 ? ` · ${size}` : ""}`,
    })),
  )
}

export default async function CheckoutHarnessPage() {
  if (!harnessOn(process.env)) notFound()
  const [variants, online, cod] = await Promise.all([
    listVariants(),
    getTotals("online"),
    getTotals("cod"),
  ])
  const saved = online ? await retrieveCart() : null
  const address = saved?.shipping_address
  const cart: TestCart | null =
    saved && address && saved.items?.length
      ? {
          lines: saved.items.map(({ product_title, quantity }) => `${quantity} × ${product_title}`),
          delivery: saved.shipping_methods?.[0]?.name ?? "no delivery chosen",
          buyer: {
            name: [address.first_name, address.last_name].filter(Boolean).join(" "),
            email: saved.email ?? "",
            phone: address.phone ?? "",
          },
        }
      : null
  return <CheckoutHarness variants={variants} cart={cart} totals={{ online, cod }} />
}
