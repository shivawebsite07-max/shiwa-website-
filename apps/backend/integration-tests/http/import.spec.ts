/// <reference types="jest" />
/** The catalogue import, export and command line (Task 3.3; AD-01, PRD Appendix D). */
import { existsSync } from "node:fs"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import {
  cancelImport,
  checkImport,
  confirmImport,
  createImport,
  importRoot,
  runImportBatch,
  workOnImport,
} from "../../src/catalogue/import/job"
import { shopContext } from "../../src/catalogue/import/current"
import { exportSheet } from "../../src/catalogue/import/report"
import { writeSheet } from "../../src/catalogue/import/sheet"
import { findByCode, sellAtCounter } from "../../src/checkout/counter-sale"
import { withStockLocks } from "../../src/checkout/stock"
import { toSheetRow, type ProductInput } from "../../src/lib/catalogue"
import { sqlFrom, type Sql } from "../../src/lib/db"
import {
  prepareSave,
  saveCatalogueProductWorkflow,
} from "../../src/workflows/catalogue/save-catalogue-product"
import { stockOf } from "../helpers/holds"
import {
  adminHeaders,
  eventually,
  refusal,
  saveProduct,
  seedShop,
  sheetProduct,
  TEST_ADMIN,
  variantIds,
} from "../helpers/shop"
import { makeZip } from "../helpers/zip"

