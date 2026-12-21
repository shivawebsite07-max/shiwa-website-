import { defineConfig } from "eslint/config"
import medusa from "@medusajs/eslint-plugin"

export default defineConfig([
  ...medusa.configs.recommended,
  {
    // Test helpers are not API code: MedusaError's HTTP status mapping means nothing there
    files: ["tests/**/*.ts", "**/__tests__/**/*.ts", "integration-tests/**/*.ts"],
    rules: { "@medusajs/use-medusa-error-not-generic-error": "off" },
  },
])
