/**
 * Signed links for S3 storage (AWS Signature Version 4, in the address), as R2's documentation describes them:
 * https://developers.cloudflare.com/r2/api/s3/presigned-urls/. Written here because Medusa's provider can only sign for its own, public bucket.
 * Every header that is signed must be sent exactly like that, so a link for a JPEG of 300 KB takes nothing else.
 */
import { createHash, createHmac } from "node:crypto"

export type S3Access = {
  endpoint: string
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}
export type Wanted = {
  method: "GET" | "PUT" | "DELETE"
  key: string
  headers?: Record<string, string>
  seconds: number
  now?: Date
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")
const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest()
/** Stricter than encodeURIComponent, as the signature needs it */
const encoded = (text: string) =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`,
  )

export function signedUrl(
  { endpoint, bucket, region, accessKeyId, secretAccessKey }: S3Access,
  { method, key, headers = {}, seconds, now = new Date() }: Wanted,
): string {
  const at = now.toISOString().replace(/[-:]|\.\d{3}/g, "")
  const scope = `${at.slice(0, 8)}/${region}/s3/aws4_request`
  const url = new URL(endpoint)
  const path = [...(bucket ? [bucket] : []), ...key.split("/")].map(encoded).join("/")
  const signed = Object.entries({ ...headers, host: url.host })
    .map(([name, value]) => [name.toLowerCase(), value.trim()] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1))
  const names = signed.map(([name]) => name).join(";")
  const query = Object.entries({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${scope}`,
    "X-Amz-Date": at,
    "X-Amz-Expires": String(seconds),
    "X-Amz-SignedHeaders": names,
  })
    .map(([name, value]) => `${encoded(name)}=${encoded(value)}`)
    .join("&")
  const request = [
    method,
    `/${path}`,
    query,
    ...signed.map(([name, value]) => `${name}:${value}`),
    "",
    names,
    "UNSIGNED-PAYLOAD",
  ].join("\n")
  const text = ["AWS4-HMAC-SHA256", at, scope, sha256(request)].join("\n")
  const secret = scope
    .split("/")
    .reduce<string | Buffer>((before, part) => hmac(before, part), `AWS4${secretAccessKey}`)
  const signature = createHmac("sha256", secret).update(text).digest("hex")
  return `${url.origin}/${path}?${query}&X-Amz-Signature=${signature}`
}
