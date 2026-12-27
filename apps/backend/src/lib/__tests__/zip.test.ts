/** The ZIP of the evidence pack (Task 7.5; docs/adr/0038). Another program reads it, not our own code. */
import { fromBuffer, type Entry } from "yauzl"
import { describe, expect, it } from "vitest"

import { zip, type ZipEntry } from "../zip"

const collect = async (entries: ZipEntry[]): Promise<Buffer> => {
  const parts: Buffer[] = []
  for await (const part of zip(entries)) parts.push(part)
  return Buffer.concat(parts)
}
const list = (bytes: Buffer): Promise<{ name: string; size: number; crc: number }[]> =>
  new Promise((done, fail) => {
    const found: { name: string; size: number; crc: number }[] = []
    fromBuffer(bytes, { lazyEntries: false }, (error, file) => {
      if (error || !file) return fail(error)
      file.on("entry", (entry: Entry) =>
        found.push({ name: entry.fileName, size: entry.uncompressedSize, crc: entry.crc32 }),
      )
      file.on("error", fail)
      file.on("end", () => done(found))
    })
  })

describe("a ZIP", () => {
  it("is read by other programs, also with nothing or an empty file in it", async () => {
    expect(await list(await collect([]))).toEqual([])
    const bytes = await collect([
      { name: "order.html", read: () => Buffer.from("123456789") },
      { name: "parcel/photo-1.jpg", read: async () => Buffer.alloc(0) },
    ])
    expect(await list(bytes)).toEqual([
      // The check value that every description of CRC-32 names
      { name: "order.html", size: 9, crc: 0xcbf43926 },
      { name: "parcel/photo-1.jpg", size: 0, crc: 0 },
    ])
  })
  it("reads a file only when its turn comes", async () => {
    const read: string[] = []
    const entry = (name: string): ZipEntry => ({
      name,
      read: () => {
        read.push(name)
        return Buffer.from(name)
      },
    })
    const parts = zip([entry("a"), entry("b")])
    await parts.next()
    expect(read).toEqual(["a"])
  })
  it("refuses names that would need more than plain letters", async () => {
    await expect(collect([{ name: "फोटो.jpg", read: () => Buffer.alloc(1) }])).rejects.toThrow()
  })
})
