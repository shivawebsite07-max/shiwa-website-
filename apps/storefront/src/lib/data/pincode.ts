"use server"

import { sdk } from "@lib/config"
import { PINCODE_PATTERN, type PincodeInfo } from "@shiva/shared"
import { getPincode, setPincode } from "./cookies"

/** City and state of a pincode, or a sentence for the customer. Remembers a real one for this visit (PD-09). */
export async function lookUpPincode(
  pincode: string,
): Promise<{ info: PincodeInfo } | { problem: string }> {
  if (!PINCODE_PATTERN.test(pincode)) return { problem: "Please enter a 6-digit pincode." }
  try {
    const { pincode: info } = await sdk.client.fetch<{ pincode: PincodeInfo }>(
      `/store/pincode/${pincode}`,
      { next: { revalidate: 60 } },
    )
    if ((await getPincode()) !== pincode) await setPincode(pincode)
    return { info }
  } catch (error) {
    const { status, message } = error as { status?: number; message: string }
    // Any other trouble is ours; the server checks the pincode again when the address is saved
    return { problem: status === 404 ? message : "" }
  }
}

export async function rememberedPincode(): Promise<string | null> {
  return getPincode()
}
