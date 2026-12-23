import { HttpTypes } from "@medusajs/types"
import AddressFields, { type AddressLike } from "@modules/common/components/address-fields"
import Checkbox from "@modules/common/components/checkbox"
import Input from "@modules/common/components/input"
import { Container } from "@modules/common/components/ui"
import { useState } from "react"
import AddressSelect from "../address-select"

const ShippingAddress = ({
  customer,
  cart,
  checked,
  onChange,
}: {
  customer: HttpTypes.StoreCustomer | null
  cart: HttpTypes.StoreCart | null
  checked: boolean
  onChange: () => void
}) => {
  const saved = customer?.addresses ?? []
  // A new cart has an address with only the country in it
  const [address, setAddress] = useState<AddressLike | null>(() =>
    cart?.shipping_address?.postal_code
      ? cart.shipping_address
      : (saved.find((one) => one.is_default_shipping) ?? null),
  )
  const [picks, setPicks] = useState(0)
  const [email, setEmail] = useState(cart?.email || customer?.email || "")

  return (
    <>
      {customer && saved.length > 0 && (
        <Container className="mb-6 flex flex-col gap-y-4 p-5">
          <p className="text-small-regular">
            {`Hi${customer.first_name ? ` ${customer.first_name}` : ""}, do you want to use one of your saved addresses?`}
          </p>
          <AddressSelect
            addresses={saved}
            addressInput={address as HttpTypes.StoreCartAddress | null}
            onSelect={(picked) => {
              setAddress(picked ?? null)
              setPicks(picks + 1)
            }}
          />
        </Container>
      )}
      {/* The key starts the fields afresh with the picked address */}
      <AddressFields
        key={picks}
        prefix="shipping_address."
        address={address}
        data-testid="shipping-"
      />
      <div className="my-8">
        <Checkbox
          label="Billing address same as shipping address"
          name="same_as_billing"
          checked={checked}
          onChange={onChange}
          data-testid="billing-address-checkbox"
        />
      </div>
      <div className="grid grid-cols-2 gap-4 mb-4">
        <Input
          label="Email"
          name="email"
          type="email"
          title="Enter a valid email address."
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
          data-testid="shipping-email-input"
        />
      </div>
    </>
  )
}

export default ShippingAddress
