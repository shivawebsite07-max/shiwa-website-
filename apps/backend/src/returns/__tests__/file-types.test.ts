import { describe, expect, it } from "vitest"

import { fileProblem, fileType, MAX_BYTES } from "../file-types"

const box = (name: string, family = "") =>
  Buffer.concat([
    Buffer.from([0, 0, 0, 32]),
    Buffer.from(`${name}${family}`, "latin1"),
    Buffer.alloc(20),
  ])
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(30)])

describe("what a file really is", () => {
  it.each([
    ["image/jpeg", jpeg],
    ["video/mp4", box("ftyp", "isom")],
    ["video/mp4", box("ftyp", "mp42")],
    ["video/quicktime", box("ftyp", "qt  ")],
    ["video/quicktime", box("moov")],
    [null, box("ftyp", "heic")],
    [null, Buffer.from("<html><script>alert(1)</script></html>")],
    [null, Buffer.from("MZ")],
    [null, Buffer.alloc(0)],
  ])("%s", (type, bytes) => expect(fileType(bytes)).toBe(type))

  it("a photo is a photo, and nothing is too large", () => {
    expect(fileProblem("photo", { size: 10, bytes: jpeg })).toBeNull()
    expect(fileProblem("video", { size: 10, bytes: jpeg })).toMatch(/isn't an MP4/)
    expect(fileProblem("photo", { size: 10, bytes: box("ftyp", "isom") })).toMatch(/isn't a JPEG/)
    expect(fileProblem("photo", { size: MAX_BYTES.photo + 1, bytes: jpeg })).toMatch(/10 MB/)
    const video = box("ftyp", "isom")
    expect(fileProblem("video", { size: MAX_BYTES.video + 1, bytes: video })).toMatch(/100 MB/)
  })
})
