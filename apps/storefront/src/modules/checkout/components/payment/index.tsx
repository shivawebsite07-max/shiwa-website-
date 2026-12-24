import { Heading, Text } from "@modules/common/components/ui"

/** Nobody can pay yet. TODO(Task 13.3): the ways to pay, Razorpay's window and the review of the order. */
const Payment = () => (
  <div className="bg-white">
    <Heading level="h2" className="text-3xl-regular mb-6">
      Payment
    </Heading>
    <Text data-testid="payment-not-open">
      Online payment isn&apos;t open yet, so you can&apos;t place an order right now. Your cart
      stays saved.
    </Text>
  </div>
)

export default Payment
