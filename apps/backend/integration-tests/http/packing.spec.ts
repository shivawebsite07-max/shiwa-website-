/// <reference types="jest" />
/** The packing record and the photos of parcels and returns (Task 7.4; AD-19, RX-02; PRD §11, §12 "Uploads"; docs/adr/0037). */
import { mkdir, rmdir } from "node:fs/promises"

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { letterId } from "../../src/lib/letter-id"
import { privateFiles } from "../../src/lib/private-files"
import { pathOf } from "../../src/lib/private-files/local"
import { inTransaction } from "../../src/lib/db"
import { NotRecorded, OrderOpsService } from "../../src/orders/order-ops"
import { forgetOldFiles, forgetUnusedFiles } from "../../src/returns/files"
import { moveTo } from "../helpers/orders"
import { HIDDEN, photo, returnTools, statusOf, video } from "../helpers/returns"
import { adminHeaders, refusal } from "../helpers/shop"
import { shopVisitors, type Headers } from "../helpers/visitors"

jest.setTimeout(180 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const visitors = shopVisitors(api, getContainer)
    const { send, sql, alerts, shop, logIn } = visitors
    let staff: Headers
    beforeEach(async () => {
      staff = (await adminHeaders(getContainer())).headers
    })
    const { paid, staffPhoto, upload, cleaned, packedLines } = returnTools(
      visitors,
      getContainer,
      () => staff,
    )
    const pack = (orderId: string, body: object, who = staff) =>
      send(`POST /admin/order-ops/${orderId}/packing`, who, body)
    const photos = async (orderId: string) => [
      await staffPhoto(orderId, "packing"),
      await staffPhoto(orderId, "packing"),
    ]
    const piecesOf = async (orderId: string, tags: string[]) => {
      const lines = await packedLines(orderId)
      const ids = lines.flatMap(({ id, quantity }) => Array<string>(quantity).fill(id))
      return ids.map((order_line_id, i) => ({
        order_line_id,
        tag_number: tags[i],
        weight_dg: 512,
      }))
    }

    it("AD-19: an order is packed only with tag, weight and photos of every piece; a mistake can be corrected until it is sent", async () => {
      const container = getContainer()
      const id = await paid()
      // Neither the code nor the database lets it go without
      const without = inTransaction(container, (tx) =>
        OrderOpsService.transition(tx, id, "packed", { actor: { type: "user", id: "test" } }),
      )
      await expect(without).rejects.toBeInstanceOf(NotRecorded)
      const past = sql(
        "update order_ops set status = 'packed', actor_type = 'system' where order_id = ?",
        [id],
      )
      expect(await refusal(past)).toContain("needs its packing record first")

      const pieces = await piecesOf(id, ["SJ 104-233"])
      const files = await photos(id)
      const refused = async (body: object) => {
        const { status, data } = await pack(id, body)
        expect(status).toBeGreaterThanOrEqual(400)
        expect(status).toBeLessThan(500)
        return data.message as string
      }
      expect(await refused({ pieces, files: [files[0]] })).toContain("at least two photos")
      expect(await refused({ pieces: [{ ...pieces[0], tag_number: "??" }], files })).toBeTruthy()
      expect(await refused({ pieces: [{ ...pieces[0], order_line_id: "x" }], files })).toContain(
        "Every piece",
      )
      expect(await refused({ pieces: [...pieces, ...pieces], files })).toContain("Every piece")
      expect(await refused({ pieces, files: [files[0], letterId("proof")] })).toContain(
        "isn't known",
      )
      expect(await statusOf(container, id)).toBe("paid")
      expect((await pack(id, { pieces, files }, {})).status).toBe(401)

      const done = await pack(id, { pieces, files })
      expect([done.status, done.data.message]).toEqual([200, undefined])
      expect(done.data.packing).toMatchObject({
        status: "packed",
        packed_by: expect.stringMatching(/^user_/),
        pieces: [{ tag_number: "SJ104233", weight_dg: 512 }],
        files: [
          { kind: "photo", status: "sent", url: null },
          { kind: "photo", status: "sent", url: null },
        ],
      })
      // Corrected, with the photos that are there already
      const again = await pack(id, { pieces: await piecesOf(id, ["SJ104234"]) })
      expect(again.data.packing).toMatchObject({ pieces: [{ tag_number: "SJ104234" }] })

      // The same tag never goes on a second piece, whoever writes it
      const other = await paid()
      const twice = await pack(other, {
        pieces: await piecesOf(other, ["sj104234"]),
        files: await photos(other),
      })
      expect([twice.status, twice.data.message]).toEqual([
        400,
        expect.stringContaining("Tag SJ104234 is on another piece"),
      ])

      await moveTo(container, id, ["shipped"])
      expect((await pack(id, { pieces })).data.message).toContain("is shipped")
      const later = sql("update packed_piece set weight_dg = 1 where order_id = ?", [id])
      expect(await refusal(later)).toContain("can not be changed")
      expect(await refusal(sql("delete from packing_record where order_id = ?", [id]))).toBeTruthy()
    })

    it("AD-19: above the set amount a video too, and every single piece has its own tag", async () => {
      const id = await paid({}, [[shop().variantId, 2]])
      const files = await photos(id)
      const same = await pack(id, { pieces: await piecesOf(id, ["SJ1001", "SJ1001"]), files })
      expect(same.data.message).toContain("same tag number")
      const pieces = await piecesOf(id, ["SJ1001", "SJ1002"])
      expect((await pack(id, { pieces, files })).data.message).toContain("video of the packing")
      const film = await staffPhoto(id, "packing", { bytes: video(), type: "video/mp4" })
      const done = await pack(id, { pieces, files: [...files, film] })
      expect([done.status, done.data.packing?.pieces.length]).toEqual([200, 2])
    })

    it("photos: straight to the private storage, checked twice, cleaned, and shown only with a link that ends", async () => {
      const person = await logIn()
      const id = await paid(person)
      const files = await photos(id)
      await pack(id, { pieces: await piecesOf(id, ["SJ2001"]), files })
      const shown = async () =>
        (await send(`GET /admin/order-ops/${id}/packing`, staff)).data.packing.files
      expect(await shown()).toMatchObject([{ url: null }, { url: null }])
      expect(await cleaned()).toBe(2)
      expect(await cleaned()).toBe(0)
      const [first] = await shown()
      expect(first).toMatchObject({ status: "ready", url: expect.any(String) })
      const seen = await fetch(first.url.replace(/^https?:\/\/[^/]+/, await base()))
      const bytes = Buffer.from(await seen.arrayBuffer())
      expect([seen.status, seen.headers.get("content-type")]).toEqual([200, "image/jpeg"])
      // The place and the phone's name are gone
      expect(photo().toString("latin1")).toContain(HIDDEN)
      expect(bytes.toString("latin1")).not.toContain(HIDDEN)
      expect(await privateFiles().look(`in/${files[0]}`)).toBeNull()

      // What isn't what it says
      const asStaff = (body: object) =>
        upload(`/admin/order-ops/${id}/files`, staff, { purpose: "packing", ...body })
      for (const [body, problem] of [
        [{ type: "image/heic" }, "type"],
        [{ type: "application/pdf" }, "type"],
        [{ size: 0 }, "size"],
        [{ size: 11 * 1024 * 1024 }, "larger than 10 MB"],
        [{ type: "video/mp4", size: 101 * 1024 * 1024 }, "size"],
      ] as const) {
        const { status, message } = await asStaff(body)
        expect([status, message]).toEqual([400, expect.stringContaining(problem)])
      }
      // The link takes only the file it was made for
      expect((await asStaff({ size: 5 })).sent).toBe(403)
      const page = await asStaff({ bytes: Buffer.from("<script>alert(1)</script> long enough") })
      expect([page.status, page.sent]).toEqual([201, 200])
      const pieces = await piecesOf(id, ["SJ2001"])
      const refused = await pack(id, { pieces, files: [page.id] })
      expect(refused.data.message).toContain("isn't a JPEG, PNG or WebP photo")
      // Not one of the customer, of another order, or that was used before
      expect((await pack(id, { pieces, files: [files[0]] })).status).toBe(400)
      const elsewhere = await staffPhoto(await paid(), "packing")
      expect((await pack(id, { pieces, files: [elsewhere] })).status).toBe(400)
      // The customer's own route isn't open yet: nothing was delivered
      const early = await upload(`/store/orders/${id}/return-files`, person.headers)
      expect(early.status).toBe(409)
      expect((await upload(`/store/orders/${id}/return-files`, {})).status).toBe(404)
    })

    it("a file that is changed after it was handed in is refused; unused and old ones are deleted", async () => {
      const id = await paid()
      const files = await photos(id)
      await pack(id, { pieces: await piecesOf(id, ["SJ3001"]), files })
      await privateFiles().write(`in/${files[0]}`, Buffer.from("<html>"), "image/jpeg")
      expect(await cleaned()).toBe(1)
      const states = () =>
        sql("select status, problem from proof_file where order_id = ? order by id", [id])
      expect(await states()).toEqual(
        expect.arrayContaining([
          { status: "refused", problem: "isn't a JPEG, PNG or WebP photo" },
          { status: "ready", problem: null },
        ]),
      )
      // The storage doesn't answer: tried again later, and after some tries the owner hears of it
      const extra = await staffPhoto(id, "packing")
      await pack(id, { pieces: await piecesOf(id, ["SJ3001"]), files: [extra] })
      await sql("update proof_file set tries = 5 where id = ?", [extra])
      const inTheWay = pathOf(`proof/${extra}`)
      await mkdir(inTheWay)
      expect(await cleaned()).toBe(0)
      await rmdir(inTheWay)
      expect(alerts()).toHaveBeenCalledWith(expect.objectContaining({ key: `proof:${extra}` }))

      const unused = await staffPhoto(id, "packing")
      const count = (work: typeof forgetUnusedFiles) =>
        work((text, values) => sql(text, values as string[]))
      expect(await count(forgetUnusedFiles)).toBe(0)
      await sql("update proof_file set next_try_at = now() - interval '1 second' where id = ?", [
        unused,
      ])
      expect(await count(forgetUnusedFiles)).toBe(1)
      expect(await privateFiles().look(`in/${unused}`)).toBeNull()

      // Six months after the order's last step
      await moveTo(getContainer(), id, ["shipped", "out_for_delivery", "delivered", "closed"])
      expect(await count(forgetOldFiles)).toBe(0)
      await sql(
        "update order_ops set updated_at = now() - interval '7 months' where order_id = ?",
        [id],
      )
      expect(await count(forgetOldFiles)).toBe(3)
      expect(await privateFiles().look(`proof/${files[1]}`)).toBeNull()
    })

    const base = async () => {
      const { url } = privateFiles().uploadLink("in/x", { type: "image/jpeg", size: 1 })
      const { port } = new URL(
        (api as unknown as { defaults: { baseURL: string } }).defaults.baseURL,
      )
      return `http://localhost:${port || new URL(url).port}`
    }
  },
})
