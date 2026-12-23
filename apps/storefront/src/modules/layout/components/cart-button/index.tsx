import { getTotals, retrieveCart } from "@lib/data/cart"
import CartDropdown from "../cart-dropdown"

export default async function CartButton() {
  const totals = await getTotals()
  const cart = await retrieveCart().catch(() => null)

  return <CartDropdown cart={cart} totals={totals} />
}
