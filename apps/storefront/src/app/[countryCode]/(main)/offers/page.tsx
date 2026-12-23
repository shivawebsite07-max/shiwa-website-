import OffersForm from "@modules/offers/components/offers-form"
import { PolicyPage } from "@modules/policies/templates"
import { Metadata } from "next"

export const metadata: Metadata = {
  title: "Offers by email",
  robots: { index: false, follow: false },
}

/** Opened from the link in our email. The link's secret part is after the #, so no server log gets it. */
export default function OffersPage() {
  return (
    <PolicyPage title="Offers by email">
      <OffersForm />
    </PolicyPage>
  )
}
