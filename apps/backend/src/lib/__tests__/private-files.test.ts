import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { documentFiles, privateFiles, s3Files } from "../private-files"
import { pathOf, readPass } from "../private-files/local"
import { signedUrl } from "../private-files/sign"

const ACCESS = {
  endpoint: "https://account.r2.example",
  bucket: "private",
  region: "auto",
  accessKeyId: "fake-key",
  secretAccessKey: "fake-secret",
}

describe("signedUrl", () => {
  it("gives the signature of the example in Amazon's documentation", () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html. The keys are Amazon's published examples
    const url = signedUrl(
      {
        endpoint: "https://examplebucket.s3.amazonaws.com",
        bucket: "",
        region: "us-east-1",
        accessKeyId: ["AKIAIOSF", "ODNN7EXAMPLE"].join(""),
        secretAccessKey: ["wJalrXUtnFEMI", "K7MDENG", "bPxRfiCYEXAMPLEKEY"].join("/"),
      },
      {
        method: "GET",
        key: "test.txt",
        seconds: 86_400,
        now: new Date("2013-05-24T00:00:00Z"),
      },
    )
    expect(new URL(url).searchParams.get("X-Amz-Signature")).toBe(
      "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    )
  })

  it("an upload link is for one key, type and length", () => {
    const { url, headers } = s3Files(ACCESS).uploadLink("returns/a", {
      type: "image/jpeg",
      size: 1234,
    })
    const { searchParams, pathname } = new URL(url)
    expect(pathname).toBe("/private/returns/a")
    expect(searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host")
    expect(headers).toEqual({ "content-type": "image/jpeg" })
    expect(url).not.toContain("fake-secret")
  })
})

describe("s3Files", () => {
  afterEach(() => vi.unstubAllGlobals())
  const answer = (...answers: Response[]) => {
    const calls: { url: URL; init: RequestInit }[] = []
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), init })
      return answers.shift()
    })
    return calls
  }
  it("looks at the size and the first bytes only", async () => {
    const headers = { "content-range": "bytes 0-2/5000" }
    const calls = answer(
      new Response("abc", { status: 206, headers }),
      new Response(null, { status: 404 }),
    )
    const files = s3Files(ACCESS)
    expect(await files.look("a")).toEqual({ size: 5000, bytes: Buffer.from("abc") })
    expect(calls[0]?.init.headers).toEqual({ range: "bytes=0-63" })
    expect(await files.look("b")).toBeNull()
  })
  it("copies inside the storage, and says when it fails without showing the link", async () => {
    const calls = answer(new Response(null, { status: 200 }), new Response("no", { status: 403 }))
    const files = s3Files(ACCESS)
    await files.copy("in/a b", "a", "video/mp4")
    expect(calls[0]?.url.pathname).toBe("/private/a")
    expect(calls[0]?.init.headers).toMatchObject({ "x-amz-copy-source": "/private/in/a%20b" })
    await expect(files.remove("a")).rejects.toThrow(/^The storage answered 403 to DELETE$/)
  })
  it("never uses the public bucket", () => {
    const env = { FILE_STORAGE: "s3", S3_BUCKET: "photos", S3_UPLOADS_BUCKET: "photos" }
    expect(() => privateFiles(env)).toThrow("another bucket")
    expect(() => privateFiles({ FILE_STORAGE: "s3" })).toThrow("S3_UPLOADS_BUCKET")
    // Invoices stay for 72 months, photos don't
    const documents = { ...env, S3_DOCUMENTS_BUCKET: "photos" }
    expect(() => documentFiles({ ...documents, S3_UPLOADS_BUCKET: "uploads" })).toThrow("public")
    expect(() => documentFiles(documents)).toThrow("S3_UPLOADS_BUCKET")
    expect(() => documentFiles({ FILE_STORAGE: "s3" })).toThrow("S3_DOCUMENTS_BUCKET")
  })
  it("OP-03: writes a file with its name, and notices when the bucket isn't there", async () => {
    const calls = answer(new Response(null, { status: 200 }), new Response(null, { status: 404 }))
    const files = s3Files(ACCESS)
    await files.write("a", Buffer.from("%PDF-"), "application/pdf", "Shiva-Jewel-SJ-1.pdf")
    expect(calls[0]?.init).toMatchObject({
      method: "PUT",
      headers: {
        "content-type": "application/pdf",
        "content-disposition": 'inline; filename="Shiva-Jewel-SJ-1.pdf"',
      },
    })
    await expect(files.write("a", Buffer.from(""), "application/pdf")).rejects.toThrow()
  })
})

describe("the folder on a developer's computer", () => {
  let dir = ""
  const env = () => ({ PRIVATE_FILES_DIR: dir, COOKIE_SECRET: "test" })
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "private-files-"))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it("behaves like the bucket", async () => {
    const files = privateFiles(env())
    expect(await files.look("in/a")).toBeNull()
    await files.write("in/a", Buffer.alloc(100, 7), "image/png")
    await files.copy("in/a", "a", "image/png")
    expect(await files.look("a")).toEqual({ size: 100, bytes: Buffer.alloc(64, 7) })
    await files.remove("in/a")
    await files.remove("in/a")
    expect(await files.look("in/a")).toBeNull()
    expect(await files.read("a")).toHaveLength(100)
  })
  it("links are for one use and can't be changed; a key never leaves the folder", () => {
    const files = privateFiles(env())
    const token =
      files.uploadLink("in/a", { type: "image/png", size: 5 }).url.split("/").pop() ?? ""
    expect(readPass(token, "PUT", env())).toMatchObject({ key: "in/a", size: 5 })
    expect(readPass(token, "GET", env())).toBeNull()
    expect(readPass(`${token}x`, "PUT", env())).toBeNull()
    expect(readPass(token, "PUT", { ...env(), FILE_STORAGE: "s3" })).toBeNull()
    for (const key of ["../a", "/a", "a/../../b", "a//b", ""]) {
      expect(() => pathOf(key, env())).toThrow()
    }
  })
})
