/**
 * Checks product photos and removes hidden data (Task 3.3): place, phone model, dates, captions. The picture itself
 * is copied byte for byte, never re-compressed or resized, because the shop's photos have watermarks and resizing
 * is Cloudflare's job. Pure functions; the real type is read from the file's first bytes, never from its name.
 */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

export type ImageType = "image/jpeg" | "image/png" | "image/webp"
export type CleanImage = { bytes: Buffer; type: ImageType }

export class ImageError extends Error {}

const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function imageType(bytes: Buffer): ImageType | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg"
  }
  if (bytes.subarray(0, 8).equals(PNG_START)) return "image/png"
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
    return "image/webp"
  }
  return null
}

export function cleanImage(bytes: Buffer): CleanImage {
  if (bytes.length > MAX_IMAGE_BYTES) throw new ImageError("is larger than 10 MB")
  const type = imageType(bytes)
  if (!type) throw new ImageError("is not a JPEG, PNG or WebP photo")
  const clean = { "image/jpeg": cleanJpeg, "image/png": cleanPng, "image/webp": cleanWebp }[type]
  try {
    return { type, bytes: clean(bytes) }
  } catch (error) {
    if (error instanceof ImageError) throw error
    // Reading past the end of a cut-off file
    throw damaged()
  }
}

const damaged = () => new ImageError("is damaged or incomplete")

// ---- JPEG: a list of segments, each "FF marker length data", then picture data ----

const SOS = 0xda
const EOI = 0xd9

function cleanJpeg(bytes: Buffer): Buffer {
  const kept: Buffer[] = []
  let orientation = 1
  let sawPicture = false
  let at = 2
  for (;;) {
    if (bytes.readUInt8(at) !== 0xff) throw damaged()
    // Extra FF bytes before a marker are allowed as padding
    while (bytes.readUInt8(at + 1) === 0xff) at++
    const marker = bytes.readUInt8(at + 1)
    if (marker === EOI) break
    const end = at + 2 + bytes.readUInt16BE(at + 2)
    if (end > bytes.length) throw damaged()
    const segment = bytes.subarray(at, end)
    if (marker === 0xe1 && segment.toString("latin1", 4, 10) === "Exif\0\0") {
      orientation = exifOrientation(segment.subarray(10))
    }
    if (keepJpegSegment(marker, segment)) kept.push(segment)
    at = end
    if (marker === SOS) {
      sawPicture = true
      const start = at
      // Picture data runs until the next marker that isn't an escaped FF 00 or a restart mark (D0-D7)
      for (;;) {
        at = bytes.indexOf(0xff, at)
        if (at < 0 || at + 1 >= bytes.length) throw damaged()
        const next = bytes.readUInt8(at + 1)
        if (next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break
        at += next === 0xff ? 1 : 2
      }
      kept.push(bytes.subarray(start, at))
    }
  }
  if (!sawPicture) throw damaged()
  // Anything after the end mark (some phones hide a second picture or a video there) is dropped
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...(orientation > 1 ? [orientationSegment(orientation)] : []),
    ...kept,
    Buffer.from([0xff, EOI]),
  ])
}

function keepJpegSegment(marker: number, segment: Buffer): boolean {
  if (marker === 0xfe) return false // comment
  if (marker < 0xe0 || marker > 0xef) return true // the picture's own tables
  if (marker === 0xe0) return segment.toString("latin1", 4, 9) === "JFIF\0"
  if (marker === 0xe2) return segment.toString("latin1", 4, 15) === "ICC_PROFILE" // colours
  return marker === 0xee // Adobe colour transform; without it some photos turn green
}

/** Which way up the camera was held (1 = upright). Kept, or sideways phone photos would show sideways. */
function exifOrientation(tiff: Buffer): number {
  try {
    const little = tiff.toString("latin1", 0, 2) === "II"
    const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at))
    const start = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4)
    const count = u16(start)
    for (let i = 0; i < count; i++) {
      const entry = start + 2 + i * 12
      if (u16(entry) === 0x0112) {
        const value = u16(entry + 8)
        return value >= 1 && value <= 8 ? value : 1
      }
    }
  } catch {
    // Broken camera data is not a reason to refuse a good picture
  }
  return 1
}

/** The smallest EXIF block that holds only the orientation. */
function orientationSegment(orientation: number): Buffer {
  const tiff = Buffer.alloc(26)
  tiff.write("MM\0*", 0, "latin1")
  tiff.writeUInt32BE(8, 4)
  tiff.writeUInt16BE(1, 8)
  tiff.writeUInt16BE(0x0112, 10)
  tiff.writeUInt16BE(3, 12)
  tiff.writeUInt32BE(1, 14)
  tiff.writeUInt16BE(orientation, 18)
  const head = Buffer.from([0xff, 0xe1, 0, 0])
  const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff])
  head.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([head, body])
}

// ---- PNG: "length name data checksum" chunks ----

const PNG_HIDDEN = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"])

function cleanPng(bytes: Buffer): Buffer {
  const kept = [bytes.subarray(0, 8)]
  let at = 8
  for (;;) {
    const end = at + 12 + bytes.readUInt32BE(at)
    if (end > bytes.length) throw damaged()
    const name = bytes.toString("latin1", at + 4, at + 8)
    if (!PNG_HIDDEN.has(name)) kept.push(bytes.subarray(at, end))
    if (name === "IEND") return Buffer.concat(kept)
    at = end
  }
}

// ---- WebP: a RIFF file of "name length data" chunks, padded to even lengths ----

function cleanWebp(bytes: Buffer): Buffer {
  const total = 8 + bytes.readUInt32LE(4)
  if (total > bytes.length) throw damaged()
  const kept: Buffer[] = []
  let sawPicture = false
  let at = 12
  while (at + 8 <= total) {
    const name = bytes.toString("latin1", at, at + 4)
    const length = bytes.readUInt32LE(at + 4)
    const end = at + 8 + length + (length % 2)
    if (end > total) throw damaged()
    if (name !== "EXIF" && name !== "XMP ") {
      const chunk = Buffer.from(bytes.subarray(at, end))
      // Clear the "has EXIF" and "has XMP" flags
      if (name === "VP8X") chunk.writeUInt8(chunk.readUInt8(8) & ~0x0c, 8)
      kept.push(chunk)
    }
    if (name === "VP8 " || name === "VP8L" || name === "ANMF") sawPicture = true
    at = end
  }
  if (!sawPicture) throw damaged()
  const body = Buffer.concat(kept)
  const head = Buffer.from(bytes.subarray(0, 12))
  head.writeUInt32LE(body.length + 4, 4)
  return Buffer.concat([head, body])
}
