/**
 * The bucket for private files on a developer's computer (Task 7.4; ADR 0037): PUT takes the file that a link was made for, GET shows it. With real
 * storage (FILE_STORAGE=s3) both answer 404, and the links lead to Cloudflare.
 */
import { createWriteStream } from "node:fs"
import { mkdir, readFile, rm } from "node:fs/promises"
import path from "node:path"
import { Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { pathOf, readPass } from "../../../../lib/private-files/local"
import { fileType } from "../../../../returns/file-types"

/** As the real bucket will do for the shop's own address */
function allowShop(req: MedusaRequest, res: MedusaResponse): void {
  const from = req.headers.origin
  const shops = `${process.env.STORE_CORS ?? ""},${process.env.ADMIN_CORS ?? ""}`.split(",")
  if (!from || !shops.includes(from)) return
  res.setHeader("Access-Control-Allow-Origin", from)
  res.setHeader("Access-Control-Allow-Methods", "PUT, GET")
  res.setHeader("Access-Control-Allow-Headers", "Content-Type")
}

export async function OPTIONS(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  allowShop(req, res)
  res.status(204).end()
}

export async function PUT(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  allowShop(req, res)
  const pass = readPass(String(req.params.token), "PUT", process.env)
  const { "content-type": type, "content-length": length } = req.headers
  if (!pass || type !== pass.type || Number(length) !== pass.size) {
    res.status(403).json({ type: "refused", message: "This link isn't for this file." })
    return
  }
  const target = pathOf(pass.key)
  await mkdir(path.dirname(target), { recursive: true })
  let size = 0
  const count = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length
      done(size > (pass.size ?? 0) ? new Error("Too long") : null, chunk)
    },
  })
  try {
    await pipeline(req, count, createWriteStream(target))
  } catch (error) {
    await rm(target, { force: true })
    throw error
  }
  res.status(200).end()
}

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  allowShop(req, res)
  const pass = readPass(String(req.params.token), "GET", process.env)
  const bytes = pass && (await readFile(pathOf(pass.key)).catch(() => null))
  if (!bytes) {
    res.status(404).json({ type: "not_found", message: "Not found" })
    return
  }
  // Only the shop itself writes PDFs. An upload is never one: fileType() doesn't know them
  const isPdf = bytes.subarray(0, 5).toString("latin1") === "%PDF-"
  res.setHeader(
    "Content-Type",
    isPdf ? "application/pdf" : (fileType(bytes) ?? "application/octet-stream"),
  )
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.end(bytes)
}
