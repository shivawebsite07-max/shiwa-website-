/**
 * Readiness checks for GET /health/ready (Task 2A.5, PRD §19 "Monitoring and alerts", Appendix B).
 *
 * GET /health is Medusa's own (2.25.1, `medusa start`/`develop`): it answers "OK" while the process runs.
 * GET /health/ready also checks that the database and Redis answer and that migrations ran. The answer says
 * only "ok" or "fail" per check: no error text, hosts, versions or settings, so nothing secret can leak.
 */

import { connect as netConnect, type Socket } from "node:net"
import { dirname, join } from "node:path"
import { connect as tlsConnect } from "node:tls"

import { MigrationScriptsMigrator } from "@medusajs/framework/migrations"
import type { MedusaContainer } from "@medusajs/framework/types"
import { dynamicImport, isFileSkipped } from "@medusajs/framework/utils"

export type CheckName = "database" | "redis" | "migrations"
export type CheckResult = "ok" | "fail"
export type Readiness = {
  status: "ok" | "fail"
  checks: Record<CheckName, CheckResult>
}

export type Check = () => Promise<void>

/** Runs every check at the same time, each with its own time limit. A check passes if it resolves in time. */
export async function readiness(
  checks: Record<CheckName, Check>,
  timeoutMs = 3000,
): Promise<{ result: Readiness; errors: Partial<Record<CheckName, unknown>> }> {
  const errors: Partial<Record<CheckName, unknown>> = {}
  const names = Object.keys(checks) as CheckName[]
  const outcomes = await Promise.all(
    names.map(async (name) => {
      let timer: NodeJS.Timeout | undefined
      try {
        await Promise.race([
          checks[name](),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${name} check timed out`)), timeoutMs)
          }),
        ])
        return [name, "ok"] as const
      } catch (error) {
        errors[name] = error
        return [name, "fail"] as const
      } finally {
        clearTimeout(timer)
      }
    }),
  )
  const result = Object.fromEntries(outcomes) as Record<CheckName, CheckResult>
  const status = Object.values(result).every((value) => value === "ok") ? "ok" : "fail"
  return { result: { status, checks: result }, errors }
}

/**
 * Sends PING to Redis over a fresh connection and expects PONG (RESP protocol). Works with redis:// and
 * rediss:// (TLS) URLs, with or without a password. Uses Node's own sockets: no extra package.
 */
export function redisPing(redisUrl: string, timeoutMs = 2000): Promise<void> {
  const url = new URL(redisUrl)
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") {
    return Promise.reject(new Error("REDIS_URL must start with redis:// or rediss://"))
  }
  const port = Number(url.port || 6379)
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const user = decodeURIComponent(url.username)
  const password = decodeURIComponent(url.password)

  const commands: string[][] = []
  if (password) commands.push(user ? ["AUTH", user, password] : ["AUTH", password])
  commands.push(["PING"])
  const payload = commands
    .map(
      (parts) =>
        `*${parts.length}\r\n${parts.map((p) => `$${Buffer.byteLength(p)}\r\n${p}\r\n`).join("")}`,
    )
    .join("")

  return new Promise((resolve, reject) => {
    const socket: Socket =
      url.protocol === "rediss:"
        ? tlsConnect({ host, port, servername: host })
        : netConnect({ host, port })
    let buffer = ""
    const finish = (error?: Error) => {
      socket.destroy()
      if (error) reject(error)
      else resolve()
    }
    socket.setTimeout(timeoutMs, () => finish(new Error("Redis did not answer in time")))
    socket.on("error", (error) => finish(error))
    socket.on(url.protocol === "rediss:" ? "secureConnect" : "connect", () => socket.write(payload))
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8")
      const lines = buffer.split("\r\n").filter((line) => line !== "")
      if (lines.some((line) => line.startsWith("-"))) {
        finish(new Error("Redis refused the command"))
        return
      }
      if (lines.length >= commands.length) {
        const last = lines[commands.length - 1]
        if (last === "+PONG") finish()
        else finish(new Error("Unexpected answer from Redis"))
      }
    })
  })
}

/** Folders holding migration scripts: Medusa's own and this project's (src/ in dev, the built copy in production). */
export function migrationScriptFolders(cwd = process.cwd()): string[] {
  return [
    join(dirname(require.resolve("@medusajs/medusa")), "migration-scripts"),
    join(cwd, "src", "migration-scripts"),
  ]
}

/**
 * Migration scripts that have not finished yet. Like `medusa db:migrate`, scripts that are switched off (for
 * example behind a feature flag) don't count.
 */
export async function pendingMigrationScripts(container: MedusaContainer): Promise<string[]> {
  const migrator = new MigrationScriptsMigrator({ container })
  const pending = await migrator.getPendingMigrations(migrationScriptFolders())
  const waiting: string[] = []
  for (const script of pending) {
    if (!isFileSkipped(await dynamicImport(script))) waiting.push(script)
  }
  return waiting
}
