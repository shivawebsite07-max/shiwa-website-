import { expect, test, type APIRequestContext } from "@playwright/test"

const BACKEND = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ?? "http://localhost:9000"
const MAILPIT = process.env.MAILPIT_API_URL ?? "http://localhost:8025/api/v1"
const KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? ""

/** Logs in as a customer does, with Cloudflare's test key and the code from the test inbox. */
async function logIn(request: APIRequestContext) {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  const headers = { "x-publishable-api-key": KEY }
  const asked = await request.post(`${BACKEND}/store/auth/otp/request`, {
    headers,
    data: { email, turnstile_token: "XXXX.DUMMY.TOKEN.XXXX" },
  })
  expect(asked.status()).toBe(200)
  const { request_id } = await asked.json()
  let code = ""
  await expect(async () => {
    const query = encodeURIComponent(`to:"${email}"`)
    const { messages } = await (await request.get(`${MAILPIT}/search?query=${query}`)).json()
    const mail = await (await request.get(`${MAILPIT}/message/${messages[0].ID}`)).json()
    code = /\b\d{6}\b/.exec(mail.Text)?.[0] ?? ""
    expect(code).not.toBe("")
  }).toPass({ timeout: 20_000 })
  const verified = await request.post(`${BACKEND}/store/auth/otp/verify`, {
    headers,
    data: { email, request_id, code },
  })
  expect(verified.status()).toBe(200)
  return { email, token: (await verified.json()).token as string }
}

test("the account page is gone as soon as the login ends on another device", async ({
  page,
  context,
  request,
  baseURL,
}) => {
  const { email, token } = await logIn(request)
  await context.addCookies([
    { name: "_medusa_jwt", value: token, url: baseURL!, httpOnly: true },
    { name: "_medusa_cache_id", value: crypto.randomUUID(), url: baseURL! },
  ])
  await page.goto("/in/account")
  await expect(page.getByText(email).first()).toBeAttached()

  const out = await request.post(`${BACKEND}/store/auth/logout`, {
    headers: { "x-publishable-api-key": KEY, authorization: `Bearer ${token}` },
    data: {},
  })
  expect(out.ok()).toBe(true)
  await page.goto("/in/account")
  await expect(page.locator('input[name="contact"]')).toBeVisible()
  await expect(page.getByText(email)).toHaveCount(0)
})

test("logging out also forgets the last order and the pincode", async ({
  page,
  context,
  request,
  baseURL,
}) => {
  const { token } = await logIn(request)
  const cookies = ["_shiva_order_pass", "_shiva_pincode"]
  await context.addCookies([
    { name: "_medusa_jwt", value: token, url: baseURL!, httpOnly: true },
    ...cookies.map((name) => ({ name, value: "x", url: baseURL! })),
  ])
  await page.goto("/in/account")
  await page.locator('[data-testid="logout-button"]:visible').first().click()
  await expect(page.locator('input[name="contact"]')).toBeVisible()
  const left = (await context.cookies()).map(({ name }) => name)
  for (const name of ["_medusa_jwt", ...cookies]) expect(left).not.toContain(name)
})
