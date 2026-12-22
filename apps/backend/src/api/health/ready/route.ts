/**
 * GET /health/ready (Task 2A.5): is this backend ready to take orders? 200 with every check "ok", otherwise 503.
 * Used by the uptime monitor and the deploy step (Phase 2B). Medusa's own GET /health only says the process runs.
 *
 * Checks: the database answers; Redis answers; no migration script is waiting to run (Medusa's and ours).
 * Database table migrations are run by `medusa db:migrate` before every start (dev: docker-compose.dev.yml;
 * Phase 2B: the deploy step, which stops the deploy if one fails). The answer never contains error text, hosts or settings (CLAUDE.md rule 10);
 * failures are logged on the server instead.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { pendingMigrationScripts, readiness, redisPing } from "../../../lib/health"
import { scrubText } from "../../../lib/scrub"

const querySchema = z.object({}).strict()

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  if (!querySchema.safeParse(req.query).success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This route takes no query parameters.")
  }
  const container = req.scope
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

  const { result, errors } = await readiness({
    database: async () => {
      await pg.raw("select 1")
    },
    redis: () => redisPing(process.env.REDIS_URL ?? ""),
    migrations: async () => {
      const waiting = await pendingMigrationScripts(container)
      if (waiting.length > 0) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `${waiting.length} migration scripts have not run`,
        )
      }
    },
  })

  for (const [name, error] of Object.entries(errors)) {
    // Driver errors can name hosts, users or addresses: scrub before logging (rule 10)
    const message =
      error instanceof Error ? scrubText(error.message).slice(0, 300) : "unknown error"
    logger.warn(`Readiness check "${name}" failed: ${message}`)
  }
  res.setHeader("Cache-Control", "no-store")
  res.status(result.status === "ok" ? 200 : 503).json(result)
}
