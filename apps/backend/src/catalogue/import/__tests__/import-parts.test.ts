import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { makeZip } from "../../../../integration-tests/helpers/zip"
import { SHEET_COLUMNS, toSheetRow, type ProductInput } from "../../../lib/catalogue"
import { compareProduct, keepLiveStock } from "../compare"
import type { CurrentProduct } from "../current"
import { stagePhotos } from "../photos"
import { reportText } from "../report"
import { MAX_SHEET_BYTES, SheetError, readSheet, writeSheet } from "../sheet"

const SAMPLE = path.join(__dirname, "../../../../../../catalogue/sample")
const sampleSheet = () => readFile(path.join(SAMPLE, "products-dummy.csv"))
const photo = (name = "SJ-BG-9008_01.jpg") => readFile(path.join(SAMPLE, "images", name))

describe("the sheet", () => {
  it("reads the 20 sample products, and writes them back to the same rows", async () => {
    const rows = readSheet(await sampleSheet())
    expect(rows).toHaveLength(20)
    expect(rows.flatMap((row) => row.errors)).toEqual([])
    const products = rows.map((row) => row.product as ProductInput)
    const again = readSheet(Buffer.from(writeSheet(products.map(toSheetRow))))
    expect(again.map((row) => row.product)).toEqual(products)
  })

  it("keeps commas, quotes, new lines and Hindi in a cell", async () => {
    const [row] = readSheet(await sampleSheet())
    const product = { ...(row?.product as ProductInput), description: 'लाल, "red"\nset' }
    const [back] = readSheet(Buffer.from(writeSheet([toSheetRow(product)])))
    expect(back?.product?.description).toBe(product.description)
  })

  it("names every wrong cell of a row and still reads the others", async () => {
    const [first, second] = readSheet(await sampleSheet())
    const wrong = {
      ...toSheetRow(first?.product as ProductInput),
      selling_price_inr: "9999999",
      real_metal: "Y",
      name: "",
    }
    const sheet = writeSheet([wrong, toSheetRow(second?.product as ProductInput)])
    const [bad, good] = readSheet(Buffer.from(sheet))
    expect(bad?.product).toBeNull()
    expect(bad?.errors.map((e) => e.split(":")[0])).toEqual(
      expect.arrayContaining(["name", "real_metal"]),
    )
    expect(good?.errors).toEqual([])
  })

  it("refuses the same code twice, on every row that has it", async () => {
    const row = toSheetRow(readSheet(await sampleSheet())[0]?.product as ProductInput)
    const checked = readSheet(Buffer.from(writeSheet([row, row])))
    for (const { errors } of checked) {
      expect(errors).toContain('product_code: "SJ-NS-9001" is used in rows 2, 3')
    }
  })

  it("explains what is wrong with a whole file", () => {
    const read = (text: string) => () => readSheet(Buffer.from(text, "latin1"))
    expect(read("a,b\n1,2")).toThrow(/Missing: product_code.*Not known: a, b/)
    expect(read("")).toThrow(SheetError)
    expect(read(SHEET_COLUMNS.join(","))).toThrow("no products")
    expect(read(`${SHEET_COLUMNS.join(",")}\n"open`)).toThrow("not a readable CSV")
    expect(read("caf\u00e9")).toThrow("not UTF-8")
    expect(() => readSheet(Buffer.alloc(MAX_SHEET_BYTES + 1))).toThrow("larger than 5 MB")
    const [short] = readSheet(Buffer.from(`${SHEET_COLUMNS.join(",")}\nSJ-NS-0001,x`))
    expect(short?.errors[0]).toContain("2 cells instead of")
  })
})

