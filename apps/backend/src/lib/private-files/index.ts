/**
 * Files that only the shop and one customer may see: photos and videos of parcels and returns (Task 7.4; PRD §12 "Uploads"; ADR 0037). They go
 * straight from the phone to storage and never through our server. In their own bucket, which has no public address: every look needs a link that
 * ends after a few minutes. On a developer's computer a folder plays the part of the bucket.
 */
import { optionalEnv, requireEnv, type Env } from "../env"
import { localFiles } from "./local"
import { signedUrl, type S3Access } from "./sign"

export type FileHead = { size: number; bytes: Buffer }
export type PrivateFiles = {
  /** A link that takes exactly this file, once or more, until it ends. The browser must send these headers */
  uploadLink(
    key: string,
    file: { type: string; size: number },
  ): { url: string; method: "PUT"; headers: Record<string, string>; expires_in: number }
  /** For an <img> or <video>, for a few minutes */
  viewLink(key: string): string
  /** Its size and first bytes. Null: there is no such file */
  look(key: string): Promise<FileHead | null>
  read(key: string): Promise<Buffer>
  /** `name`: what the browser calls it when somebody saves it */
  write(key: string, bytes: Buffer, type: string, name?: string): Promise<void>
  copy(from: string, to: string, type: string): Promise<void>
  /** Also when it is gone already */
  remove(key: string): Promise<void>
}

export const UPLOAD_SECONDS = 15 * 60
export const VIEW_SECONDS = 10 * 60
/** Enough to know every type (src/returns/file-types.ts) */
export const HEAD_BYTES = 64

/** Photos and videos of parcels and returns, which end after some months */
export const privateFiles = (env: Env = process.env): PrivateFiles =>
  bucketOf("S3_UPLOADS_BUCKET", env)

/** Invoices and credit notes (Task 8.2; ADR 0041). In a bucket of their own: nothing in it is deleted by itself for 72 months */
export function documentFiles(env: Env = process.env): PrivateFiles {
  if (env.S3_DOCUMENTS_BUCKET && env.S3_DOCUMENTS_BUCKET === env.S3_UPLOADS_BUCKET) {
    throw new Error("S3_DOCUMENTS_BUCKET must be another bucket than S3_UPLOADS_BUCKET.")
  }
  return bucketOf("S3_DOCUMENTS_BUCKET", env)
}

function bucketOf(name: "S3_UPLOADS_BUCKET" | "S3_DOCUMENTS_BUCKET", env: Env): PrivateFiles {
  if (optionalEnv(env, "FILE_STORAGE", "local") !== "s3") return localFiles(env)
  const bucket = requireEnv(env, name)
  if (bucket === env.S3_BUCKET) {
    throw new Error(`${name} must be another bucket than S3_BUCKET: that one is public.`)
  }
  return s3Files({
    bucket,
    endpoint: requireEnv(env, "S3_ENDPOINT"),
    region: optionalEnv(env, "S3_REGION", "auto"),
    accessKeyId: requireEnv(env, "S3_ACCESS_KEY_ID"),
    secretAccessKey: requireEnv(env, "S3_SECRET_ACCESS_KEY"),
  })
}

export function s3Files(access: S3Access): PrivateFiles {
  const ask = async (
    method: "GET" | "PUT" | "DELETE",
    key: string,
    { signed = {}, sent = {}, body }: Ask = {},
  ) => {
    const url = signedUrl(access, { method, key, headers: signed, seconds: 300 })
    const answer = await fetch(url, {
      method,
      headers: { ...signed, ...sent },
      ...(body ? { body: new Uint8Array(body) } : {}),
      signal: AbortSignal.timeout(60_000),
    })
    if (answer.ok || answer.status === 404) return answer
    await answer.body?.cancel()
    // Never the address: it opens the file
    throw new Error(`The storage answered ${answer.status} to ${method}`)
  }
  const found = (answer: Response): Response => {
    if (answer.status === 404) throw new Error("The storage doesn't have this file")
    return answer
  }
  return {
    uploadLink: (key, { type, size }) => {
      const headers = { "content-type": type }
      const signed = { ...headers, "content-length": String(size) }
      const url = signedUrl(access, {
        method: "PUT",
        key,
        headers: signed,
        seconds: UPLOAD_SECONDS,
      })
      // Browsers set the length themselves and don't let a page do it
      return { url, method: "PUT", headers, expires_in: UPLOAD_SECONDS }
    },
    viewLink: (key) => signedUrl(access, { method: "GET", key, seconds: VIEW_SECONDS }),
    async look(key) {
      const answer = await ask("GET", key, { sent: { range: `bytes=0-${HEAD_BYTES - 1}` } })
      if (answer.status === 404) return null
      const bytes = Buffer.from(await answer.arrayBuffer())
      // "bytes 0-63/300000". A small file may come whole, without this header
      const total = answer.headers.get("content-range")?.split("/")[1]
      return { size: total ? Number(total) : bytes.length, bytes }
    },
    read: async (key) => Buffer.from(await found(await ask("GET", key)).arrayBuffer()),
    async write(key, body, type, name) {
      const signed = {
        "content-type": type,
        ...(name ? { "content-disposition": `inline; filename="${name}"` } : {}),
      }
      found(await ask("PUT", key, { signed, body }))
    },
    async copy(from, to, type) {
      const source = `/${access.bucket}/${from.split("/").map(encodeURIComponent).join("/")}`
      const signed = {
        "x-amz-copy-source": source,
        "x-amz-metadata-directive": "REPLACE",
        "content-type": type,
      }
      found(await ask("PUT", to, { signed }))
    },
    async remove(key) {
      await ask("DELETE", key)
    },
  }
}
type Ask = { signed?: Record<string, string>; sent?: Record<string, string>; body?: Buffer }
