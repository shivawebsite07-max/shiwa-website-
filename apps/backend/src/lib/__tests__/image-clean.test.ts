import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import { cleanImage, imageType, MAX_IMAGE_BYTES } from "../image-clean"

const SAMPLES = path.join(__dirname, "../../../../../catalogue/sample/images")
const sample = readFileSync(path.join(SAMPLES, readdirSync(SAMPLES)[0] as string))

const segment = (marker: number, body: string | Buffer) => {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1")
  const head = Buffer.from([0xff, marker, 0, 0])
  head.writeUInt16BE(data.length + 2, 2)
  return Buffer.concat([head, data])
}
/** EXIF with an orientation and a (fake) place, little endian like most phones write it. */
function exif(orientation: number): Buffer {
  const tiff = Buffer.alloc(26)
  tiff.write("II*\0", 0, "latin1")
  tiff.writeUInt32LE(8, 4)
  tiff.writeUInt16LE(1, 8)
  tiff.writeUInt16LE(0x0112, 10)
  tiff.writeUInt16LE(3, 12)
  tiff.writeUInt32LE(1, 14)
  tiff.writeUInt16LE(orientation, 18)
  return segment(
    0xe1,
    Buffer.concat([Buffer.from("Exif\0\0"), tiff, Buffer.from("GPS 28.61 N FakePhone")]),
  )
}
const withSegments = (...extra: Buffer[]) =>
  Buffer.concat([sample.subarray(0, 2), ...extra, sample.subarray(2)])

const chunk = (name: string, body: Buffer) => {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(body.length, 0)
  head.write(name, 4, "latin1")
  return Buffer.concat([head, body, Buffer.alloc(4)])
}
const png = (...extra: Buffer[]) =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.alloc(13)),
    ...extra,
    chunk("IDAT", Buffer.from("picture")),
    chunk("IEND", Buffer.alloc(0)),
  ])
const riffChunk = (name: string, body: Buffer) => {
  const head = Buffer.alloc(8)
  head.write(name, 0, "latin1")
  head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body, Buffer.alloc(body.length % 2)])
}
const webp = (...chunks: Buffer[]) => {
  const body = Buffer.concat([Buffer.from("WEBP"), ...chunks])
  const head = Buffer.from("RIFF\0\0\0\0", "latin1")
  head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body])
}

describe("cleanImage", () => {
  it("removes place, phone, captions and hidden pictures from a JPEG, and keeps the picture itself", () => {
    const original = cleanImage(sample).bytes
    const dirty = Buffer.concat([
      withSegments(
        exif(1),
        segment(0xe1, "http://ns.adobe.com/xap/1.0/\0<xmp>FakePhone</xmp>"),
        segment(0xed, "Photoshop 3.0 FakePhone"),
        segment(0xe2, "MPF\0FakePhone"),
        segment(0xfe, "FakePhone comment"),
      ),
      Buffer.from("second hidden picture FakePhone"),
    ])
    const { bytes, type } = cleanImage(dirty)
    expect(type).toBe("image/jpeg")
    expect(bytes.includes("FakePhone")).toBe(false)
    expect(bytes.equals(original)).toBe(true)
    // Cleaning twice changes nothing, so the same photo always has the same fingerprint
    expect(cleanImage(bytes).bytes.equals(bytes)).toBe(true)
  })

  it("keeps only the orientation, so sideways phone photos stay upright", () => {
    const { bytes } = cleanImage(withSegments(exif(6)))
    expect(bytes.includes("GPS")).toBe(false)
    expect(bytes.includes(Buffer.from([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6]))).toBe(true)
    expect(cleanImage(bytes).bytes.equals(bytes)).toBe(true)
  })

  it("keeps the colour profile and ignores broken camera data", () => {
    const icc = segment(0xe2, "ICC_PROFILE\0colours")
    const broken = segment(0xe1, "Exif\0\0II")
    const { bytes } = cleanImage(withSegments(icc, broken))
    expect(bytes.includes(icc)).toBe(true)
    expect(bytes.includes("Exif")).toBe(false)
  })

  it("removes text, dates and EXIF from a PNG", () => {
    const hidden = ["eXIf", "tEXt", "iTXt", "zTXt", "tIME"].map((n) =>
      chunk(n, Buffer.from("secret")),
    )
    expect(cleanImage(png(...hidden))).toEqual({ type: "image/png", bytes: png() })
  })

  it("removes EXIF and XMP from a WebP and corrects its flags and length", () => {
    const flags = (value: number) => Buffer.from([value, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    const picture = riffChunk("VP8 ", Buffer.from("odd"))
    const dirty = webp(
      riffChunk("VP8X", flags(0x2c)),
      picture,
      riffChunk("EXIF", Buffer.from("secret")),
      riffChunk("XMP ", Buffer.from("secret")),
    )
    expect(cleanImage(dirty)).toEqual({
      type: "image/webp",
      bytes: webp(riffChunk("VP8X", flags(0x20)), picture),
    })
  })

  it("refuses other files, whatever they are called, and anything over 10 MB", () => {
    expect(imageType(Buffer.from("GIF89a"))).toBeNull()
    expect(() => cleanImage(Buffer.from("<svg onload=alert(1)>"))).toThrow(
      "not a JPEG, PNG or WebP",
    )
    expect(() => cleanImage(Buffer.alloc(MAX_IMAGE_BYTES + 1))).toThrow("larger than 10 MB")
  })

  it.each([
    ["a JPEG cut off in the picture", () => sample.subarray(0, sample.length - 100)],
    ["a JPEG cut off in its header", () => sample.subarray(0, 30)],
    ["a JPEG without a picture", () => Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
    [
      "a JPEG with rubbish between segments",
      () => withSegments(Buffer.from([0xff, 0xfe, 0, 2, 1])),
    ],
    ["a PNG cut off", () => png().subarray(0, 40)],
    ["a WebP cut off", () => webp(riffChunk("VP8 ", Buffer.alloc(40))).subarray(0, 30)],
    [
      "a WebP with a wrong chunk length",
      () => {
        const file = webp(riffChunk("VP8 ", Buffer.alloc(4)))
        file.writeUInt32LE(999, 16)
        return file
      },
    ],
    ["a WebP without a picture", () => webp(riffChunk("ALPH", Buffer.alloc(4)))],
  ])("refuses %s", (_name, file) => {
    expect(() => cleanImage(file())).toThrow("damaged or incomplete")
  })
})
