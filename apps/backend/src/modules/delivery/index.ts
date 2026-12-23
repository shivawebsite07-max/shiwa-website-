import {
  AbstractFulfillmentProviderService,
  ContainerRegistrationKeys,
  MedusaError,
  ModuleProvider,
  Modules,
} from "@medusajs/framework/utils"
import type {
  CalculatedShippingOptionPrice,
  CalculateShippingOptionPriceDTO,
  CreateFulfillmentResult,
  FulfillmentOption,
} from "@medusajs/framework/types"

import { sqlOn, type Sql } from "../../lib/db"
import { toMedusaAmount } from "../../lib/money"
import { readSetting } from "../../settings"
import { DELIVERY_CODES, deliveryFee, type DeliveryCode } from "../../shipping/options"
import { cartParcel } from "../../shipping/parcel"

const isCode = (id: unknown): id is DeliveryCode => DELIVERY_CODES.includes(id as DeliveryCode)

/**
 * Tells Medusa what delivery costs, from the shop's settings (Task 5.3, docs/adr/0020). Sending parcels works as with
 * Medusa's manual provider: nothing is booked by itself. TODO(Task 9.2): Shiprocket.
 */
class DeliveryProvider extends AbstractFulfillmentProviderService {
  static override identifier = "shop"
  private readonly sql: Sql

  constructor(container: Record<string, unknown>) {
    super()
    this.sql = sqlOn(container[ContainerRegistrationKeys.PG_CONNECTION])
  }

  override async getFulfillmentOptions(): Promise<FulfillmentOption[]> {
    return DELIVERY_CODES.map((id) => ({ id }))
  }

  override async validateOption(data: Record<string, unknown>): Promise<boolean> {
    return isCode(data.id)
  }

  override async canCalculate(): Promise<boolean> {
    return true
  }

  /** Nothing a visitor sends along is kept. */
  override async validateFulfillmentData(): Promise<Record<string, unknown>> {
    return {}
  }

  override async calculatePrice(
    option: CalculateShippingOptionPriceDTO["optionData"],
    _data: CalculateShippingOptionPriceDTO["data"],
    context: CalculateShippingOptionPriceDTO["context"],
  ): Promise<CalculatedShippingOptionPrice> {
    const cartId = String((context as { id?: unknown }).id ?? "")
    const parcel = cartId.startsWith("cart_") ? await cartParcel(this.sql, cartId) : null
    if (!parcel || !isCode(option.id)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "The delivery fee is only worked out for carts. Please type the amount for this order.",
      )
    }
    const fee = deliveryFee(
      option.id,
      parcel.subtotal_paise,
      await readSetting(this.sql, "shipping"),
      parcel.free_by_coupon,
    )
    return {
      calculated_amount: Number(toMedusaAmount(fee)),
      is_calculated_price_tax_inclusive: true,
    }
  }

  override async createFulfillment(): Promise<CreateFulfillmentResult> {
    return { data: {}, labels: [] }
  }

  override async cancelFulfillment(): Promise<Record<string, unknown>> {
    return {}
  }
}

export default ModuleProvider(Modules.FULFILLMENT, { services: [DeliveryProvider] })
