/// <reference types="jest" />
// GET /health/ready and GET /hooks/ping against a real backend, Postgres and Redis (Tasks 2A.4 and 2A.5).
import { MigrationScriptsMigrator } from "@medusajs/framework/migrations"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { migrationScriptFolders, pendingMigrationScripts } from "../../src/lib/health"

jest.setTimeout(120 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    it("GET /health/ready fails while migration scripts wait, and is ok once they ran", async () => {
      // Medusa's test runner creates the tables but never runs migration scripts: a real "not ready" case
      const container = getContainer()
      const before = await api.get("/health/ready", { validateStatus: () => true })
      expect(before.status).toBe(503)
      expect(before.data).toEqual({
        status: "fail",
        checks: { database: "ok", redis: "ok", migrations: "fail" },
      })

      const migrator = new MigrationScriptsMigrator({ container })
      await migrator.ensureMigrationsTable()
      await migrator.run(migrationScriptFolders())
      expect(await pendingMigrationScripts(container)).toEqual([])

      const after = await api.get("/health/ready")
      expect(after.status).toBe(200)
      expect(after.data).toEqual({
        status: "ok",
        checks: { database: "ok", redis: "ok", migrations: "ok" },
      })
      expect(after.headers["cache-control"]).toBe("no-store")
    })

    it("GET /hooks/ping answers without reading or changing anything", async () => {
      const response = await api.get("/hooks/ping")
      expect(response.status).toBe(200)
      expect(response.data).toMatchObject({ ok: true, service: "shiva-jewel-backend" })
      expect(Number.isNaN(Date.parse(response.data.time))).toBe(false)
    })

    it.each(["/hooks/ping?debug=1", "/health/ready?verbose=true"])(
      "%s rejects unknown query parameters (rule 8)",
      async (path) => {
        const response = await api.get(path, { validateStatus: () => true })
        expect(response.status).toBe(400)
      },
    )
  },
})
