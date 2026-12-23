"use client"

import { HttpTypes } from "@medusajs/types"
import React from "react"

import { applyCoupon, getOffers, removeCoupon, type CartOffers } from "@lib/data/cart"
import { Input, Label, Text } from "@modules/common/components/ui"
import Trash from "@modules/common/icons/trash"
import ErrorMessage from "../error-message"
import { SubmitButton } from "../submit-button"

type DiscountCodeProps = {
  cart: HttpTypes.StoreCart
}

/** One coupon per order (Task 5.5, CT-03). The server decides; this only shows its answer. Final design: Phase 13. */
const DiscountCode: React.FC<DiscountCodeProps> = ({ cart }) => {
  const [coupon, setCoupon] = React.useState<CartOffers["coupon"]>(null)
  const [error, setError] = React.useState("")

  // A change of the cart can make the coupon fit or not
  React.useEffect(() => {
    let current = true
    void getOffers().then(({ offers }) => {
      if (current && offers) setCoupon(offers.coupon)
    })
    return () => {
      current = false
    }
  }, [cart])

  const run = async (work: ReturnType<typeof applyCoupon>) => {
    const answer = await work
    setError(answer.error)
    if (answer.offers) setCoupon(answer.offers.coupon)
  }

  return (
    <div className="w-full bg-white flex flex-col txt-medium">
      <form
        className="w-full mb-5"
        action={async (form) => {
          const code = String(form.get("code") ?? "").trim()
          if (code) await run(applyCoupon(code))
        }}
      >
        <Label htmlFor="coupon-input" className="my-2 block">
          Coupon code
        </Label>
        <div className="flex w-full gap-x-2">
          <Input
            className="size-full"
            id="coupon-input"
            name="code"
            type="text"
            autoCapitalize="characters"
            autoComplete="off"
            data-testid="discount-input"
          />
          <SubmitButton variant="secondary" data-testid="discount-apply-button">
            Apply
          </SubmitButton>
        </div>
        <ErrorMessage error={error} data-testid="discount-error-message" />
      </form>

      {coupon && (
        <div className="flex items-start justify-between w-full mb-2" data-testid="discount-row">
          <div className="flex flex-col pr-2">
            <Text className="txt-small-plus" data-testid="discount-code">
              {coupon.code} ({coupon.label})
            </Text>
            <Text className="txt-small text-ui-fg-subtle" data-testid="discount-state">
              {coupon.problem ? `Not used: ${coupon.problem.text}` : coupon.title}
            </Text>
          </div>
          <button
            type="button"
            className="flex items-center"
            onClick={() => void run(removeCoupon())}
            data-testid="remove-discount-button"
          >
            <Trash size={14} />
            <span className="sr-only">Remove coupon from order</span>
          </button>
        </div>
      )}
    </div>
  )
}

export default DiscountCode
