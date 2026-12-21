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

// Task 2A.5: UptimeRobot and Docker watch this address
test("/api/health answers ok and refuses parameters", async ({ request }) => {
  const ok = await request.get("/api/health")
  expect(ok.status()).toBe(200)
  expect(ok.headers()["cache-control"]).toBe("no-store")
  expect(await ok.json()).toMatchObject({ status: "ok", service: "shiva-jewel-storefront" })

  const refused = await request.get("/api/health?debug=1")
  expect(refused.status()).toBe(400)
})
