import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Container, Heading, Table, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"

import {
  CODE_PREFIXES,
  COLOURS,
  FINISHES,
  OCCASIONS,
  SIZES,
  STONES,
  STYLES,
} from "../../lib/catalogue"
import { formatINR } from "../../lib/money"
import { api, messageOf, showTime, useLoad } from "../lib/api"
import { toForm, toInput, type Form, type Loaded } from "../lib/details-form"
import { ChoiceField, Problem, TextField, TickField, TickList } from "../lib/fields"

/** The jewellery details of a product: everything Medusa itself has no field for (Task 3.1, AD-01). */
const JewelleryDetails = ({ data: product }: DetailWidgetProps<AdminProduct>) => {
  const path = `/products/${product.id}/jewellery`
  const { data, error, reload } = useLoad<Loaded>(path)
  const [form, setForm] = useState<Form>()
  const [problem, setProblem] = useState("")
  const [busy, setBusy] = useState(false)
  const [prefix, setPrefix] = useState("")
  const navigate = useNavigate()
  useEffect(() => {
    if (data) setForm(toForm(data))
  }, [data])

  const act = async (work: () => Promise<void>) => {
    setBusy(true)
    setProblem("")
    try {
      await work()
    } catch (failure) {
      setProblem(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }
  const save = () =>
    act(async () => {
      if (!form) return
      await api(path, { body: toInput(form) })
      await reload()
      toast.success("Jewellery details saved")
    })
  const nextCode = () =>
    act(async () => {
      const { code } = await api<{ code: string }>("/product-codes", { body: { prefix } })
      set({ product_code: code })
    })
  const duplicate = () =>
    act(async () => {
      const copy = await api<{ product: { id: string; code: string } }>(
        `/products/${product.id}/duplicate`,
        { body: {} },
      )
      toast.success(`Draft copy ${copy.product.code} created`)
      navigate(`/products/${copy.product.id}`)
    })

  const set = (change: Partial<Form>) => setForm((old) => (old ? { ...old, ...change } : old))
  const text = (key: keyof Form, label: string, extra: { hint?: string; long?: boolean } = {}) => (
    <TextField
      label={label}
      value={String(form?.[key] ?? "")}
      onChange={(value) => set({ [key]: value })}
      {...extra}
    />
  )
  const saved = Boolean(data?.details)

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Jewellery details</Heading>
          {data && !saved ? (
            <Text size="small" className="text-ui-fg-subtle">
              Not filled in yet: the product is not shown in the shop until they are saved.
            </Text>
          ) : null}
        </div>
        <Button variant="secondary" size="small" disabled={busy || !saved} onClick={duplicate}>
          Duplicate product
        </Button>
      </div>
      <Problem text={error} />
      {form ? (
        <form
          className="flex flex-col gap-y-6 px-6 py-4"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <TextField
              label="Product code"
              hint={
                saved ? "Fixed: codes never change." : "Choose a type and press “Get next code”."
              }
              value={form.product_code}
              disabled={saved}
              onChange={(product_code) => set({ product_code })}
            />
            {saved ? null : (
              <div className="flex items-end gap-x-2">
                <ChoiceField
                  label="Type"
                  value={prefix}
                  options={CODE_PREFIXES}
                  onChange={setPrefix}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="small"
                  disabled={busy || !prefix}
                  onClick={nextCode}
                >
                  Get next code
                </Button>
              </div>
            )}
            <ChoiceField
              label="Finish / plating"
              value={form.finish_plating}
              options={FINISHES}
              onChange={(finish_plating) => set({ finish_plating })}
            />
            {text("base_metal", "Base metal")}
            {text("set_contents", "What is in the set")}
            {text("net_quantity_text", "Net quantity", { hint: "For example: 1 set (4 pieces)" })}
            {text("weight", "Weight in grams")}
            {text("dimensions_text", "Dimensions")}
            {text("closure", "Closure")}
            {text("variant_group", "Colour group", {
              hint: "The same word on pieces that differ only in colour, for example lotus-set",
            })}
          </div>
          <TickList
            label="Stones"
            options={STONES}
            value={form.stones}
            onChange={(stones) => set({ stones })}
          />
          <TickList
            label="Colours"
            options={COLOURS}
            value={form.colours}
            onChange={(colours) => set({ colours })}
          />
          <TickList
            label="Styles"
            options={STYLES}
            value={form.styles}
            onChange={(styles) => set({ styles })}
          />
          <TickList
            label="Occasions"
            options={OCCASIONS}
            value={form.occasions}
            onChange={(occasions) => set({ occasions })}
          />

          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Variant</Table.HeaderCell>
                <Table.HeaderCell>Size</Table.HeaderCell>
                <Table.HeaderCell>MRP ₹</Table.HeaderCell>
                <Table.HeaderCell>Price ₹ (changed under Variants)</Table.HeaderCell>
                <Table.HeaderCell>Weight if different (g)</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {form.variants.map((variant, index) => {
                const change = (values: Partial<Form["variants"][number]>) =>
                  set({
                    variants: form.variants.map((v, i) => (i === index ? { ...v, ...values } : v)),
                  })
                const price = data?.variants[index]?.price_paise
                return (
                  <Table.Row key={variant.id}>
                    <Table.Cell>{variant.title}</Table.Cell>
                    <Table.Cell>
                      <ChoiceField
                        label=""
                        value={variant.size}
                        options={SIZES}
                        onChange={(size) => change({ size })}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <TextField label="" value={variant.mrp} onChange={(mrp) => change({ mrp })} />
                    </Table.Cell>
                    <Table.Cell>
                      {typeof price === "number" ? formatINR(price) : "no price yet"}
                    </Table.Cell>
                    <Table.Cell>
                      <TextField
                        label=""
                        value={variant.weight}
                        onChange={(weight) => change({ weight })}
                      />
                    </Table.Cell>
                  </Table.Row>
                )
              })}
            </Table.Body>
          </Table>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {text("country", "Country of origin", { hint: "Name or 2 letters: India, CN" })}
            {text("maker_importer_name_address", "Maker, packer or importer, with address", {
              long: true,
            })}
            {text("hsn", "HSN")}
            {text("gst_percent", "GST %")}
            {text("disclosure_line", "Disclosure line", {
              hint: "Empty: the standard line for this finish",
            })}
            {text("care_notes", "Care notes", { long: true })}
            {text("video_url", "YouTube link")}
            {text("made_to_order_days", "Made to order in … days", {
              hint: "Empty: not made to order",
            })}
            {text("seo_title", "Google title (max 60 letters)")}
            {text("seo_description", "Google description (max 160 letters)", { long: true })}
            {text("featured_rank", "Featured position", {
              hint: "1 = first. Empty: not hand-picked",
            })}
            {text("stock_buffer", "Units kept for the shop counter", {
              hint: "Empty: 1 for bestsellers, 0 for others",
            })}
          </div>
          <div className="flex flex-wrap gap-6">
            <TickField
              label="Bestseller"
              checked={form.is_bestseller}
              onChange={(is_bestseller) => set({ is_bestseller })}
            />
            <TickField
              label="Anti-tarnish"
              checked={form.anti_tarnish}
              onChange={(anti_tarnish) => set({ anti_tarnish })}
            />
            <TickField
              label="Can be returned"
              checked={form.returnable}
              onChange={(returnable) => set({ returnable })}
            />
          </div>
          <Problem text={problem} />
          <div>
            <Button type="submit" size="small" isLoading={busy}>
              Save jewellery details
            </Button>
          </div>
        </form>
      ) : null}
      <PriceHistory productId={product.id} />
    </Container>
  )
}

type HistoryRow = {
  size: string
  type: "base" | "sale" | "mrp"
  amount_paise: number
  valid_from: string
  valid_to: string | null
  source: string
  sale: string | null
}
const TYPES = { base: "Price", sale: "Sale price", mrp: "MRP" }

function PriceHistory({ productId }: { productId: string }) {
  const { data, error } = useLoad<{ history: HistoryRow[] }>(`/products/${productId}/price-history`)
  return (
    <details className="px-6 py-4">
      <summary className="txt-compact-small-plus cursor-pointer">Price history</summary>
      <Problem text={error} />
      <Table className="mt-4">
        <Table.Header>
          <Table.Row>
            {["Size", "What", "Amount", "From", "Until", "Changed by"].map((title) => (
              <Table.HeaderCell key={title}>{title}</Table.HeaderCell>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {data?.history.map((row, index) => (
            <Table.Row key={index}>
              <Table.Cell>{row.size}</Table.Cell>
              <Table.Cell>
                {TYPES[row.type]}
                {row.sale ? ` (${row.sale})` : ""}
              </Table.Cell>
              <Table.Cell>{formatINR(row.amount_paise)}</Table.Cell>
              <Table.Cell>{showTime(row.valid_from)}</Table.Cell>
              <Table.Cell>{showTime(row.valid_to) || "now"}</Table.Cell>
              <Table.Cell>{row.source}</Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </details>
  )
}

export const config = defineWidgetConfig({ zone: "product.details.after" })

export default JewelleryDetails
