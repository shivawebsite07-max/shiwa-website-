import OpenPayLink from "@modules/checkout/components/open-pay-link"
import { Heading } from "@modules/common/components/ui"
import { Metadata } from "next"

export const metadata: Metadata = {
  title: "Complete your order",
  robots: { index: false, follow: false },
}

/** Opened from our reminder about an unpaid order (Task 6.5; CO-10). Final design: Phase 13. */
export default function PayPage() {
  return (
    <div className="content-container py-12">
      <Heading level="h1" className="text-3xl-regular mb-6">
        Complete your order
      </Heading>
      <OpenPayLink />
    </div>
  )
}
