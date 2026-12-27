import { readdirSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"

/**
 * Medusa keeps one list of finished migrations for all modules, with their names only. Of two with the same name the second one never runs, and nobody
 * is told (found in Task 8.1).
 */
it("rule 16: every migration has a name of its own", () => {
  const names = readdirSync(join(__dirname, "../../modules"), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((file) => file.isFile() && /^Migration\d+\.ts$/.test(file.name))
    .map(({ name }) => name)
  expect(names.length).toBeGreaterThan(10)
  expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([])
})
