#!/usr/bin/env node
// Local development commands (Task 1.3). Run through pnpm: `pnpm dev:up`, `pnpm dev:down`, `pnpm dev:reset`,
// `pnpm db:migrate`, `pnpm db:seed`, `pnpm logs [service]`, `pnpm email:test <address>`, `pnpm catalogue:import`, `pnpm catalogue:export`. Node only, so it works the same on Windows, macOS
// and Linux. Talks to Docker through `docker compose -f docker-compose.dev.yml`.
import { spawnSync } from "node:child_process"
import { request as httpRequest } from "node:http"
import { request as httpsRequest } from "node:https"
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { createInterface } from "node:readline/promises"
import { fileURLToPath } from "node:url"

import {
  findTunnelError,
  findTunnelUrl,
  GATE_EXPECTATIONS,
  gateProblems,
  webhookInstructions,
} from "./tunnel-lib.mjs"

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
  medusa(["exec", "./src/scripts/seed-catalogue.ts"])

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

/** Sends one test email with the settings in .env (Task 2A.3): `pnpm email:test you@example.com` */
function emailTest() {
  checkDocker()
  const to = process.argv[3]
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))
    fail("Give the address to send to, e.g. pnpm email:test you@example.com")
  medusa(["exec", "./src/scripts/send-test-email.ts", to])
}

function alertTest() {
  checkDocker()
  medusa(["exec", "./src/scripts/send-test-alert.ts"])
}

/** Saves, opens and deletes one small test picture in the photo storage: `pnpm storage:test` */
function storageTest() {
  checkDocker()
  medusa(["exec", "./src/scripts/test-storage.ts"])
}

/** Makes and reads one ₹1 order with the Razorpay test keys in .env (Task 6.2): `pnpm razorpay:check` */
function razorpayCheck() {
  checkDocker()
  medusa(["exec", "./src/scripts/check-razorpay.ts"])
}

/** Shows the last messages from Razorpay and what came out of them (Task 6.3): `pnpm razorpay:events` */
function razorpayEvents() {
  checkDocker()
  medusa(["exec", "./src/scripts/list-payment-events.ts"])
}

/** Compares the payments at Razorpay with our orders (Task 6.7): `pnpm razorpay:reconcile [hours | pay_…]` */
function razorpayReconcile() {
  checkDocker()
  medusa(["exec", "./src/scripts/reconcile-razorpay.ts", ...process.argv.slice(3)])
}

/** Only after a backup was brought back (src/invoicing/continue-numbers.ts) */
function invoicesContinue() {
  checkDocker()
  medusa(["exec", "./src/scripts/continue-invoice-numbers.ts", ...process.argv.slice(3)])
}

// ---- Catalogue (Task 3.3): `pnpm catalogue:import <sheet> <photos> [confirm] [publish]`, `pnpm catalogue:export <file>` ----

/** The backend container sees only the project folder, as /app. */
function containerPath(file) {
  const inside = relative(ROOT, resolve(process.env.INIT_CWD ?? process.cwd(), file))
  if (inside.startsWith("..") || isAbsolute(inside))
    fail(`Put ${file} inside the project folder first; the backend can't see other folders.`)
  return `/app/${inside.split(sep).join("/")}`
}

function catalogueImport() {
  const [sheet, photos, ...words] = process.argv.slice(3)
  if (!sheet || !photos)
    fail(
      "Usage: pnpm catalogue:import <sheet.csv> <photos.zip | photo folder | incoming> [confirm] [publish]\n" +
        "Without the word confirm it only checks and changes nothing.",
    )
  for (const file of [sheet, ...(photos === "incoming" ? [] : [photos])])
    if (!existsSync(resolve(process.env.INIT_CWD ?? process.cwd(), file)))
      fail(`${file} was not found.`)
  checkDocker()
  const source = photos === "incoming" ? photos : containerPath(photos)
  medusa(["exec", "./src/scripts/import-catalogue.ts", containerPath(sheet), source, ...words])
}

function pincodesImport() {
  const [file] = process.argv.slice(3)
  if (!file)
    fail("Usage: pnpm pincodes:import <pincode.csv>  (where to get it: docs/pincode-list.md)")
  if (!existsSync(resolve(process.env.INIT_CWD ?? process.cwd(), file)))
    fail(`${file} was not found.`)
  checkDocker()
  medusa(["exec", "./src/scripts/import-pincodes.ts", containerPath(file)])
}

function catalogueExport() {
  const file = process.argv[3]
  if (!file) fail("Usage: pnpm catalogue:export <file.csv>")
  checkDocker()
  medusa(["exec", "./src/scripts/export-catalogue.ts", containerPath(file)])
}

// ---- Webhook tunnel (Task 2A.4): `pnpm tunnel:up`, `pnpm tunnel:down`, `pnpm tunnel:check` ----

