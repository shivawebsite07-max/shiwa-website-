import { expect, test } from "@playwright/test"

// Phase 4 review: a link must never put somebody else's cart in the visitor's cookie. Its sender could read the name
// and address that the visitor types at checkout, and open the order afterwards.
const FOREIGN = "cart_01FOREIGNFOREIGNFOREIGNFOREI"

for (const path of [
  `/in/cart/resume/${FOREIGN}`,
  `/api/payment-return?cart_id=${FOREIGN}&country_code=in&redirectResult=x`,
  `/api/payment-return?cart_id=${FOREIGN}&country_code=in&payment_intent=a&payment_intent_client_secret=b`,
]) {
  test(`${path.split("?")[0]} keeps the visitor's own cart (${path.length})`, async ({
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: "_medusa_cart_id", value: "cart_mine", url: baseURL! }])
    const answer = await context.request.get(path, { maxRedirects: 0 })
    expect(answer.headers()["set-cookie"] ?? "").not.toContain("_medusa_cart_id")
    const cart = (await context.cookies()).find(({ name }) => name === "_medusa_cart_id")
    expect(cart?.value).toBe("cart_mine")
  })
}

test("the starter's agent shopping pages are gone", async ({ request }) => {
  for (const path of ["/ucp/v1", "/ucp/mcp", "/.well-known/ucp"]) {
    expect((await request.get(path)).status()).toBe(404)
  }
})
