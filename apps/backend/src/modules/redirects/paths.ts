import { MedusaError } from "@medusajs/framework/utils"

/**
 * One spelling per address: lower case, one slash at each end, no query or fragment. Only paths of our own shop
 * are accepted, so a redirect can never send a customer to another website.
 */
export function normalisePath(input: string): string {
  const path = input.trim().split(/[?#]/)[0] ?? ""
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.length > 500 ||
    /[\\\s\0]/.test(path)
  ) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The address must be a path on this shop, such as /product/name-sj-ns-0142/",
    )
  }
  const inner = path.toLowerCase().split("/").filter(Boolean)
  if (inner.some((part) => part === "." || part === "..")) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The address must not contain . or ..")
  }
  return inner.length === 0 ? "/" : `/${inner.join("/")}/`
}