const SAMPLE = path.join(__dirname, "../../../../catalogue/sample")
jest.setTimeout(240 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let container: MedusaContainer
    let sql: Sql
    let key: string
    let work: string
    let picture: Buffer

    beforeAll(async () => {
      work = await mkdtemp(path.join(tmpdir(), "import-test-"))
      process.env.CATALOGUE_IMPORT_DIR = path.join(work, "jobs")
      picture = await readFile(path.join(SAMPLE, "images/SJ-NS-9001_01.jpg"))
    })
    afterAll(() => rm(work, { recursive: true, force: true }))
    beforeEach(async () => {
      container = getContainer()
      sql = sqlFrom(container)
      ;({ key } = await seedShop(container))
    })

    type Photos = Record<string, Buffer>
    const photosOf = (...products: ProductInput[]): Photos =>
      Object.fromEntries(products.flatMap((p) => p.images.map((name) => [name, picture])))
    const withPhotos = (code: string, changes: Partial<ProductInput> = {}) =>
      sheetProduct(code, { images: [`${code}_01.jpg`, `${code}_02.jpg`], ...changes })

    async function check(sheet: string, photos: Photos = {}, publish = true) {
      const sheetFile = path.join(work, "sheet.csv")
      const zip = path.join(work, "photos.zip")
      await writeFile(sheetFile, sheet)
      await writeFile(zip, makeZip(photos))
      const id = await createImport(container, {
        fileName: "sheet.csv",
        sheetFile,
        photos: { kind: "zip", file: zip },
        publish,
        by: "user_test",
      })
      await checkImport(container, id)
      return id
    }
    const sheetOf = (...products: ProductInput[]) => writeSheet(products.map(toSheetRow))
    async function run(id: string) {
      await confirmImport(container, id)
      while (await runImportBatch(container, id));
      return job(id)
    }
    const job = async (id: string) => {
      const [row] = await sql<{
        status: string
        summary: Record<string, unknown>
        error: string | null
      }>("select status, summary, error from catalogue_import_job where id = ?", [id])
      return row
    }
    const rows = (id: string) =>
      sql<{ code: string; action: string; result: string; errors: string[]; changes: string[] }>(
        `select product_code as code, action, result, errors, changes from catalogue_import_row
         where job_id = ? order by row_number`,
        [id],
      )
    const count = async (table: string) =>
      (
        await sql<{ n: number }>(`select count(*)::int as n from ${table} where deleted_at is null`)
      )[0]?.n

    it("checks first without changing anything, imports the 20 samples, and then has nothing left to do", async () => {
      const sheet = await readFile(path.join(SAMPLE, "products-dummy.csv"), "utf8")
      const names = await readdir(path.join(SAMPLE, "images"))
      const photos = Object.fromEntries(
        await Promise.all(
          names.map(
            async (name) => [name, await readFile(path.join(SAMPLE, "images", name))] as const,
          ),
        ),
      )
      const id = await check(sheet, photos)
      expect(await job(id)).toMatchObject({
        status: "ready",
        summary: { create: 20, update: 0, unchanged: 0, error: 0, unused_photos: [] },
      })
      expect(await count("product")).toBe(0)
      expect(await count("inventory_item")).toBe(0)

      expect(await run(id)).toMatchObject({ status: "done", summary: { results: { created: 20 } } })
      expect(await count("product")).toBe(20)
      // The uploaded files are gone, the photos are in the shop in the order of their numbers
      expect(existsSync(path.join(importRoot(), id))).toBe(false)
      const images = await sql<{ name: string }>(
        `select i.metadata->>'source_name' as name from image i join product p on p.id = i.product_id
         where p.handle like '%sj-ns-9001' order by i.rank`,
      )
      expect(images.map((i) => i.name)).toEqual([1, 2, 3, 4, 5].map((n) => `SJ-NS-9001_0${n}.jpg`))
      const list = await api.get("/store/catalog/products?limit=48", {
        headers: { "x-publishable-api-key": key },
      })
      expect(list.data.count).toBe(20)
      expect(list.data.products.every((p: { images: string[] }) => p.images.length === 2)).toBe(
        true,
      )

      const again = await check(sheet, photos)
      expect((await job(again))?.summary).toMatchObject({
        create: 0,
        update: 0,
        unchanged: 20,
        error: 0,
      })
      // Export → import, without sending the photos again
      const exported = await check(await exportSheet(container))
      expect((await job(exported))?.summary).toMatchObject({ unchanged: 20, error: 0 })
    })

    it("updates only what changed, adds a size, and leaves wrong rows out", async () => {
      const bangle = withPhotos("SJ-BG-0001", {
        category: "Bangles & Kadas",
        subCategory: "Bracelets",
        sizes: [{ size: "2.4", stock: 3 }],
      })
      const necklace = withPhotos("SJ-NS-0001")
      await run(await check(sheetOf(bangle, necklace), photosOf(bangle, necklace)))

      const id = await check(
        sheetOf(
          {
            ...bangle,
            pricePaise: 120_000,
            sizes: [
              { size: "2.4", stock: 3 },
              { size: "2.6", stock: 7 },
            ],
          },
          necklace,
          withPhotos("SJ-NS-0002"), // its photos are missing
          { ...withPhotos("SJ-NS-0003"), mrpPaise: 100 }, // price above the MRP
        ),
      )
      expect((await job(id))?.summary).toMatchObject({
        create: 0,
        update: 1,
        unchanged: 1,
        error: 2,
      })
      const report = await rows(id)
      expect(report[0]).toMatchObject({
        action: "update",
        changes: [
          "size_options: 2.4 → 2.4|2.6",
          "selling_price_inr: 1500 → 1200",
          "stock_qty: 3 → 2.4:3|2.6:7",
        ],
      })
      expect(report[2]?.errors).toEqual([
        "image_files: SJ-NS-0002_01.jpg was not found",
        "image_files: SJ-NS-0002_02.jpg was not found",
      ])
      expect(report[3]).toMatchObject({ action: "error", result: "skipped" })

      expect((await run(id))?.summary).toMatchObject({
        results: { updated: 1, unchanged: 1, skipped: 2 },
      })
      expect(await count("product")).toBe(2)
      const variants = await sql(
        `select v.sku, p.amount::float8 as amount, l.stocked_quantity::float8 as stock from product_variant v
         join product_variant_price_set s on s.variant_id = v.id join price p on p.price_set_id = s.price_set_id
         join product_variant_inventory_item i on i.variant_id = v.id
         join inventory_level l on l.inventory_item_id = i.inventory_item_id
         where v.sku like 'SJ-BG%' and p.deleted_at is null order by v.sku`,
      )
      expect(variants).toEqual([
        { sku: "SJ-BG-0001-2.4", amount: 1200, stock: 3 },
        { sku: "SJ-BG-0001-2.6", amount: 1200, stock: 7 },
      ])
      const history = await sql<{ price: number; source: string; changed_by: string }>(
        `select distinct h.price_paise::float8 as price, h.source, h.changed_by from price_history h
         join product_variant v on v.id = h.variant_id where v.sku like 'SJ-BG%' order by price`,
      )
      expect(history).toEqual([
        { price: 120_000, source: "import", changed_by: "user_test" },
        { price: 150_000, source: "import", changed_by: "user_test" },
      ])
    })

    it("a product that fails is undone completely, and the others go on", async () => {
      const good = withPhotos("SJ-NS-0001")
      const bad = withPhotos("SJ-NS-0002")
      const id = await check(sheetOf(bad, good), photosOf(good, bad))
      // The jewellery details are written last, after product, price, stock and photos
      await sql(
        `create function refuse_0002() returns trigger language plpgsql as $$
         begin if new.product_code = 'SJ-NS-0002' then raise exception 'test failure'; end if; return new; end $$`,
      )
      await sql(
        "create trigger refuse_0002 before insert on jewellery_product_details for each row execute function refuse_0002()",
      )
      const files = container.resolve(Modules.FILE)
      const removed = jest.spyOn(files, "deleteFiles")
      try {
        expect((await run(id))?.summary).toMatchObject({ results: { created: 1, failed: 1 } })
      } finally {
        await sql("drop function refuse_0002 cascade")
      }
      expect(removed.mock.calls[0]?.[0]).toHaveLength(2)
      const report = await rows(id)
      expect(report.map((r) => [r.code, r.result])).toEqual([
        ["SJ-NS-0002", "failed"],
        ["SJ-NS-0001", "created"],
      ])
      // Technical details stay in the log
      expect(report[0]?.errors.join()).not.toContain("trigger")
      for (const table of [
        "product",
        "product_variant",
        "inventory_item",
        "inventory_level",
        "price",
      ]) {
        expect([table, await count(table)]).toEqual([table, 1])
      }
      // Fixed: the same sheet now adds the missing one
      const again = await check(sheetOf(bad, good), photosOf(good, bad))
      expect((await job(again))?.summary).toMatchObject({ create: 1, unchanged: 1 })
      expect((await run(again))?.summary).toMatchObject({ results: { created: 1, unchanged: 1 } })
    })

    it("can run twice at the same time without doing anything twice", async () => {
      const pieces = [1, 2, 3, 4, 5, 6].map((n) => withPhotos(`SJ-NS-000${n}`))
      const id = await check(sheetOf(...pieces), photosOf(...pieces))
      await confirmImport(container, id)
      const worker = async () => {
        while (await runImportBatch(container, id));
      }
      await Promise.all([worker(), worker()])
      expect((await job(id))?.status).toBe("done")
      expect(await count("product")).toBe(6)
      expect(await count("inventory_item")).toBe(6)
      // The report is right too: no piece is called "failed" because the other worker was faster
      expect((await rows(id)).map((r) => [r.result, r.errors])).toEqual(
        pieces.map(() => ["created", []]),
      )
      expect((await job(id))?.summary).toMatchObject({ results: { created: 6 } })
      expect(await refusal(confirmImport(container, id))).toContain("can't be started any more")
    })

    it("starts only one of two imports confirmed at the same moment", async () => {
      const ids: string[] = []
      for (const n of [1, 2, 3, 4]) {
        const piece = withPhotos(`SJ-NS-000${n}`)
        ids.push(await check(sheetOf(piece), photosOf(piece)))
      }
      const answers = await Promise.allSettled(ids.map((id) => confirmImport(container, id)))
      expect(answers.filter((a) => a.status === "fulfilled")).toHaveLength(1)
    })

    it("never puts back stock that was sold between the check and the confirmation", async () => {
      const [a, b, c] = [1, 2, 3].map((n) =>
        withPhotos(`SJ-NS-000${n}`, { sizes: [{ size: "Free size", stock: 5 }] }),
      ) as [ProductInput, ProductInput, ProductInput]
      await run(await check(sheetOf(a, b, c), photosOf(a, b, c)))
      const id = await check(
        sheetOf(
          { ...a, pricePaise: 120_000 }, // only a new price
          { ...b, sizes: [{ size: "Free size", stock: 9 }] }, // a new count
          { ...c, name: "Other name" },
        ),
      )
      const set = (code: string, stock: number) =>
        sql(
          `update inventory_level set stocked_quantity = ? where inventory_item_id =
             (select id from inventory_item where sku = ?)`,
          [stock, code],
        )
      // Meanwhile a piece of each of the first two leaves the shop, and the third gets another name in admin
      await set("SJ-NS-0001", 4)
      await set("SJ-NS-0002", 4)
      await sql("update product set title = 'Changed in admin' where handle like '%sj-ns-0003'")
      await run(id)

      const stock = await sql<{ sku: string; stock: number }>(
        `select i.sku, l.stocked_quantity::int as stock from inventory_level l
         join inventory_item i on i.id = l.inventory_item_id order by i.sku`,
      )
      expect(stock.map((s) => s.stock)).toEqual([4, 4, 5])
      const report = await rows(id)
      expect(report.map((r) => r.result)).toEqual(["updated", "failed", "failed"])
      expect(report[1]?.errors.join()).toContain("5 when the sheet was checked and is 4 now")
      expect(report[2]?.errors.join()).toContain("changed in the shop since the check")
    })

    it("a sale in the same second as the import isn't written over (ADR 0033)", async () => {
      const wanted = sheetProduct("SJ-RG-7001", { sizes: [{ size: "Free size", stock: 5 }] })
      const id = await saveProduct(container, wanted)
      const [variant = ""] = await variantIds(container, id)
      const save = async (stock: number, meanwhile: () => Promise<unknown>) => {
        const sheet = { ...wanted, sizes: [{ size: "Free size" as const, stock }] }
        const prepared = await prepareSave(container, await shopContext(container), sheet)
        await meanwhile()
        const input = { wanted: sheet, staged: [], publish: true, by: TEST_ADMIN }
        await saveCatalogueProductWorkflow(container).run({
          input: { ...input, shop: prepared.shop, current: prepared.current ?? null },
        })
        return (await stockOf(container, variant)).stocked
      }
      const [piece] = await findByCode(sql, "SJ-RG-7001")
      const sell = (quantity: number, key: string) => async () => {
        const sale = await sellAtCounter(container, {
          piece: piece as NonNullable<typeof piece>,
          quantity,
          key,
          by: "user_test",
        })
        expect(sale.sold).toBe(true)
      }
      // The sheet has 5 more
      expect(await save(10, sell(2, "counter-key-1"))).toBe(8)
      // The sheet has 6 less, but only 1 is left by now
      expect(await save(2, sell(7, "counter-key-2"))).toBe(0)
      // While somebody else has the lock on the piece, it waits
      let release = () => {}
      const busy = withStockLocks(container, [piece?.itemId ?? ""], () => {
        return new Promise<void>((done) => (release = done))
      })
      setTimeout(() => release(), 6000)
      expect(await save(3, async () => undefined)).toBe(3)
      await busy
    })

    it("explains a broken file, can be cancelled, and gives up after three technical failures", async () => {
      const broken = await check("this,is,not,the,sheet\n1,2,3,4,5")
      expect(await job(broken)).toMatchObject({
        status: "failed",
        error: expect.stringContaining("Missing:"),
      })

      const piece = withPhotos("SJ-NS-0001")
      const cancelled = await check(sheetOf(piece), photosOf(piece))
      await cancelImport(container, cancelled)
      expect((await job(cancelled))?.status).toBe("cancelled")
      expect(await refusal(confirmImport(container, cancelled))).not.toBe("")

      const stuck = await check(sheetOf(piece), photosOf(piece))
      await sql("update catalogue_import_job set status = 'uploaded' where id = ?", [stuck])
      await rm(path.join(importRoot(), stuck), { recursive: true })
      expect(await refusal(workOnImport(container, stuck, "check"))).toContain("ENOENT")
      expect(await refusal(workOnImport(container, stuck, "check"))).toContain("ENOENT")
      expect(await workOnImport(container, stuck, "check")).toEqual({ more: false })
      expect(await job(stuck)).toMatchObject({
        status: "failed",
        error: expect.stringContaining("technical problem"),
      })
      expect(await count("product")).toBe(0)
    })

    it("works through the admin API: upload, report, confirm, progress, export; never without signing in", async () => {
      const admin = await adminHeaders(container)
      const options = { headers: admin.headers, validateStatus: () => true }
      const pieces = [1, 2, 3, 4, 5, 6, 7].map((n) => withPhotos(`SJ-NS-000${n}`))
      const form = (fields: Record<string, string>, files: Record<string, Buffer>) => {
        const body = new FormData()
        for (const [name, value] of Object.entries(fields)) body.append(name, value)
        for (const [name, bytes] of Object.entries(files)) {
          body.append(name, new Blob([new Uint8Array(bytes)]), `${name}.bin`)
        }
        return body
      }
      const files = {
        sheet: Buffer.from(sheetOf(...pieces)),
        photos: makeZip(photosOf(...pieces)),
      }
      const url = "/admin/catalogue/imports"
      const uploads = path.join(importRoot(), "uploads")
      const waiting = () => readdir(uploads).catch(() => [])
      const stranger = await api.post(url, form({ image_source: "zip" }, files), {
        validateStatus: () => true,
      })
      expect(stranger.status).toBe(401)
      expect(await waiting()).toEqual([])
      for (const [fields, some] of [
        [{ image_source: "zip" }, { sheet: files.sheet }],
        [{ image_source: "zip" }, { photos: files.photos }],
        [{ image_source: "zip", surprise: "1" }, files],
        [{ image_source: "zip" }, { ...files, more: files.sheet }],
      ] as [Record<string, string>, Record<string, Buffer>][]) {
        expect((await api.post(url, form(fields, some), options)).status).toBe(400)
      }
      const huge = { ...files, sheet: Buffer.alloc(5 * 1024 * 1024 + 1, "a") }
      const tooBig = await api.post(url, form({ image_source: "zip" }, huge), options)
      expect([tooBig.status, tooBig.data.message]).toEqual([400, "The sheet is larger than 5 MB."])
      expect(await waiting()).toEqual([])

      const started = await api.post(
        url,
        form({ image_source: "zip", publish: "true" }, files),
        options,
      )
      expect(started.status).toBe(202)
      const one = `${url}/${started.data.id}`
      const state = async () => (await api.get(one, options)).data
      await eventually(async () => expect((await state()).import.status).toBe("ready"))
      const ready = await state()
      expect(ready.import.summary.create).toBe(7)
      expect(ready.rows[0]).not.toHaveProperty("data")
      expect(await count("product")).toBe(0)

      expect((await api.post(`${one}/confirm`, {}, options)).status).toBe(202)
      await eventually(async () => expect((await state()).import.status).toBe("done"), {
        timeoutMs: 60_000,
      })
      expect((await state()).import).toMatchObject({
        total: 7,
        processed: 7,
        created_by: admin.userId,
        summary: { results: { created: 7 } },
      })
      expect((await api.post(`${one}/cancel`, {}, options)).status).toBe(400)
      const csv = await api.get("/admin/catalogue/export", options)
      expect(csv.headers["content-disposition"]).toMatch(
        /shiva-jewel-catalogue-\d{4}-\d\d-\d\d\.csv/,
      )
      expect(csv.data).toContain("SJ-NS-0007")
      expect((await api.get(url, options)).data.imports).toHaveLength(1)
    })
  },
})
