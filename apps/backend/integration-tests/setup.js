const { MetadataStorage } = require("@medusajs/framework/mikro-orm/core")

MetadataStorage.clear()

// Medusa integration tests (official runner, Jest; docs/adr/0004). They need Postgres and Redis from
// `pnpm dev:up`. The runner creates its own throwaway database for each test file and drops it afterwards.
// Fake, local-only values; CI sets its own.
const defaults = {
  // Must be "localhost": @medusajs/test-utils 2.25.1 turns on SSL for any other host name
  DB_HOST: "localhost",
  DB_PORT: "5432",
  DB_USERNAME: "medusa",
  DB_PASSWORD: "devpassword",
  // Redis database 1, so tests never touch the dev data in database 0
  REDIS_URL: "redis://127.0.0.1:6379/1",
  STORE_CORS: "http://localhost:8000",
  ADMIN_CORS: "http://localhost:9000",
  AUTH_CORS: "http://localhost:9000",
  JWT_SECRET: "test-only-jwt",
  COOKIE_SECRET: "test-only-cookie",
  DATA_ENCRYPTION_KEY: "test-only-data",
  // medusa-config requires a DATABASE_URL; the runner replaces it with its own test database
  DATABASE_URL: "postgres://medusa:devpassword@127.0.0.1:5432/medusa_test",
  MEDUSA_DISABLE_TELEMETRY: "true",
}
for (const [name, value] of Object.entries(defaults)) {
  process.env[name] ??= value
}

// The shop's clock stands still in tests: a test that wants a job calls it. Otherwise the job of every minute does its work in the middle
// of a test about it, whenever a full minute passes (GitHub, 24 Dec 2026: webhooks.spec.ts at 23:50:00).
const { JobLoader } = require("@medusajs/framework/jobs")
JobLoader.prototype.load = async () => {}
