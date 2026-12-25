/**
 * GET /store/settings (Task 5.1; GL-02, CT-06, CO-13, AD-22): what the shop's pages may show. Only for showing:
 * the server checks every rule again. Lists of pincodes, limits against fraud and staff rules stay inside.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { cachedSettings, onlinePaymentPossible } from "../../../settings"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { cod, payment, returns, shipping, storefront, switches } = await cachedSettings(req.scope)
  // A switch must work at once, so no copy may stay in Cloudflare or a browser
  res.setHeader("Cache-Control", "no-store")
  res.json({
    settings: {
      announcement_bar: storefront.announcement_bar || null,
      checkout: {
        paused: switches.checkout_paused,
        message: switches.checkout_paused ? switches.checkout_paused_message : null,
      },
      shipping: {
        free_shipping_threshold_paise: shipping.free_shipping_threshold_paise,
        standard_shipping_fee_paise: shipping.standard_shipping_fee_paise,
        standard_days_min: shipping.dispatch_days_min + shipping.transit_days_min,
        standard_days_max: shipping.dispatch_days_max + shipping.transit_days_max,
        same_day_offered: shipping.same_day_pincodes.length > 0,
        same_day_fee_paise: shipping.same_day_fee_paise,
        same_day_cutoff_ist: shipping.same_day_cutoff_ist,
      },
      online_payment: {
        enabled: onlinePaymentPossible(switches),
        hidden_methods: switches.payment_methods_hidden,
        saving: payment.prepaid_saving,
      },
      cod: {
        enabled: switches.cod_enabled,
        max_order_paise: cod.cod_max_order_paise,
        fee_paise: cod.cod_fee_paise,
      },
      returns: {
        window_days: returns.return_window_days,
        damage_report_hours: returns.damage_report_hours,
        reverse_pickup_fee_paise: returns.reverse_pickup_fee_paise,
      },
    },
  })
}