const TUNNEL = ["--profile", "tunnel"]
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One GET with the path sent exactly as written (no clean-up), so path tricks really reach the gate. */
function rawGet(baseUrl, path) {
  const url = new URL(baseUrl)
  const request = url.protocol === "https:" ? httpsRequest : httpRequest
  return new Promise((resolve) => {
    const req = request(
      { host: url.hostname, port: url.port || undefined, path, method: "GET", timeout: 15_000 },
      (res) => {
        res.resume()
        res.on("end", () => resolve(res.statusCode ?? 0))
      },
    )
    req.on("timeout", () => req.destroy(new Error("timeout")))
    req.on("error", () => resolve(0))
    req.end()
  })
}

async function checkGate(baseUrl) {
  const results = []
  for (const { path } of GATE_EXPECTATIONS)
    results.push({ path, status: await rawGet(baseUrl, path) })
  const problems = gateProblems(results)
  for (const { path, status } of results) console.log(`  ${status}  ${path}`)
  return problems
}

function cloudflaredLog() {
  const result = compose([...TUNNEL, "logs", "--no-color", "cloudflared"], {
    capture: true,
    allowFail: true,
  })
  return `${result.stdout ?? ""}${result.stderr ?? ""}`
}

function tunnelUrl() {
  return findTunnelUrl(cloudflaredLog())
}

async function tunnelUp() {
  checkDocker()
  const env = ensureEnvFile()
  if ((env.APP_ENV ?? "development") !== "development")
    fail("The tunnel is for development only (APP_ENV=development in .env).")
  console.log("Starting the webhook gate and the Cloudflare quick tunnel…")
  // Recreate cloudflared so each start gets a fresh address and old logs don't confuse the search
  compose([...TUNNEL, "up", "-d", "--wait", "hooks-gate"])
  compose([...TUNNEL, "up", "-d", "--force-recreate", "cloudflared"])
  let url = null
  let error = null
  for (let i = 0; i < 60 && !url && !error; i++) {
    await sleep(1000)
    const log = cloudflaredLog()
    url = findTunnelUrl(log)
    error = findTunnelError(log)
  }
  if (!url) {
    compose([...TUNNEL, "stop", "cloudflared"])
    fail(
      error
        ? `Cloudflare did not give a tunnel address:\n  ${error}\nCheck the internet connection and try again in a minute.`
        : "No tunnel address after 60 seconds. See `pnpm logs cloudflared`.",
    )
  }
  console.log("\nChecking the local gate (only /hooks/* may pass):")
  const problems = await checkGate("http://127.0.0.1:9080")
  if (problems.length > 0) {
    compose([...TUNNEL, "stop", "cloudflared"])
    fail(`The gate let something through, so the tunnel was stopped:\n  ${problems.join("\n  ")}`)
  }
  console.log(`\n✔ Tunnel is up.\n\n${webhookInstructions(url)}`)
}

function tunnelDown() {
  checkDocker()
  compose([...TUNNEL, "rm", "--stop", "--force", "cloudflared", "hooks-gate"])
  console.log("Tunnel stopped. Nothing on this computer is reachable from the internet now.")
}

async function tunnelCheck() {
  checkDocker()
  const targets = [["local gate", "http://127.0.0.1:9080"]]
  const url = tunnelUrl()
  if (url) targets.push(["public tunnel", url])
  let failed = false
  for (const [name, base] of targets) {
    console.log(`\n${name} (${base}):`)
    const problems = await checkGate(base)
    if (problems.length > 0) {
      failed = true
      console.error(`✖ ${problems.join("\n✖ ")}`)
    }
  }
  if (failed)
    fail(
      "The tunnel check failed. Run `pnpm tunnel:down` and look at infra/cloudflare/README-2A.md, part 5.",
    )
  console.log("\n✔ Only /hooks/* is reachable.")
}

function logs() {
  checkDocker()
  const services = process.argv.slice(3).filter((arg) => !arg.startsWith("-"))
  compose(["logs", "-f", "--tail", "100", ...services])
}

const commands = {
  up,
  down,
  reset,
  migrate,
  seed,
  logs,
  "email-test": emailTest,
  "alert-test": alertTest,
  "storage-test": storageTest,
  "razorpay-check": razorpayCheck,
  "razorpay-events": razorpayEvents,
  "razorpay-reconcile": razorpayReconcile,
  "invoices-continue": invoicesContinue,
  "catalogue-import": catalogueImport,
  "catalogue-export": catalogueExport,
  "pincodes-import": pincodesImport,
  "tunnel-up": tunnelUp,
  "tunnel-down": tunnelDown,
  "tunnel-check": tunnelCheck,
}
const name = process.argv[2]
const command = commands[name]
if (!command)
  fail(`Unknown command "${name ?? ""}". Use one of: ${Object.keys(commands).join(", ")}.`)
await command()
