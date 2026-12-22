import { HttpTypes } from "@medusajs/types"
import AddressFields from "@modules/common/components/address-fields"

const BillingAddress = ({ cart }: { cart: HttpTypes.StoreCart | null }) => (
  <AddressFields prefix="billing_address." address={cart?.billing_address} data-testid="billing-" />
)

export default BillingAddress
