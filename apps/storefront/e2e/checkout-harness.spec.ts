import { expect, test } from "@playwright/test"

import { log, newCart, open } from "./test-page"

/**
 * The test page for payments (Task 6.9; docs/adr/0031), in a real browser: from an empty cart to the customer's order page. Razorpay's window
 * is a stand-in here, because it can't be used by a machine; docs/payment-test-script.md is for the real one.
 */

test("OP-04, OP-05, CO-07: a cash order, from the test cart to the customer's page and back", async ({
  page,
}) => {
  await open(page)
  await newCart(page)
  await page.getByLabel("Cash on delivery").check()
  await page.getByRole("button", { name: "Pay" }).click()
  await expect(log(page)).toContainText(/Order SJ\d+/)
  await expect(page.getByTestId("records-order")).toContainText("cod")
  await expect(page.getByTestId("records-holds")).toContainText("converted")
  const link = page.getByRole("link", { name: "Open the customer's order page" })
  // The cart is forgotten, and the guest's pass opens the order
  const cookies = await page.context().cookies()
  expect(cookies.find(({ name }) => name === "_medusa_cart_id")?.value ?? "").toBe("")
  const orderPage = await page.context().newPage()
  await orderPage.goto((await link.getAttribute("href"))!)
  await expect(orderPage.getByTestId("order-id")).toBeVisible()

  // OP-04: the customer changes their mind
  const cancel = page.getByRole("button", { name: "Cancel order" })
  await cancel.click()
  await expect(page.getByTestId("cancel-order")).toContainText("Nothing was paid")
  await cancel.click()
  await expect(page.getByTestId("records-order")).toContainText("cancelled")
})

test("CO-06: Pay hands Razorpay's window our amount and our time, and a closed window keeps the pieces", async ({
  page,
}) => {
  await page.route("https://checkout.razorpay.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.Razorpay = function (options) {
        this.on = () => {}
        this.open = () => { window.opened = options; setTimeout(options.modal.ondismiss, 100) }
      }`,
    }),
  )
  await open(page)
  await newCart(page)
  await expect(page.getByTestId("records-holds")).toBeVisible()
  // The keys are secret, so GitHub hasn't got any. With keys, a refusal is a fault and never skipped.
  test.skip(
    await page.getByTestId("no-razorpay-keys").isVisible(),
    "This shop has no Razorpay test keys (RAZORPAY_KEY_ID)",
  )
  await page.getByRole("button", { name: "Pay" }).click()
  await expect(log(page)).toContainText("window was closed")
  const options = await page.evaluate(
    () =>
      JSON.parse(JSON.stringify((window as unknown as { opened: object }).opened)) as Record<
        string,
        unknown
      >,
  )
  expect(options).toMatchObject({ currency: "INR", order_id: expect.stringMatching(/^order_/) })
  expect(String(options.key)).toMatch(/^rzp_test_/)
  expect(Number(options.timeout)).toBeGreaterThan(60)
  await expect(page.getByTestId("harness-total")).toContainText(
    (Number(options.amount) / 100).toLocaleString("en-IN"),
  )
  await expect(page.getByTestId("records-holds")).toContainText("active")
  await expect(page.getByTestId("records-attempts")).toContainText(String(options.order_id))
})
