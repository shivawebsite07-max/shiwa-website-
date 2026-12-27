/// <reference types="jest" />
/** The PDFs of invoices, who may open them, and the monthly files for the accountant (Task 8.2; OP-03, AD-05, AD-10; PRD §12; docs/adr/0041). */
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { writeCreditNotes } from "../../src/invoicing/credit-notes"
import { SHEET_NAMES } from "../../src/invoicing/exports"
import { makeDocumentFiles } from "../../src/invoicing/files"
import { sendMonthlyFiles } from "../../src/invoicing/monthly-mail"
import type { EmailMessage } from "../../src/lib/email"
import { cancelOrder } from "../../src/orders/cancel"
import { workOnRefunds } from "../../src/refunds/due"
import { getSetting, saveSetting } from "../../src/settings"
import { runConcurrently } from "../../tests/helpers/concurrency"
import { payableCart } from "../helpers/holds"
import { documentsOf } from "../helpers/invoices"
import { newEmail } from "../helpers/login"
import { payFor } from "../helpers/orders"
import { adminHeaders, saveProduct, sheetProduct, variantIds } from "../helpers/shop"
import { MARKER, shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

const MINUTE = 60_000

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const { send, sql, address, shop, logIn, alerts } = shopVisitors(api, getContainer)
    let staff: Headers
    beforeEach(async () => {
      staff = (await adminHeaders(getContainer())).headers
    })
    const JAIPUR = () => ({
      ...address(),
      city: "Jaipur",
      postal_code: "302001",
      province: "Rajasthan",
    })
    async function bought(
      who: { id?: string; email: string } = { email: newEmail() },
      place: object = address(),
      items: [string, number][] = [[shop().variantId, 1]],
    ): Promise<string> {
      const buyer = { email: who.email, ...(who.id ? { customer_id: who.id } : {}) }
      const cart = await payableCart(getContainer(), shop(), items, place, buyer)
      return (await payFor(getContainer(), cart)).orderId
    }
    const cancel = async (orderId: string) => {
      const by = { actor: { type: "user", id: "test" }, code: "by_shop" } as const
      await cancelOrder(getContainer(), orderId, by)
      await workOnRefunds(getContainer())
      await writeCreditNotes(getContainer())
    }

    it("OP-03: the PDF is made once, and opens only for its customer and the staff, for ten minutes", async () => {
      const container = getContainer()
      const [me, other] = [await logIn(), await logIn()]
      const orderId = await bought(me)
      const events = jest.spyOn(container.resolve(Modules.EVENT_BUS), "emit")
      const list = `GET /store/orders/${orderId}/tax-documents`
      const documents = async () => (await send(list, me.headers)).data.documents
      const [before] = await documents()
      expect(before).toMatchObject({
        kind: "invoice",
        number: expect.stringMatching(/^SJ\/\d\d-\d\d\/000001$/),
        ready: false,
      })
      const one = `${list}/${before.id}`
      expect((await send(one, me.headers)).data).toEqual({ url: null })

      const made = await runConcurrently(3, () => makeDocumentFiles(container))
      expect(made.rejected).toEqual([])
      expect(made.fulfilled.reduce((sum, count) => sum + count, 0)).toBe(1)
      expect(await makeDocumentFiles(container)).toBe(0)
      const ready = events.mock.calls
        .flat()
        .filter((event) => (event as { name?: string }).name === "invoice.ready")
      expect(ready[0]).toMatchObject({ data: { id: before.id, order_id: orderId } })

      expect(await documents()).toMatchObject([{ id: before.id, ready: true }])
      const { url } = (await send(one, me.headers)).data
      const path = new URL(url).pathname
      const file = await api.get(path, { responseType: "arraybuffer" })
      expect(file.headers["content-type"]).toBe("application/pdf")
      expect(file.headers["cache-control"]).toBe("private, no-store")
      expect(Buffer.from(file.data).subarray(0, 5).toString()).toBe("%PDF-")

      // Somebody else, a visitor, a wrong id: the same answer as for something that doesn't exist
      const foreign = await bought(other)
      for (const [route, headers] of [
        [list, other.headers],
        [one, other.headers],
        [one, {}],
        [`${list}/inv_unknown`, me.headers],
        [`GET /store/orders/${foreign}/tax-documents/${before.id}`, other.headers],
      ] as [string, Headers][]) {
        const answer = await send(route, headers)
        expect([answer.status, answer.data]).toEqual([
          404,
          { type: "not_found", message: "Not found" },
        ])
      }
      // The link itself ends, and a changed one never opens
      const status = async (where: string) => (await send(`GET ${where}`)).status
      expect(await status(path.slice(0, -4) + "AAAA")).toBe(404)
      const now = Date.now()
      const clock = jest.spyOn(Date, "now").mockReturnValue(now + 11 * MINUTE)
      expect(await status(path)).toBe(404)
      clock.mockRestore()
      expect(await status(path)).toBe(200)

      // Staff
      const shown = (await send(`GET /admin/orders/${orderId}/tax-documents`, staff)).data
      expect(shown.documents).toMatchObject([{ id: before.id, ready: true }])
      const admin = `/admin/tax-documents/${before.id}/file`
      const lead = await api.get(admin, {
        headers: staff,
        maxRedirects: 0,
        validateStatus: () => true,
      })
      expect([lead.status, lead.headers.location]).toEqual([
        303,
        expect.stringContaining("/dev/private-files/"),
      ])
      for (const route of [
        admin,
        `/admin/orders/${orderId}/tax-documents`,
        "/admin/tax-documents?month=2026-12",
        "/admin/tax-documents/export?month=2026-12",
      ]) {
        expect((await send(`GET ${route}`)).status).toBe(401)
        expect((await send(`GET ${route}`, me.headers)).status).toBe(401)
      }
      expect((await send("GET /admin/tax-documents/inv_unknown/file", staff)).status).toBe(404)
    })

    it("when the storage doesn't answer: tried again, later and later, and the owner hears of it", async () => {
      const container = getContainer()
      const orderId = await bought()
      const folder = process.env.PRIVATE_FILES_DIR
      process.env.PRIVATE_FILES_DIR = "/dev/null/closed"
      try {
        for (let tries = 1; tries <= 5; tries += 1) {
          expect(await makeDocumentFiles(container)).toBe(0)
          // Not before its time
          expect(await makeDocumentFiles(container)).toBe(0)
          const [row] = await sql<{ tries: number; soon: boolean }>(
            "select tries, next_try_at < now() + interval '1 minute' as soon from tax_document_file",
          )
          expect(row).toEqual({ tries, soon: false })
          const told = alerts().mock.calls.filter(([alert]) =>
            String(alert.key).startsWith("tax-document:pdf:"),
          )
          expect(told).toHaveLength(tries < 5 ? 0 : 1)
          await sql("update tax_document_file set next_try_at = now()")
        }
      } finally {
        if (folder === undefined) delete process.env.PRIVATE_FILES_DIR
        else process.env.PRIVATE_FILES_DIR = folder
      }
      expect(await makeDocumentFiles(container)).toBe(1)
      const { invoice } = await documentsOf(container, orderId)
      expect(invoice).not.toBeNull()
    })

    it("AD-05, AD-10: the sheets of a month agree with each other and name nobody", async () => {
      const container = getContainer()
      const costly = await saveProduct(
        container,
        sheetProduct("SJ-NS-0902", { mrpPaise: 130_000_00, pricePaise: 120_000_00 }),
      )
      const [big = ""] = await variantIds(container, costly)
      const orders = [
        await bought({ email: newEmail() }, address(), [[shop().variantId, 2]]),
        await bought({ email: newEmail() }, JAIPUR()),
        await bought({ email: newEmail() }, JAIPUR(), [[big, 1]]),
      ]
      await cancel(orders[1] as string)
      const all = await Promise.all(orders.map((id) => documentsOf(container, id)))
      const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7)
      const read = async (sheet: string, when = month) => {
        const { status, data } = await send(
          `GET /admin/tax-documents/export?month=${when}&sheet=${sheet}`,
          staff,
        )
        expect(status).toBe(200)
        expect(data).not.toContain(MARKER)
        return (data as string)
          .replace(/^\uFEFF/, "")
          .trim()
          .split("\r\n")
          .map((line) => line.split(","))
      }
      const paise = (text = "") => Math.round(Number(text) * 100)
      const last = (rows: string[][]) => paise(rows.at(-1)?.at(-1))
      const sum = (values: (number | undefined)[]) =>
        values.reduce<number>((total, value) => total + (value ?? 0), 0)

      const invoices = await read("invoices")
      expect(invoices).toHaveLength(5)
      expect(invoices.map(([number]) => number).slice(1, 4)).toEqual(
        all.map(({ invoice }) => invoice?.number_text),
      )
      const sold = sum(all.map(({ invoice }) => invoice?.total_paise))
      expect(last(invoices)).toBe(sold)

      const notes = await read("credit-notes")
      const [note] = all[1]?.notes ?? []
      expect(notes[1]).toEqual(
        expect.arrayContaining([note?.number_text, all[1]?.invoice?.number_text, "cancelled"]),
      )
      expect(last(notes)).toBe(note?.total_paise)

      // What is left after the credit note, by state and by code
      const left = sold - (note?.total_paise ?? 0)
      const states = await read("sales-by-state-and-rate")
      expect(states.map((row) => row.slice(0, 3))).toEqual([
        ["Kind", "Place of supply", "Rate %"],
        ["Same state", "07-Delhi", "3"],
        ["Another state", "08-Rajasthan", "3"],
        ["Another state above 1 lakh", "08-Rajasthan", "3"],
        ["Sum", "", ""],
      ])
      expect(last(states)).toBe(left)
      expect(paise(states[2]?.at(-1))).toBe(0)
      const codes = await read("hsn-summary")
      expect(last(codes)).toBe(left)
      expect(codes[1]?.slice(0, 3)).toEqual(["7117", "3", "PCS"])

      const large = await read("large-sales-to-other-states")
      expect(large).toHaveLength(3)
      expect(large[1]?.[0]).toBe(all[2]?.invoice?.number_text)
      expect(await read("documents-issued")).toEqual([
        ["Document", "From", "To", "Count", "Cancelled", "Missing"],
        ["Invoice", invoices[1]?.[0], invoices[3]?.[0], "3", "0", "0"],
        ["Credit note", note?.number_text, note?.number_text, "1", "0", "0"],
      ])
      const refunds = await read("refunds")
      expect(refunds[1]).toContain(note?.number_text)
      expect(last(refunds)).toBe(note?.total_paise)
      expect(await read("invoices", "2026-01")).toHaveLength(2)

      const { data } = await send(`GET /admin/tax-documents?month=${month}&limit=2`, staff)
      expect(data).toMatchObject({
        count: 4,
        sums: { invoices: { count: 3, total_paise: sold }, credit_notes: { count: 1 } },
      })
      expect(data.documents).toHaveLength(2)
      expect(JSON.stringify(data)).not.toContain(MARKER)
      const zipped = await api.get(`/admin/tax-documents/export?month=${month}`, {
        headers: staff,
        responseType: "arraybuffer",
      })
      expect(zipped.headers["content-type"]).toBe("application/zip")
      const names = Buffer.from(zipped.data).toString("latin1")
      for (const name of SHEET_NAMES) expect(names).toContain(`shiva-jewel-${name}-${month}.csv`)
      for (const query of [`month=${month}&sheet=x`, "month=2026-13", "", `month=${month}&a=1`]) {
        const wrong = await send(`GET /admin/tax-documents/export?${query}`, staff)
        expect(wrong.status).toBe(400)
      }
    })

    it("AD-05: the accountant gets last month once, and only when the owner has switched it on", async () => {
      const container = getContainer()
      const mails: EmailMessage[] = []
      let works = true
      const sender = {
        send: async (mail: EmailMessage) => {
          if (!works) throw new Error("No answer")
          mails.push(mail)
          return { messageId: "1", accepted: 1, rejected: 0 }
        },
      }
      const at = (time: string) => sendMonthlyFiles(container, new Date(time), sender)
      expect(await at("2027-01-05T10:00:00Z")).toEqual([])
      const old = await getSetting(container, "invoice")
      const on = { ...old, send_monthly_files: true, accountant_email: "ca@example.com" }
      await saveSetting(container, "invoice", on, "test")

      // Still the 1st in India
      expect(await at("2027-01-01T18:29:00Z")).toEqual([])
      works = false
      expect(await at("2027-01-01T18:31:00Z")).toEqual([])
      works = true
      expect(await at("2027-01-01T18:40:00Z")).toEqual([])
      expect(await at("2027-01-01T20:31:00Z")).toEqual(["2026-12"])
      expect(await at("2027-01-20T10:00:00Z")).toEqual([])
      expect(mails).toHaveLength(1)
      expect(mails[0]).toMatchObject({ to: "ca@example.com" })
      expect(mails[0]?.attachments?.map(({ filename }) => filename)).toEqual(
        SHEET_NAMES.map((name) => `shiva-jewel-${name}-2026-12.csv`),
      )
      expect(await at("2027-02-02T10:00:00Z")).toEqual(["2027-01"])

      // The mail server refuses for a whole month: nothing is left out
      works = false
      expect(await at("2027-03-02T10:00:00Z")).toEqual([])
      works = true
      expect(await at("2027-04-02T10:00:00Z")).toEqual(["2027-02", "2027-03"])
      expect(await at("2027-04-03T10:00:00Z")).toEqual([])
    })
  },
})
