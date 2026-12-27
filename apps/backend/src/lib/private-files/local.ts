/**
 * The bucket of a developer's computer and of the tests: a folder, and links to /dev/private-files with a sealed key in them
 * (src/api/dev/private-files). Never used with FILE_STORAGE=s3.
 */
import { copyFile, mkdir, open, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"

import { z } from "@medusajs/framework/zod"

import { EnvError, optionalEnv, requireEnv, type Env } from "../env"
import { seal, unseal } from "../seal"
import { HEAD_BYTES, UPLOAD_SECONDS, VIEW_SECONDS, type PrivateFiles } from "./index"

const PURPOSE = "private-file-link"
const passSchema = z.strictObject({
  key: z.string(),
  method: z.enum(["GET", "PUT"]),
  type: z.string().nullable(),
  size: z.number().nullable(),
  until: z.number(),
})
export type Pass = z.output<typeof passSchema>

/** Null for a link that was changed, is over, or is for something else */
export function readPass(token: string, method: Pass["method"], env: Env): Pass | null {
  if (optionalEnv(env, "FILE_STORAGE", "local") !== "local") return null
  try {
    const pass = passSchema.parse(unseal(token, "link", requireEnv(env, "COOKIE_SECRET"), PURPOSE))
    return pass.method === method && pass.until > Date.now() ? pass : null
  } catch (error) {
    if (error instanceof EnvError) throw error
    return null
  }
}

const folder = (env: Env) => path.resolve(optionalEnv(env, "PRIVATE_FILES_DIR", "private-files"))
/** Keys are made by us, but a path must never leave the folder */
export function pathOf(key: string, env: Env = process.env): string {
  if (!/^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/i.test(key)) throw new Error("Not a key of a private file")
  return path.join(folder(env), ...key.split("/"))
}

export function localFiles(env: Env): PrivateFiles {
  const base = optionalEnv(env, "MEDUSA_BACKEND_URL", "http://localhost:9000")
  const link = (pass: Omit<Pass, "until">, seconds: number) => {
    const value = { ...pass, until: Date.now() + seconds * 1000 }
    return `${base}/dev/private-files/${seal(value, "link", requireEnv(env, "COOKIE_SECRET"), PURPOSE)}`
  }
  const at = (key: string) => pathOf(key, env)
  const place = async (key: string) => {
    await mkdir(path.dirname(at(key)), { recursive: true })
    return at(key)
  }
  return {
    uploadLink: (key, { type, size }) => ({
      url: link({ key, method: "PUT", type, size }, UPLOAD_SECONDS),
      method: "PUT",
      headers: { "content-type": type },
      expires_in: UPLOAD_SECONDS,
    }),
    viewLink: (key) => link({ key, method: "GET", type: null, size: null }, VIEW_SECONDS),
    async look(key) {
      const file = await open(at(key)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null
        throw error
      })
      if (!file) return null
      try {
        const { size } = await file.stat()
        const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
        return { size, bytes: buffer.subarray(0, bytesRead) }
      } finally {
        await file.close()
      }
    },
    read: (key) => readFile(at(key)),
    write: async (key, bytes) => writeFile(await place(key), bytes),
    copy: async (from, to) => copyFile(at(from), await place(to)),
    remove: (key) => rm(at(key), { force: true }),
  }
}
