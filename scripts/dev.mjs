#!/usr/bin/env node
// Local development commands (Task 1.3). Run through pnpm: `pnpm dev:up`, `pnpm dev:down`, `pnpm dev:reset`,
// `pnpm db:migrate`, `pnpm db:seed`, `pnpm logs [service]`. Node only, so it works the same on Windows, macOS
// and Linux. Talks to Docker through `docker compose -f docker-compose.dev.yml`.
import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { createInterface } from "node:readline/promises"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const COMPOSE_FILE = join(ROOT, "docker-compose.dev.yml")
// Optional, never committed: local changes such as a company proxy's certificate (see README)
const OVERRIDE_FILE = join(ROOT, "docker-compose.dev.override.yml")
const STOREFRONT_ENV = join(ROOT, "apps", "storefront", ".env.local")
const URLS = {
  storefront: "http://localhost:8000",
  admin: "http://localhost:9000/app",
  emails: "http://localhost:8025",
}

function fail(message) {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}

/** Reads KEY=value lines (no expansion), enough for our own .env file. */
function readEnvFile(path) {
  const values = {}
  if (!existsSync(path)) return values
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (match) values[match[1]] = match[2]
  }
  return values
}

function ensureEnvFile() {
  const env = join(ROOT, ".env")
  if (!existsSync(env)) {
    copyFileSync(join(ROOT, ".env.example"), env)
    console.log("Created .env from .env.example (fake local values).")
  }
  return { ...readEnvFile(env), ...process.env }
}

/** Containers run as your own user on Linux (so files they create are yours); uid 1000 elsewhere. */
function userIds() {
  const uid = typeof process.getuid === "function" ? process.getuid() : 0
  const gid = typeof process.getgid === "function" ? process.getgid() : 0
  return uid > 0
    ? { DEV_UID: String(uid), DEV_GID: String(gid) }
    : { DEV_UID: "1000", DEV_GID: "1000" }
}

function compose(args, { capture = false, allowFail = false } = {}) {
  const files = ["-f", COMPOSE_FILE, ...(existsSync(OVERRIDE_FILE) ? ["-f", OVERRIDE_FILE] : [])]
  const result = spawnSync("docker", ["compose", ...files, ...args], {
    cwd: ROOT,
    env: { ...process.env, ...userIds() },
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
  })
  if (result.error)
    fail(`Could not run Docker (${result.error.message}). Is Docker Desktop running?`)
  if (result.status !== 0 && !allowFail) {
    if (capture) process.stderr.write(result.stderr ?? "")
    fail(`docker compose ${args.join(" ")} failed (exit ${result.status}).`)
  }
  return result
}

function checkDocker() {
  const result = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
    encoding: "utf8",
  })
  if (result.status !== 0) fail("Docker is not running. Start Docker Desktop and try again.")
}

function psql(env, sql) {
  const result = compose(
    [
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      env.POSTGRES_USER ?? "medusa",
      "-d",
      env.POSTGRES_DB ?? "medusa",
      "-tAc",
      sql,
    ],
    { capture: true },
  )
  return result.stdout.trim()
}

function medusa(args, options) {
  return compose(["exec", "-T", "medusa", "pnpm", "exec", "medusa", ...args], options)
}

async function up() {
  checkDocker()
  ensureEnvFile()
  console.log(
    "Starting Postgres, Redis, Mailpit and the backend (the first run installs packages; it can take a few minutes)…",
  )
  compose(["up", "-d", "--build", "--wait", "postgres", "redis", "mailpit", "medusa"])
  await seed()
  console.log("Starting the storefront…")
  compose(["up", "-d", "--wait", "storefront"])
  console.log(
    `\n✔ Ready.\n  Storefront: ${URLS.storefront}\n  Admin:      ${URLS.admin}\n  Emails:     ${URLS.emails}`,
  )
}

function down() {
  checkDocker()
  compose(["down"])
}

async function reset() {
  checkDocker()
  if (!process.argv.includes("--yes")) {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await rl.question(
      "This deletes the local database, Redis data, uploaded files and installed packages in Docker.\nType 'yes' to continue: ",
    )
    rl.close()
    if (answer.trim().toLowerCase() !== "yes") {
      console.log("Nothing deleted.")
      return
    }
  }
  compose(["down", "--volumes", "--remove-orphans"])
  console.log("Local Docker data deleted. Run `pnpm dev:up` to start fresh.")
}

function migrate() {
  checkDocker()
  medusa(["db:migrate"])
}

async function seed() {
  checkDocker()
  const env = ensureEnvFile()
  console.log("Seeding base data (safe to repeat)…")
  medusa(["exec", "./src/scripts/seed-base.ts"])

  const email = env.DEV_ADMIN_EMAIL ?? "admin@example.com"
  const password = env.DEV_ADMIN_PASSWORD ?? "devpassword123"
  if (!/^[^\s'@]+@[^\s'@]+$/.test(email))
    fail("DEV_ADMIN_EMAIL in .env is not a valid email address.")
  const exists = psql(
    env,
    `select count(*) from "user" where email = '${email}' and deleted_at is null`,
  )
  if (exists === "0") {
    medusa(["user", "-e", email, "-p", password])
    console.log(`Created the local admin login ${email} (password in .env).`)
  } else {
    console.log(`Local admin login ${email} already exists.`)
  }

  const key = psql(
    env,
    "select token from api_key where type = 'publishable' and title = 'Website storefront' and revoked_at is null limit 1",
  )
  if (!/^pk_[A-Za-z0-9]+$/.test(key))
    fail("Could not find the storefront's publishable key after seeding.")
  const current = readEnvFile(STOREFRONT_ENV)
  if (current.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY !== key) {
    writeFileSync(
      STOREFRONT_ENV,
      [
        "# Written by `pnpm db:seed` for local dev. Not committed (gitignored).",
        `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=${key}`,
        "NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:9000",
        "NEXT_PUBLIC_DEFAULT_REGION=in",
        "NEXT_PUBLIC_BASE_URL=http://localhost:8000",
        "NEXT_TELEMETRY_DISABLED=1",
        "",
      ].join("\n"),
    )
    console.log("Wrote the storefront's publishable key to apps/storefront/.env.local.")
    // A running storefront only reads the key at start
    const running = compose(["ps", "--status", "running", "-q", "storefront"], { capture: true })
    if (running.stdout.trim()) compose(["restart", "storefront"])
  }
}

function logs() {
  checkDocker()
  const services = process.argv.slice(3).filter((arg) => !arg.startsWith("-"))
  compose(["logs", "-f", "--tail", "100", ...services])
}

const commands = { up, down, reset, migrate, seed, logs }
const name = process.argv[2]
const command = commands[name]
if (!command)
  fail(`Unknown command "${name ?? ""}". Use one of: ${Object.keys(commands).join(", ")}.`)
await command()