describe("the photos", () => {
  let folder: string
  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "photos-test-"))
  })
  afterEach(() => rm(folder, { recursive: true, force: true }))
  const fromZip = async (zip: Buffer, names: string[]) => {
    const file = path.join(folder, "photos.zip")
    await writeFile(file, zip)
    return stagePhotos({ kind: "zip", file }, new Set(names), folder)
  }

  it("takes the named photos from any folder of the ZIP and lists what nobody uses", async () => {
    const good = await photo()
    const result = await fromZip(
      makeZip({
        "photos/SJ-NS-0001_01.jpg": good,
        "SJ-NS-0001_02.jpg": Buffer.from("not a picture"),
        "SJ-NS-0001_03.jpg": Buffer.concat([good, Buffer.alloc(10 * 1024 * 1024)]),
        "typo.jpg": good,
        "__MACOSX/SJ-NS-0001_01.jpg": good,
        ".DS_Store": good,
      }),
      ["SJ-NS-0001_01.jpg", "SJ-NS-0001_02.jpg", "SJ-NS-0001_03.jpg", "SJ-NS-0001_04.jpg"],
    )
    expect([...result.staged.keys()]).toEqual(["SJ-NS-0001_01.jpg"])
    expect(Object.fromEntries(result.errors)).toEqual({
      "SJ-NS-0001_02.jpg": expect.stringMatching(/JPEG|JPG/),
      "SJ-NS-0001_03.jpg": "is larger than 10 MB",
    })
    expect(result.unused).toEqual(["typo.jpg"])
    expect(await readdir(path.join(folder, "photos"))).toEqual(["SJ-NS-0001_01.jpg"])
  })

  it("refuses the same photo twice, unsafe names and damaged ZIPs", async () => {
    const good = await photo()
    const twice = await fromZip(
      makeZip([
        ["a/SJ-NS-0001_01.jpg", good],
        ["b/SJ-NS-0001_01.jpg", good],
      ]),
      ["SJ-NS-0001_01.jpg"],
    )
    expect(twice.staged.size).toBe(0)
    expect(twice.errors.get("SJ-NS-0001_01.jpg")).toBe("is in the ZIP twice")
    await expect(fromZip(makeZip({ "../../evil.jpg": good }), ["evil.jpg"])).rejects.toThrow(
      SheetError,
    )
    await expect(fromZip(Buffer.from("no zip"), [])).rejects.toThrow("can't be opened")
  })

  it("reads photos from the incoming/ folder of the storage; a storage problem is not “missing”", async () => {
    const good = await photo()
    const getAsBuffer = vi.fn(async (name: string) => {
      if (name === "incoming/SJ-NS-0001_01.jpg") return good
      throw Object.assign(new Error("gone"), { name: "NoSuchKey" })
    })
    const source = { kind: "incoming" as const, files: { getAsBuffer } as never }
    const result = await stagePhotos(
      source,
      new Set(["SJ-NS-0001_01.jpg", "SJ-NS-0001_02.jpg"]),
      folder,
    )
    expect([...result.staged.keys()]).toEqual(["SJ-NS-0001_01.jpg"])
    getAsBuffer.mockRejectedValueOnce(new Error("no network"))
    await expect(stagePhotos(source, new Set(["x_01.jpg"]), folder)).rejects.toThrow("no network")
  })
})

describe("comparing with the shop", () => {
  const wanted = async () => readSheet(await sampleSheet())[0]?.product as ProductInput
  const shop = (product: ProductInput, changes: Partial<CurrentProduct> = {}): CurrentProduct =>
    ({
      productId: "prod_1",
      product,
      status: "published",
      deleted: false,
      mixedPrices: false,
      sizeOptionId: "opt_1",
      otherCategoryIds: [],
      variants: product.sizes.map((s) => ({ size: s.size, reserved: 0 })),
      images: product.images.map((name) => ({ id: name, name, url: name, sha256: "a" })),
      ...changes,
    }) as unknown as CurrentProduct
  const publish = { publish: true }
  const staged = (names: string[], sha256 = "a") =>
    names.map((name) => ({ name, sha256, file: "", type: "image/jpeg" }))

  it("creates, updates or leaves alone", async () => {
    const product = await wanted()
    expect(compareProduct(product, undefined, staged(product.images), publish).action).toBe(
      "create",
    )
    expect(compareProduct(product, shop(product), [], publish).action).toBe("unchanged")
    const changed = compareProduct(
      { ...product, name: "New name", sizes: [{ size: "Free size", stock: 9 }] },
      shop(product, { status: "draft" }),
      staged(product.images.slice(0, 1), "b"),
      publish,
    )
    expect(changed.action).toBe("update")
    expect(changed.changes).toEqual([
      "name: Rajwadi Kundan Necklace Set → New name",
      "stock_qty: 4 → 9",
      "photo SJ-NS-9001_01.jpg: new picture",
      "status: draft → published",
    ])
  })

  it("stops what would lose data or break a promise", async () => {
    const product = await wanted()
    const errors = (current: CurrentProduct | undefined, change: Partial<ProductInput> = {}) =>
      compareProduct({ ...product, ...change }, current, [], publish).errors.join("; ")
    expect(errors(undefined)).toContain("SJ-NS-9001_01.jpg was not found")
    expect(errors(shop(product, { deleted: true }))).toContain("codes are never reused")
    expect(errors(shop(product), { sizes: [{ size: "Adjustable", stock: 1 }] })).toContain(
      "Free size is in the shop but not in the sheet",
    )
    const promised = shop(product, { variants: [{ size: "Free size", reserved: 5 }] as never })
    expect(errors(promised)).toContain("4 is less than the 5 already promised")
    const taken = compareProduct(product, shop(product), [], { ...publish, handleOwner: "prod_2" })
    expect(taken.errors[0]).toContain("already belongs to another product")
    const mixed = compareProduct(product, shop(product, { mixedPrices: true }), [], publish)
    expect(mixed.warnings[0]).toContain("different prices")
  })
})

