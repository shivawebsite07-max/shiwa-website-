import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Input, Text } from "@medusajs/ui"
import { useState } from "react"

import { api, messageOf, showTime, useLoad } from "../../lib/api"
import { EMPTY, KINDS, toCoupon, type CouponTexts, type Kind } from "../../lib/coupon-form"
import { ChoiceField, Field, Problem, TextField, TickField } from "../../lib/fields"

type Coupon = {
  id: string
  code: string
  title: string
  label: string
  conditions: string[]
  active: boolean
  listed: boolean
  starts_at: string | null
  ends_at: string | null
  total_limit: number | null
  orders: number
  paying: number
}
type Category = { id: string; name: string; parent_category_id: string | null }

const stateOf = (coupon: Coupon): ["green" | "grey" | "orange", string] => {
  if (!coupon.active) return ["grey", "Off"]
  if (coupon.ends_at && new Date(coupon.ends_at) <= new Date()) return ["grey", "Ended"]
  if (coupon.starts_at && new Date(coupon.starts_at) > new Date()) return ["orange", "Planned"]
  return ["green", "On"]
}
const usedText = ({ orders, paying, total_limit }: Coupon): string =>
  [
    `Used in ${orders} ${orders === 1 ? "order" : "orders"}`,
    ...(total_limit === null ? [] : [`of ${total_limit}`]),
    ...(paying ? [`· ${paying} paying now`] : []),
  ].join(" ")

/** All coupons and a form for a new one (Task 5.5; OF-01, AD-08). */
const CouponsPage = () => {
  const { data, error, reload } = useLoad<{ coupons: Coupon[] }>("/coupons")
  const { data: found } = useLoad<{ product_categories: Category[] }>(
    "/product-categories?limit=200&fields=id,name,parent_category_id",
  )
  const [texts, setTexts] = useState<CouponTexts>(EMPTY)
  const [problem, setProblem] = useState("")
  const [busy, setBusy] = useState(false)
  const set = (change: Partial<CouponTexts>) => setTexts((now) => ({ ...now, ...change }))
  const act = async (work: () => Promise<unknown>) => {
    setProblem("")
    setBusy(true)
    try {
      await work()
      await reload()
    } catch (failure) {
      setProblem(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }
  const add = async () => {
    await api("/coupons", { body: toCoupon(texts) })
    setTexts(EMPTY)
  }
  const change = (coupon: Coupon, body: object) =>
    void act(() => api(`/coupons/${coupon.id}`, { body }))
  const text = (name: keyof CouponTexts, label: string, hint?: string) => (
    <TextField
      label={label}
      {...(hint ? { hint } : {})}
      value={String(texts[name])}
      onChange={(value) => set({ [name]: value })}
      disabled={busy}
    />
  )
  const time = (name: "starts" | "ends", label: string, hint: string) => (
    <Field label={label} hint={hint}>
      <Input
        type="datetime-local"
        value={texts[name]}
        disabled={busy}
        onChange={(event) => set({ [name]: event.target.value })}
      />
    </Field>
  )
  const tick = (name: "firstOrder" | "onlineOnly" | "listed", label: string) => (
    <TickField label={label} checked={texts[name]} onChange={(on) => set({ [name]: on })} />
  )
  const main = (found?.product_categories ?? []).filter((c) => !c.parent_category_id)
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="flex flex-col gap-y-4 px-6 py-4">
        <Heading>Coupons</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          A customer can use one coupon per order, together with the saving for paying online. For a
          sale without a code, use Price Lists. Amount and conditions can't be changed later: switch
          the coupon off and make a new one.
        </Text>
        <div className="grid gap-4 md:grid-cols-3">
          {text("code", "Code", "3 to 20 letters and digits, for example DIWALI10")}
          {text("title", "Name customers see", "For example: 10% off for Diwali")}
          <ChoiceField
            label="What the customer gets"
            value={KINDS[texts.kind]}
            options={Object.values(KINDS)}
            onChange={(chosen) => {
              const [kind] = Object.entries(KINDS).find(([, name]) => name === chosen) ?? []
              if (kind) set({ kind: kind as Kind })
            }}
          />
          {texts.kind === "percent" ? text("percent", "Percentage off", "1 to 90") : null}
          {texts.kind === "flat" ? text("amount", "Amount off (₹)") : null}
          {texts.kind === "buy_get" ? text("buy", "Pieces to buy") : null}
          {texts.kind === "buy_get" ? text("get", "Free pieces", "The cheapest ones") : null}
          {text("minimum", "Minimum order (₹)", "Price of the pieces. Empty = no minimum")}
          {text("perCustomer", "Uses per customer", "Empty = no limit")}
          {text("total", "Uses in total", "Empty = no limit")}
          {time("starts", "Starts (Indian time)", "Empty = now")}
          {time("ends", "Ends (Indian time)", "Empty = no end. It can't be moved to later")}
        </div>
        {texts.kind === "free_shipping" ? null : (
          <fieldset className="flex flex-col gap-y-2">
            <legend className="txt-compact-small-plus mb-1">
              Only for these categories (none = every piece)
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {main.map(({ id, name }) => (
                <TickField
                  key={id}
                  label={name}
                  checked={texts.categories.includes(id)}
                  onChange={(on) =>
                    set({
                      categories: on
                        ? [...texts.categories, id]
                        : texts.categories.filter((c) => c !== id),
                    })
                  }
                />
              ))}
            </div>
          </fieldset>
        )}
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {tick("firstOrder", "First order only")}
          {tick("onlineOnly", "Only when paying online")}
          {tick("listed", "Show it in the shop's list of offers")}
        </div>
        <Problem text={problem || error} />
        <div>
          <Button
            size="small"
            disabled={busy || !texts.code.trim() || !texts.title.trim()}
            onClick={() => void act(add)}
          >
            Add coupon
          </Button>
        </div>
      </Container>
      <Container className="divide-y p-0">
        {data?.coupons.length === 0 ? (
          <Text size="small" className="px-6 py-4">
            No coupons yet.
          </Text>
        ) : null}
        {data?.coupons.map((coupon) => {
          const [colour, state] = stateOf(coupon)
          return (
            <div
              key={coupon.id}
              data-testid={`coupon-${coupon.code}`}
              className="flex flex-col gap-3 px-6 py-4 md:flex-row md:items-start md:justify-between"
            >
              <div className="flex flex-col gap-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Text weight="plus">{coupon.code}</Text>
                  <Badge size="2xsmall" color={colour}>
                    {state}
                  </Badge>
                  {coupon.listed ? <Badge size="2xsmall">Shown in the shop</Badge> : null}
                </div>
                <Text size="small">
                  {coupon.title} · {coupon.label}
                </Text>
                <Text size="small" className="text-ui-fg-subtle">
                  {[
                    ...(coupon.starts_at ? [`From ${showTime(coupon.starts_at)}`] : []),
                    ...coupon.conditions,
                  ].join(" · ")}
                </Text>
                <Text size="small" className="text-ui-fg-subtle">
                  {usedText(coupon)}
                </Text>
              </div>
              <div className="flex gap-2">
                <Button
                  size="small"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => change(coupon, { listed: !coupon.listed })}
                >
                  {coupon.listed ? "Hide in shop" : "Show in shop"}
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => change(coupon, { active: !coupon.active })}
                >
                  {coupon.active ? "Switch off" : "Switch on"}
                </Button>
              </div>
            </div>
          )
        })}
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Coupons", nested: "/promotions" })
export default CouponsPage
