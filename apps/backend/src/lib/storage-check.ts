/**
 * Proves that the photo storage works: saves one tiny picture, opens it the way a visitor's browser would,
 * deletes it, and checks that it is really gone. Medusa's S3 provider only logs a failed delete, so the last
 * step matters. Messages never contain keys.
 */
import type { IFileModuleService } from "@medusajs/framework/types"

export type StorageFiles = Pick<IFileModuleService, "createFiles" | "deleteFiles" | "getAsBuffer">

/** A 1 x 1 pixel PNG. */
const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

export class StorageCheckError extends Error {
  override name = "StorageCheckError"
}

const HINTS: Record<string, string> = {
  InvalidAccessKeyId: "S3_ACCESS_KEY_ID is wrong.",
  // R2 says this when a key has the wrong length
  InvalidArgument:
    "The storage refused a value. Check that the two keys aren't swapped: S3_ACCESS_KEY_ID has 32 characters, S3_SECRET_ACCESS_KEY has 64.",
  SignatureDoesNotMatch: "S3_SECRET_ACCESS_KEY is wrong.",
  Unauthorized: "The key was not accepted: check S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.",
  AccessDenied: "The key may not write to this bucket: it needs Object Read & Write on S3_BUCKET.",
  NoSuchBucket: "S3_BUCKET doesn't exist in this account.",
  ENOTFOUND: "S3_ENDPOINT can't be found: check the account id in it.",
}

function reason(error: unknown): string {
  const { name = "", code = "", Code = "" } = (error ?? {}) as Record<string, string | undefined>
  const known = [name, code, Code].find((key) => HINTS[key])
  return known
    ? (HINTS[known] as string)
    : `The storage answered: ${Code || code || name || "error"}.`
}

/** Returns the public address the picture had. Throws StorageCheckError with a plain explanation. */
export async function checkStorage(
  files: StorageFiles,
  open: typeof fetch = fetch,
): Promise<{ url: string }> {
  const file = await files
    .createFiles({
      filename: "storage-test/test.png",
      mimeType: "image/png",
      content: PICTURE.toString("base64"),
      access: "public",
    })
    .catch((error: unknown) => {
      throw new StorageCheckError(`Saving a picture failed. ${reason(error)}`)
    })

  let problem: string | null = null
  try {
    const answer = await open(file.url, { signal: AbortSignal.timeout(15_000) })
    if (!answer.ok) {
      problem = `The picture was saved, but visitors can't open it (answer ${answer.status}). Turn on the bucket's public address and put that address in S3_FILE_URL.`
    } else if (!Buffer.from(await answer.arrayBuffer()).equals(PICTURE)) {
      problem = "S3_FILE_URL opens something else than the saved picture."
    }
  } catch {
    problem = "The picture was saved, but the address in S3_FILE_URL can't be reached."
  }

  await files.deleteFiles([file.id]).catch(() => undefined) // the next check notices
  const left = await files.getAsBuffer(file.id).then(
    () => true,
    () => false,
  )
  if (left) {
    problem = [problem, `The test picture could not be deleted (${file.id}).`]
      .filter(Boolean)
      .join(" ")
  }
  if (problem) throw new StorageCheckError(problem)
  return { url: file.url }
}