describe("stock that moved between the check and the confirmation", () => {
  const product = (stock: Record<string, number>) =>
    ({
      sizes: Object.entries(stock).map(([size, count]) => ({ size, stock: count })),
    }) as unknown as ProductInput
  const keep = (
    sheet: Record<string, number>,
    seen: Record<string, number>,
    now?: Record<string, number>,
  ) => {
    const { wanted, errors } = keepLiveStock(product(sheet), seen, now && product(now))
    return [Object.fromEntries(wanted.sizes.map((s) => [s.size, s.stock])), errors.length]
  }

  it("keeps the shop's count unless the sheet changed it and nothing moved since", () => {
    // New product, and a new size of an old one
    expect(keep({ "2.4": 3 }, {})).toEqual([{ "2.4": 3 }, 0])
    expect(keep({ "2.4": 3, "2.6": 7 }, { "2.4": 3 }, { "2.4": 3 })).toEqual([
      { "2.4": 3, "2.6": 7 },
      0,
    ])
    // One sold, and the sheet has the old count
    expect(keep({ "2.4": 5 }, { "2.4": 5 }, { "2.4": 4 })).toEqual([{ "2.4": 4 }, 0])
    // The owner counted again, nothing was sold
    expect(keep({ "2.4": 9 }, { "2.4": 5 }, { "2.4": 5 })).toEqual([{ "2.4": 9 }, 0])
    // The owner counted again, and one was sold as well
    expect(keep({ "2.4": 9 }, { "2.4": 5 }, { "2.4": 4 })[1]).toBe(1)
    // Tried again after a break: already saved, or saved and one sold since
    expect(keep({ "2.4": 9 }, { "2.4": 5 }, { "2.4": 9 })).toEqual([{ "2.4": 9 }, 0])
    expect(keep({ "2.4": 3 }, {}, { "2.4": 2 })).toEqual([{ "2.4": 2 }, 0])
  })
})

describe("the report", () => {
  it("shows the summary first and then every row", () => {
    const row = {
      row_number: 2,
      product_code: "SJ-NS-0001",
      name: "Haar",
      action: "update",
      result: "pending",
      errors: [],
      warnings: ["look here"],
      changes: ["stock_qty: 4 → 5"],
    }
    const summary = {
      create: 0,
      update: 1,
      unchanged: 0,
      error: 0,
      warnings: 1,
      unused_photos: ["x.jpg"],
    }
    const job = { file_name: "a.csv", status: "ready", total: 1, summary }
    const text = reportText(job, [row])
    expect(text).toContain("dry run: nothing has been changed yet")
    expect(text).toContain("Create 0, update 1, unchanged 0, errors 0, warnings 1.")
    expect(text).toContain("Photos no row uses: x.jpg")
    expect(text).toContain("change   stock_qty: 4 → 5")
    const done = reportText(
      { ...job, status: "done", summary: { ...summary, results: { updated: 1 } } },
      [{ ...row, result: "updated" }],
    )
    expect(done).toContain("Result: updated 1.")
    expect(done).toContain("UPDATED")
    expect(reportText({ ...job, summary: null, error: "bad file" }, [])).toBe("a.csv: bad file")
  })
})
