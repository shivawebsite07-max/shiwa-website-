import { expect, test, type Locator, type Page } from "@playwright/test"

/** The cart with the dummy products of catalogue/sample (audit of Phases 1 to 5, findings 6, 7, 16 and 18). */
async function add(page: Page, handle: string) {
  const answer = await page.goto(`/in/products/${handle}`)
  test.skip(answer?.status() === 404, "The dummy products aren't in this shop")
  await page.getByTestId("add-product-button").click()
  // Whoever leaves the page earlier stops the piece on its way to the cart
  await expect(page.getByTestId("nav-cart-link").first()).toContainText("(1)", { timeout: 30_000 })
  await page.goto("/in/cart")
  await expect(page.getByTestId("product-row")).toBeVisible()
}

/** The test is faster than the page: a choice before the page reacts is lost, so it is made again */
async function choose(row: Locator, quantity: string, seen: () => Promise<void>) {
  await expect(async () => {
    await row.getByTestId("product-select-button").selectOption(quantity)
    await seen()
  }).toPass({ timeout: 40_000 })
}

test("the cart fits the screen, and a refused quantity says why", async ({ page }) => {
  await add(page, "ruby-look-rani-haar-sj-ns-9002") // two pieces in the shop
  const row = page.getByTestId("product-row")
  for (const width of [360, 375, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    const wide = await page.evaluate(() => {
      const table = document.querySelector("table")!.getBoundingClientRect()
      return { page: document.documentElement.scrollWidth, table: Math.floor(table.right) }
    })
    expect(wide.page, `page at ${width}`).toBeLessThanOrEqual(width)
    expect(wide.table, `table at ${width}`).toBeLessThanOrEqual(width)
  }
  const quantity = row.getByTestId("product-select-button")
  const choices = await quantity.locator("option:not([disabled])").allTextContents()
  expect(choices).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"])

  const problem = row.getByTestId("product-error-message")
  await choose(row, "5", () => expect(problem).toBeVisible({ timeout: 6000 }))
  await expect(problem).not.toContainText(/React|digest|production/)
  await page.reload()
  await expect(quantity).toHaveValue("1")
})

test("prices are written as in India", async ({ page }) => {
  await add(page, "kundan-polki-bridal-set-made-to-order-sj-ns-9019") // ₹14,999, as many as wanted
  const row = page.getByTestId("product-row")
  await expect(row).toContainText("₹14,999")
  await choose(row, "7", () => expect(row).toContainText("₹1,04,993", { timeout: 6000 }))
  await expect(row).not.toContainText(".00")
})
