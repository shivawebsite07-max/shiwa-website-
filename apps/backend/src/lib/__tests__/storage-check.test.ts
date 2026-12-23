import { describe, expect, it, vi } from "vitest"

import { checkStorage, type StorageFiles } from "../storage-check"

function fakeStorage(options: { saveError?: unknown; keepsFiles?: boolean } = {}) {
  const saved = new Map<string, Buffer>()
  const files = {
    createFiles: vi.fn(async (file: { filename: string; content: string }) => {
      if (options.saveError) throw options.saveError
      saved.set(file.filename, Buffer.from(file.content, "base64"))
      return { id: file.filename, url: `https://files.example.com/${file.filename}` }
    }),
    deleteFiles: vi.fn(async (ids: string[]) => {
      if (!options.keepsFiles) for (const id of ids) saved.delete(id)
    }),
    getAsBuffer: vi.fn(async (id: string) => {
      const content = saved.get(id)
      if (!content) throw new Error("not found")
      return content
    }),
  }
  const open = vi.fn(async (url: string) => {
    const content = saved.get(url.replace("https://files.example.com/", ""))
    return content ? new Response(new Uint8Array(content)) : new Response("", { status: 404 })
  })
  return { files: files as unknown as StorageFiles, open: open as unknown as typeof fetch, saved }
}

describe("checkStorage", () => {
  it("saves, opens and deletes a picture", async () => {
    const { files, open, saved } = fakeStorage()
    await expect(checkStorage(files, open)).resolves.toEqual({
      url: "https://files.example.com/storage-test/test.png",
    })
    expect(saved.size).toBe(0)
  })
  it.each([
    [{ name: "SignatureDoesNotMatch" }, "S3_SECRET_ACCESS_KEY is wrong"],
    [{ name: "InvalidArgument", Code: "InvalidArgument" }, "the two keys aren't swapped"],
    [{ name: "Error", Code: "NoSuchBucket" }, "S3_BUCKET doesn't exist"],
    [{ name: "Error", code: "ENOTFOUND" }, "S3_ENDPOINT can't be found"],
    [{ name: "Strange" }, "The storage answered: Strange."],
  ])("explains why saving failed: %j", async (saveError, text) => {
    const { files, open } = fakeStorage({ saveError })
    await expect(checkStorage(files, open)).rejects.toThrow(text)
  })
  it("reports a private bucket, and still deletes the picture", async () => {
    const { files, saved } = fakeStorage()
    const closed = async () => new Response("", { status: 401 })
    await expect(checkStorage(files, closed)).rejects.toThrow("visitors can't open it (answer 401)")
    expect(saved.size).toBe(0)
  })
  it("reports an address that opens something else", async () => {
    const { files } = fakeStorage()
    await expect(checkStorage(files, async () => new Response("hello"))).rejects.toThrow(
      "something else",
    )
  })
  it("reports an address that can't be reached", async () => {
    const { files } = fakeStorage()
    const offline = async () => {
      throw new TypeError("fetch failed")
    }
    await expect(checkStorage(files, offline)).rejects.toThrow("can't be reached")
  })
  it("notices a delete that silently failed", async () => {
    const { files, open } = fakeStorage({ keepsFiles: true })
    await expect(checkStorage(files, open)).rejects.toThrow("could not be deleted")
  })
})
