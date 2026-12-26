import { existsSync } from "node:fs"
import path from "node:path"
import { defineConfig, devices } from "@playwright/test"

/**
 * End-to-end tests against a running shop (`pnpm dev:up` first, or E2E_BASE_URL for another one).
 * Two projects: a mid-range Android phone (most of our shoppers) and a desktop browser.
 * Traces are off (they slow every run); turn on for one failing test with `--trace on`.
 */
// The shop's own settings: which backend, and its public key. What is set already wins.
const settings = path.join(__dirname, ".env.local")
if (existsSync(settings)) process.loadEnvFile(settings)

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  // How long a page may take to show something. A check that is right at once doesn't wait
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8000",
    trace: "off",
    // Only for machines with a browser installed outside Playwright (set the env variable there)
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
})
