import { crc32 } from "node:zlib"

/** A file for a ZIP. It is read only when its turn comes, so at most one is in memory */
export type ZipEntry = { name: string; read: () => Promise<Buffer> | Buffer }

/** A classic ZIP can't be larger than 4 GB */
const MOST_BYTES = 0xffffffff

/**
 * A ZIP, piece by piece (Task 7.5). Nothing is compressed: photos and videos are already, and so no extra package is needed. Names must be plain
 * letters. Format: PKWARE's APPNOTE, sections 4.3.7, 4.3.12 and 4.3.16.
 */
export async function* zip(
  entries: Iterable<ZipEntry> | AsyncIterable<ZipEntry>,
): AsyncGenerator<Buffer> {
  const directory: Buffer[] = []
  let offset = 0
  for await (const { name, read } of entries) {
    if (!/^[\w./-]{1,100}$/.test(name)) throw new Error(`"${name}" can't be a name in a ZIP`)
    const bytes = await read()
    const title = Buffer.from(name, "ascii")
    if (offset + bytes.length + 100 > MOST_BYTES) throw new Error("The ZIP would be too large")
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    // 1 January 1980, the earliest day of the format: the true times are in the page inside
    local.writeUInt16LE(0x21, 12)
    local.writeUInt32LE(crc32(bytes), 14)
    local.writeUInt32LE(bytes.length, 18)
    local.writeUInt32LE(bytes.length, 22)
    local.writeUInt16LE(title.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    // From "version needed" to the length of the name, both headers are the same
    local.copy(central, 6, 4, 30)
    central.writeUInt32LE(offset, 42)
    directory.push(central, title)
    offset += local.length + title.length + bytes.length
    yield Buffer.concat([local, title])
    if (bytes.length > 0) yield bytes
  }
  const list = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(directory.length / 2, 8)
  end.writeUInt16LE(directory.length / 2, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(offset, 16)
  yield Buffer.concat([list, end])
}
