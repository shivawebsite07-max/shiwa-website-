import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/** The backend can't import TypeScript from packages/shared, so it keeps copies (docs/adr/0006, 0007, 0016). */
describe("copies of packages/shared", () => {
  it.each(["scrub.ts", "catalogue.ts", "phone.ts", "address.ts"])(
    "src/lib/%s is identical to the shared one (change the shared one, then copy it here)",
    (file) => {
      const read = (relative: string) =>
        readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8")
      expect(read(`../${file}`)).toBe(read(`../../../../../packages/shared/src/${file}`))
    },
  )
})
