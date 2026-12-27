import { logger } from "@medusajs/framework/logger"
import { defineConfig, loadEnv } from "@medusajs/framework/utils"

import { assertLoginSettings } from "./src/auth/config"
import {
  booleanEnv,
  fileStorage,
  optionalEnv,
  requireEnv,
  workerMode,
  secretEnv,
} from "./src/lib/env"
import { assertNoLiveKeys, assertNoTestPage, assertRealStorage } from "./src/lib/live-key-guard"
import { assertPaymentSettings } from "./src/lib/razorpay"
import { safeLogger } from "./src/lib/safe-logger"
import { assertMessageSettings } from "./src/lib/whatsapp/config"

loadEnv(process.env.NODE_ENV || "development", process.cwd())

const env = process.env
// Refuses to start a development or staging backend that has live payment keys (Task 2A.4, rule 11).
assertNoLiveKeys(env)
assertNoTestPage(env)
assertRealStorage(env)
// Refuses to start with half or wrong Razorpay keys, and the live shop without live ones (Task 6.2).
assertPaymentSettings(env)
// Refuses to start the live shop while emails or WhatsApp messages go to the test inbox (Task 4.1).
assertMessageSettings(env)
// PANs are encrypted with this key (Task 5.4, ADR 0021). If it is lost, they can never be read again.
secretEnv(env, "DATA_ENCRYPTION_KEY")
// Refuses to start the live shop without a real Turnstile key and visitors' real addresses (Task 4.2).
assertLoginSettings(env)
const redisUrl = requireEnv(env, "REDIS_URL")
const files = fileStorage(env)
const mode = workerMode(env)

// Checked against the 2.25.1 package docs (node_modules/@medusajs/<module>/AGENTS.md) and the
// Medusa deployment guide: Redis for events, workflows, locking and caching. See ADR 0002.
module.exports = defineConfig({
  // No customer's data in the log, whoever writes the line (rule 10, ADR 0006)
  logger: safeLogger(logger),
  projectConfig: {
    databaseUrl: requireEnv(env, "DATABASE_URL"),
    redisUrl, // sessions
    workerMode: mode,
    http: {
      storeCors: requireEnv(env, "STORE_CORS"),
      adminCors: requireEnv(env, "ADMIN_CORS"),
      authCors: requireEnv(env, "AUTH_CORS"),
      jwtSecret: secretEnv(env, "JWT_SECRET"),
      cookieSecret: secretEnv(env, "COOKIE_SECRET"),
      // Staff log in with a password. Customers never use Medusa's /auth routes: see src/auth (ADR 0014).
      authMethodsPerActor: { user: ["emailpass"], customer: [] },
    },
  },
  admin: {
    // The worker process never serves the admin (PRD §8: server and worker can be split later).
    disable: mode === "worker" || booleanEnv(env, "ADMIN_DISABLED", false),
    backendUrl: optionalEnv(env, "MEDUSA_BACKEND_URL", "http://localhost:9000"),
  },
  plugins: [
    // No calls to Medusa's announcement service from our admin.
    { resolve: "@medusajs/cloud", options: { disabled: true } },
  ],
  modules: [
    { resolve: "./src/modules/jewellery" },
    { resolve: "./src/modules/redirects" },
    { resolve: "./src/modules/catalogue" },
    { resolve: "./src/modules/messages" },
    { resolve: "./src/modules/logins" },
    { resolve: "./src/modules/shop-settings" },
    { resolve: "./src/modules/privacy" },
    { resolve: "./src/modules/pincodes" },
    { resolve: "./src/modules/order-checks" },
    { resolve: "./src/modules/offers" },
    { resolve: "./src/modules/checkout" },
    { resolve: "./src/modules/order-ops" },
    { resolve: "./src/modules/invoicing" },
    {
      resolve: "@medusajs/medusa/auth",
      options: {
        providers: [
          { resolve: "@medusajs/medusa/auth-emailpass", id: "emailpass" },
          { resolve: "./src/modules/code-login", id: "email-code" },
          { resolve: "./src/modules/code-login", id: "phone-code" },
        ],
      },
    },
    {
      // Naming providers replaces Medusa's default list, so the manual one is named too. Ours: "shop_delivery" (ADR 0020)
      resolve: "@medusajs/medusa/fulfillment",
      options: {
        providers: [
          { resolve: "@medusajs/medusa/fulfillment-manual", id: "manual" },
          { resolve: "./src/modules/delivery", id: "delivery" },
        ],
      },
    },
    {
      // Added to Medusa's own provider, which stays available as tp_system. Ours is "tp_gst_india" (ADR 0019)
      resolve: "@medusajs/medusa/tax",
      options: { providers: [{ resolve: "./src/modules/gst", id: "india" }] },
    },
    {
      // "pp_razorpay_india" (ADR 0025). The seed gives it to the region India, the only one that may use it
      resolve: "@medusajs/medusa/payment",
      options: { providers: [{ resolve: "./src/modules/razorpay", id: "india" }] },
    },
    {
      resolve: "@medusajs/medusa/event-bus-redis",
      options: {
        redisUrl,
        // Failed subscribers retry with exponential backoff instead of being dropped (CLAUDE.md rule 9).
        jobOptions: { attempts: 3, backoff: { type: "exponential", delay: 2000 } },
        // Five events side by side, so checking a big photo ZIP doesn't hold up the others (ADR 0009). Every
        // subscriber must therefore be safe to run at the same moment as another one.
        workerOptions: { concurrency: 5 },
      },
    },
    {
      resolve: "@medusajs/medusa/workflow-engine-redis",
      options: { redis: { redisUrl } },
    },
    {
      resolve: "@medusajs/medusa/locking",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/locking-redis",
            id: "locking-redis",
            is_default: true,
            options: { redisUrl },
          },
        ],
      },
    },
    {
      // The Caching Module only works when MEDUSA_FF_CACHING=true (beta feature flag). It is off by
      // default until stale-price risks are tested (PRD §10 cache rules). See ADR 0002.
      resolve: "@medusajs/medusa/caching",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/caching-redis",
            id: "caching-redis",
            is_default: true,
            options: { redisUrl },
          },
        ],
      },
    },
    {
      resolve: "@medusajs/medusa/file",
      options: {
        providers: [
          files.kind === "s3"
            ? {
                resolve: "@medusajs/medusa/file-s3",
                id: "s3",
                options: files.options,
              }
            : {
                resolve: "@medusajs/medusa/file-local",
                id: "local",
                options: { backend_url: files.backendUrl },
              },
        ],
      },
    },
  ],
})
