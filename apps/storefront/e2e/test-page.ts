import { expect, test, type Page } from "@playwright/test"

/** The test page for payments (docs/adr/0031): the quickest way to an order in a browser */
const PAGE = "/in/dev/checkout-harness"

export async function open(page: Page) {
  const answer = await page.goto(PAGE)
  test.skip(answer?.status() === 404, "DEV_HARNESS isn't true in this shop")
  await expect(page.getByRole("button", { name: "Make a new test cart" })).toBeEnabled()
}
/** A new visitor with one ring in the cart, and an address */
export async function newCart(page: Page) {
  const piece = page.locator("select[name=variant]")
  // A piece whose price allows cash without a check by the owner
  const value = await piece.locator("option", { hasText: "SJ-RG-9020" }).getAttribute("value")
  await piece.selectOption(value)
  await page.getByText("Test address and phone").click()
  await page
    .locator("input[name=phone]")
    .fill(`90000${String(Date.now() % 100_000).padStart(5, "0")}`)
  // Its own buyer each time: one person may only have a few payments open
  await page.locator("input[name=email]").fill(`buyer.${Date.now()}@example.com`)
  await page.getByRole("button", { name: "Make a new test cart" }).click()
  await expect(page.getByTestId("harness-total")).toContainText("to pay ₹")
}
export const log = (page: Page) => page.getByTestId("harness-log")
