import { expect, test } from "@playwright/test"

import { log, newCart, open } from "./test-page"

/** The way of an invoice to the customer (Task 8.2; OP-03; docs/adr/0041), from the packing table to the PDF in a real browser */
const BACKEND = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ?? "http://localhost:9000"
/** The fake login that `pnpm dev:up` makes */
const STAFF = {
  email: process.env.DEV_ADMIN_EMAIL ?? "admin@example.com",
  password: process.env.DEV_ADMIN_PASSWORD ?? "devpassword123",
}
const segment = (marker: number, length: number) =>
  Buffer.concat([Buffer.from([0xff, marker, 0, length + 2]), Buffer.alloc(length)])
/** The smallest thing that the shop takes for a photo */
const PHOTO = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  segment(0xdb, 65),
  segment(0xda, 8),
  Buffer.from("picture"),
  Buffer.from([0xff, 0xd9]),
])

test("OP-03: once a cash order is packed, the customer opens its GST invoice, and nobody else can", async ({
  page,
  request,
}) => {
  // The PDF is made by a job that runs every minute
  test.setTimeout(180_000)
  await open(page)
  await newCart(page)
  await page.getByLabel("Cash on delivery").check()
  await page.getByRole("button", { name: "Pay" }).click()
  await expect(log(page)).toContainText(/Order SJ\d+/)
  const orderLink = page.getByRole("link", { name: "Open the customer's order page" })
  const orderPage = await page.context().newPage()
  await orderPage.goto((await orderLink.getAttribute("href"))!)
  await expect(orderPage.getByTestId("order-id")).toBeVisible()
  // Cash: no invoice before the parcel is packed
  await expect(orderPage.getByTestId("tax-documents")).toHaveCount(0)
  const orderId = /order_[0-9A-Z]{26}/.exec(orderPage.url())?.[0] ?? ""
  expect(orderId).not.toBe("")

  const login = await request.post(`${BACKEND}/auth/user/emailpass`, { data: STAFF })
  expect(login.status()).toBe(200)
  const headers = { authorization: `Bearer ${(await login.json()).token}` }
  const order = `${BACKEND}/admin/order-ops/${orderId}`
  const asStaff = async (path: string, data: object) => {
    const answer = await request.post(`${order}${path}`, { headers, data })
    expect(answer.ok(), await answer.text()).toBe(true)
    return answer.json()
  }
  await asStaff("/confirm", { reason: "Test: confirmed on the phone" })
  // All tests send to one address. From the third order in a day on the shop holds it, until somebody of the staff has looked
  const seen = await (await request.get(order, { headers })).json()
  if (seen.order.status === "on_hold") {
    await asStaff("/release", { reason: "Test: looked at the order" })
  }
  const files: string[] = []
  for (let count = 0; count < 2; count += 1) {
    const file = { purpose: "packing", type: "image/jpeg", size: PHOTO.length }
    const { id, upload } = await asStaff("/files", file)
    const type = { "content-type": "image/jpeg" }
    expect((await request.put(upload.url, { headers: type, data: PHOTO })).ok()).toBe(true)
    files.push(id)
  }
  const { packing } = await (await request.get(`${order}/packing`, { headers })).json()
  const [line] = packing.lines
  const tag_number = `SJ ${String(Date.now()).slice(-6)}`
  const pieces = [{ order_line_id: line.order_line_id, tag_number, weight_dg: 50 }]
  await asStaff("/packing", { pieces, files })

  const pdf = orderPage.getByRole("link", { name: /Open PDF/ })
  await expect(async () => {
    await orderPage.reload()
    await expect(orderPage.getByTestId("tax-documents")).toContainText(
      /GST invoice SJ\/\d\d-\d\d\/\d{6}/,
    )
    await expect(pdf).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 100_000, intervals: [5_000] })
  const address = (await pdf.getAttribute("href"))!
  const answer = await page.context().request.get(address)
  expect(answer.headers()["content-type"]).toBe("application/pdf")
  expect((await answer.body()).subarray(0, 5).toString()).toBe("%PDF-")
  // Without the guest's pass
  const stranger = await request.get(address)
  expect(stranger.status()).toBe(404)
  expect(await stranger.text()).toContain("This invoice isn't here")
})
