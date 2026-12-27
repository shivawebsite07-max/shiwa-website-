/** What may be sent as proof: photos and short videos (Task 7.4; RX-02, PRD §12). The type is read from the file itself, never from its name. */
import { imageType, MAX_IMAGE_BYTES } from "../lib/image-clean"

export const FILE_KINDS = ["photo", "video"] as const
export type FileKind = (typeof FILE_KINDS)[number]

export const FILE_TYPES = {
  "image/jpeg": "photo",
  "image/png": "photo",
  "image/webp": "photo",
  "video/mp4": "video",
  "video/quicktime": "video",
} as const satisfies Record<string, FileKind>
export type FileType = keyof typeof FILE_TYPES
export const FILE_TYPE_NAMES = Object.keys(FILE_TYPES) as [FileType, ...FileType[]]

/** A video of a minute or two from a phone */
export const MAX_BYTES: Record<FileKind, number> = {
  photo: MAX_IMAGE_BYTES,
  video: 100 * 1024 * 1024,
}

/**
 * MP4 and MOV begin with a box called "ftyp" that names its family. "qt  " is Apple's MOV; every other family that holds a video plays as MP4.
 * HEIC photos use the same box, so they must be told apart. Some old MOV files begin with another box.
 */
const PHOTO_FAMILIES = /^(heic|heix|hevc|heim|heis|hevm|hevs|mif1|msf1|avif|avis|crx )$/
function videoType(bytes: Buffer): FileType | null {
  if (bytes.length < 12) return null
  const box = bytes.toString("latin1", 4, 8)
  if (box === "ftyp") {
    const family = bytes.toString("latin1", 8, 12)
    if (PHOTO_FAMILIES.test(family)) return null
    return family === "qt  " ? "video/quicktime" : "video/mp4"
  }
  return ["moov", "mdat", "wide"].includes(box) ? "video/quicktime" : null
}

export const fileType = (firstBytes: Buffer): FileType | null =>
  imageType(firstBytes) ?? videoType(firstBytes)

/** Null: all right. Phones name MP4 and MOV differently from what is inside, so only photo or video must be the same. */
export function fileProblem(
  kind: FileKind,
  { size, bytes }: { size: number; bytes: Buffer },
): string | null {
  const type = fileType(bytes)
  if (!type || FILE_TYPES[type] !== kind) {
    return kind === "photo" ? "isn't a JPEG, PNG or WebP photo" : "isn't an MP4 or MOV video"
  }
  return size > MAX_BYTES[kind] ? `is larger than ${MAX_BYTES[kind] / 1024 / 1024} MB` : null
}
