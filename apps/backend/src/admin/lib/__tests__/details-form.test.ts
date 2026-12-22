import { describe, expect, it } from "vitest"

import { saveDetailsSchema } from "../../../modules/jewellery/validation"
import { toForm, toInput, type Form, type Loaded } from "../details-form"

const loaded: Loaded = {
  product: { id: "prod_1", title: "Haar", handle: "haar" },
  details: {
    product_code: "SJ-NS-0001",
    variant_group: null,
    styles: ["Rajwadi"],
    occasions: ["Festive"],
    finish_plating: "Gold plated",
    base_metal: "Brass alloy",
    stones: ["Kundan"],
    colours: ["Red"],
    set_contents: "1 necklace",
    net_quantity_text: "1 piece",
    weight_dg: 1125,
    dimensions_text: null,
    closure: null,
    anti_tarnish: false,
    country_of_origin_code: "IN",
    maker_importer_name_address: "Fake Maker, Delhi",
    hsn: "7117",
    gst_rate_bp: 300,
    disclosure_line: "Gold-plated imitation jewellery. Not real gold.",
    returnable: true,
    made_to_order_days: null,
    video_url: null,
    care_notes: "Keep dry.",
    seo_title: null,
    seo_description: null,
    is_real_metal: false,
    is_bestseller: false,
    featured_rank: 3,
    stock_buffer: 0,
  },
  variants: [
    {
      id: "variant_1",
      title: "Free size",
      sku: "SJ-NS-0001",
      price_paise: 99_900,
      details: { size: "Free size", colour: null, mrp_paise: 149_950, weight_dg: null },
    },
  ],
}

describe("the jewellery form", () => {
  it("shows saved details and gives back exactly the same", () => {
    const form = toForm(loaded)
    expect(form).toMatchObject({ weight: "112.5", gst_percent: "3", stock_buffer: "0" })
    expect(form.variants[0]).toMatchObject({ mrp: "1499.50" })
    const input = toInput(form)
    expect(input.details).toEqual(loaded.details)
    expect(input.variants).toEqual([
      {
        variant_id: "variant_1",
        size: "Free size",
        colour: null,
        mrp_paise: 149_950,
        weight_dg: null,
      },
    ])
    const variants = input.variants.map((v) => ({ ...v, code_suffix: null }))
    expect(
      saveDetailsSchema.safeParse({ product_id: "prod_1", details: input.details, variants })
        .success,
    ).toBe(true)
  })

  it("starts a new product with the usual values", () => {
    const form = toForm({
      ...loaded,
      details: null,
      variants: [{ ...loaded.variants[0], details: null } as never],
    })
    expect(form).toMatchObject({
      product_code: "",
      country: "IN",
      hsn: "7117",
      gst_percent: "3",
      returnable: true,
    })
    expect(form.variants[0]).toMatchObject({ size: "", mrp: "" })
  })

  it("fills in the disclosure line that fits the finish", () => {
    const form = {
      ...toForm(loaded),
      disclosure_line: " ",
      finish_plating: "Rhodium / silver tone",
      country: "china",
    }
    expect(toInput(form).details).toMatchObject({
      disclosure_line: "Silver-tone imitation jewellery. Not real silver.",
      country_of_origin_code: "CN",
    })
  })

  it.each([
    [{ weight: "heavy" }, "Weight"],
    [{ country: "Atlantis" }, "Atlantis"],
    [{ gst_percent: "3.555" }, "GST"],
    [{ featured_rank: "1.5" }, "Featured position"],
    [
      { variants: [{ id: "v", title: "2.4", size: "", colour: "", mrp: "10", weight: "" }] },
      "size of “2.4”",
    ],
    [
      { variants: [{ id: "v", title: "2.4", size: "2.4", colour: "", mrp: "ten", weight: "" }] },
      "MRP of 2.4",
    ],
  ] as [Partial<Form>, string][])("explains wrong input %j", (change, message) => {
    expect(() => toInput({ ...toForm(loaded), ...change })).toThrow(message)
  })
})
