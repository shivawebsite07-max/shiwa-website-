import type {
  ItemTaxCalculationLine,
  ItemTaxLineDTO,
  ITaxProvider,
  ShippingTaxCalculationLine,
  ShippingTaxLineDTO,
  TaxCalculationContext,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, ModuleProvider, Modules } from "@medusajs/framework/utils"

import { sqlOn, type Sql } from "../../lib/db"
import { readSetting } from "../../settings"
import { placeOfSupply, productTaxes } from "../../tax/facts"
import { supplyTo, type GstBreakdown } from "../../tax/gst"

type Rate = { rate: number; name: string; code: string }

/** Rates in percent, as Medusa wants them. */
export function ratesFor(basisPoints: number, supply: GstBreakdown["supply"]): Rate[] {
  const full = basisPoints / 100
  if (supply === "intra_state") {
    return [
      { rate: full / 2, name: "CGST", code: "CGST" },
      { rate: full / 2, name: "SGST", code: "SGST" },
    ]
  }
  const name = supply === "inter_state" ? "IGST" : "GST"
  return [{ rate: full, name, code: name }]
}

/**
 * Tells Medusa which GST rates belong to each line (Task 5.2, docs/adr/0019). Medusa only takes rates and doesn't
 * round to whole paise, so the amounts we charge and print come from src/tax/gst.ts.
 *
 * It reads the database itself, because Medusa asks for tax in many places (cart, order changes, returns, product
 * prices) and passes on only the product's id.
 */
class GstProvider implements ITaxProvider {
  static identifier = "gst"
  private readonly sql: Sql

  constructor(container: Record<string, unknown>) {
    this.sql = sqlOn(container[ContainerRegistrationKeys.PG_CONNECTION])
  }

  getIdentifier(): string {
    return GstProvider.identifier
  }

  async getTaxLines(
    items: ItemTaxCalculationLine[],
    shipping: ShippingTaxCalculationLine[],
    { address }: TaxCalculationContext,
  ): Promise<(ItemTaxLineDTO | ShippingTaxLineDTO)[]> {
    // A line that staff typed in by hand has no product
    const productIds = new Set(items.map(({ line_item }) => line_item.product_id).filter(Boolean))
    const [state, taxes, charges] = await Promise.all([
      placeOfSupply(this.sql, { ...address, province: address.province_code }),
      productTaxes(this.sql, [...productIds]),
      readSetting(this.sql, "tax"),
    ])
    const supply = supplyTo(state)
    const provider_id = this.getIdentifier()
    return [
      ...items.flatMap(({ line_item, rates }) => {
        // Something without jewellery details takes the rate of the tax region (3%)
        const basisPoints =
          taxes.get(line_item.product_id)?.gst_rate_bp ?? Math.round((rates[0]?.rate ?? 3) * 100)
        return ratesFor(basisPoints, supply).map((rate) => ({
          ...rate,
          provider_id,
          line_item_id: line_item.id,
        }))
      }),
      ...shipping.flatMap(({ shipping_line }) =>
        ratesFor(charges.shipping_gst_rate_bp, supply).map((rate) => ({
          ...rate,
          provider_id,
          shipping_line_id: shipping_line.id,
        })),
      ),
    ]
  }
}

export default ModuleProvider(Modules.TAX, { services: [GstProvider] })
