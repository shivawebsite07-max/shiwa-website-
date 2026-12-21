import { expect, test } from "@playwright/test"

// The shop serves the India pages (default region "in") at "/" without changing the address.
for (const path of ["/", "/in"]) {
  test(`home page ${path} loads with the shop's name`, async ({ page }) => {
    const response = await page.goto(path)
    expect(response?.ok()).toBe(true)
    await expect(page).toHaveTitle(/Shiva Jewel/)
    await expect(page.getByRole("link", { name: /shiva jewel/i }).first()).toBeVisible()
  })
}
