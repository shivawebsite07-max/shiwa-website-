import { defineConfig } from "vitest/config"

// Unit tests (Vitest). Medusa integration tests run on Jest: see jest.config.js and docs/adr/0004.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
          exclude: ["**/*.int.test.ts", "node_modules/**", ".medusa/**"],
          environment: "node",
          // Any real network call in a unit test fails it (fake services only)
          setupFiles: ["tests/setup/msw.ts"],
        },
      },
      {
        test: {
          name: "integration",
          // Our own database tests (not Medusa's runner): need Postgres from `pnpm dev:up`
          include: ["src/**/*.int.test.ts", "tests/**/*.int.test.ts"],
          environment: "node",
          testTimeout: 30_000,
          fileParallelism: false,
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/**/__tests__/**"],
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "coverage",
      thresholds: {
        // Money must be fully tested (CLAUDE.md rule 1, Task 1.4)
        "src/lib/money.ts": { lines: 100, branches: 100, functions: 100, statements: 100 },
      },
    },
  },
})
