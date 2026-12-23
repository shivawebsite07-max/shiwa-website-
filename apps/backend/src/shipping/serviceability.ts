/**
 * Can a courier bring a parcel to this pincode, and how long does it take? (Task 5.3, docs/adr/0020)
 * TODO(Task 9.1): a provider that asks Shiprocket. Until then our own rules answer.
 */
import type { Setting } from "../settings"
import { coversPincode } from "../settings/pincode-list"

export type Serviceability = {
  deliverable: boolean
  /** Whether the courier takes cash there. Our own COD rules come on top (Task 5.4). */
  codAvailable: boolean
  /** Working days on the road, after the parcel has left the shop */
  etaDays: { min: number; max: number }
  courierHint: string | null
}

export interface ServiceabilityProvider {
  check(pincode: string, weightG: number, cod: boolean): Promise<Serviceability>
}

type Rules = Pick<
  Setting<"shipping">,
  "undeliverable_pincodes" | "transit_days_min" | "transit_days_max"
>

/** Every pincode except the listed ones, and the same number of days everywhere. */
export class StaticProvider implements ServiceabilityProvider {
  constructor(private readonly rules: Rules) {}

  async check(pincode: string): Promise<Serviceability> {
    const deliverable = !coversPincode(this.rules.undeliverable_pincodes, pincode)
    return {
      deliverable,
      codAvailable: deliverable,
      etaDays: { min: this.rules.transit_days_min, max: this.rules.transit_days_max },
      courierHint: null,
    }
  }
}

/** The one place that decides who answers. */
export const serviceabilityFrom = (rules: Rules): ServiceabilityProvider =>
  new StaticProvider(rules)
