import { expect, test } from "@playwright/test"

// CO-09. Yes and no through a real link are tested with the backend (privacy.spec.ts).
test("the offers page asks for the link from the email", async ({ page }) => {
  await page.goto("/offers")
  await expect(page.getByTestId("offers-no-link")).toBeVisible()
})

test("a changed link is refused, and stays out of the address the server sees", async ({
  page,
}) => {
  const seen: string[] = []
  page.on("request", (request) => seen.push(request.url()))
  await page.goto(`/offers#${"x".repeat(60)}`)
  await page.getByRole("button", { name: "Yes, send me offers" }).click()
  await expect(page.getByTestId("offers-answer")).toContainText("This link is not complete")
  // Playwright shows the part after # in the page's own address only; no call may carry it as a parameter
  expect(seen.filter((url) => new URL(url).search.includes("xxxxx"))).toEqual([])
})
