const { loadEnv } = require("@medusajs/utils")
loadEnv("test", process.cwd())

// Medusa integration tests only (docs/adr/0004). Our own unit tests run on Vitest (vitest.config.mts).
module.exports = {
  // Official preset: compiles Medusa's ESM-only dependencies and resolves "import"-only packages
  preset: "@medusajs/test-utils",
  transform: {
    "^.+\\.[jt]s$": [
      "@swc/jest",
      {
        jsc: {
          parser: { syntax: "typescript", decorators: true },
        },
        // "import()" stays as it is: that is the only way to load a package that is an ES module (pdfkit, ADR 0041)
        module: { type: "commonjs", ignoreDynamic: true },
      },
    ],
  },
  testEnvironment: "node",
  // One file at a time, because they share one Redis database. Each file leaves 100 to 150 MB behind. In a single process all
  // files together reached Node's limit of 4 GB: long pauses, then "heap out of memory" (GitHub, 23 Dec 2026). So the
  // files run in a worker process, and a new one starts once it holds more than this. "--runInBand" would switch that off.
  maxWorkers: 1,
  workerIdleMemoryLimit: "1500MB",
  moduleFileExtensions: ["js", "ts", "json"],
  modulePathIgnorePatterns: ["dist/", "<rootDir>/.medusa/"],
  setupFiles: ["./integration-tests/setup.js"],
}

if (process.env.TEST_TYPE === "integration:http") {
  module.exports.testMatch = ["**/integration-tests/http/*.spec.[jt]s"]
} else if (process.env.TEST_TYPE === "integration:modules") {
  module.exports.testMatch = ["**/src/modules/*/__tests__/**/*.[jt]s"]
} else if (process.env.TEST_TYPE === "unit") {
  module.exports.testMatch = ["**/src/**/__tests__/**/*.unit.spec.[jt]s"]
}
