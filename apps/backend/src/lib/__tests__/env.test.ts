import { describe, expect, it } from "vitest"
import {
  EnvError,
  booleanEnv,
  fileStorage,
  optionalEnv,
  requireEnv,
  secretEnv,
  workerMode,
} from "../env"

describe("requireEnv", () => {
  it("returns the trimmed value", () => {
    expect(requireEnv({ A: "  x  " }, "A")).toBe("x")
  })
  it.each([{}, { A: "" }, { A: "   " }])("fails when missing or blank: %j", (env) => {
    expect(() => requireEnv(env, "A")).toThrow(
      new EnvError("Missing required setting A. See .env.example."),
    )
  })
})

describe("optionalEnv", () => {
  it("uses the value, or the fallback when missing or blank", () => {
    expect(optionalEnv({ A: "y" }, "A", "z")).toBe("y")
    expect(optionalEnv({}, "A", "z")).toBe("z")
    expect(optionalEnv({ A: " " }, "A", "z")).toBe("z")
  })
})

describe("workerMode", () => {
  it("defaults to shared", () => {
    expect(workerMode({})).toBe("shared")
  })
  it.each(["shared", "worker", "server"] as const)("accepts %s", (mode) => {
    expect(workerMode({ MEDUSA_WORKER_MODE: mode })).toBe(mode)
  })
  it("refuses anything else", () => {
    expect(() => workerMode({ MEDUSA_WORKER_MODE: "both" })).toThrow(EnvError)
  })
})

describe("booleanEnv", () => {
  it("reads true/false in any case and falls back when missing", () => {
    expect(booleanEnv({ A: "TRUE" }, "A", false)).toBe(true)
    expect(booleanEnv({ A: "false" }, "A", true)).toBe(false)
    expect(booleanEnv({}, "A", true)).toBe(true)
    expect(booleanEnv({ A: "" }, "A", false)).toBe(false)
  })
  it("refuses other words, so a typo never silently means false", () => {
    expect(() => booleanEnv({ A: "yes" }, "A", false)).toThrow(EnvError)
  })
})

describe("fileStorage", () => {
  const s3 = {
    FILE_STORAGE: "s3",
    S3_FILE_URL: "https://files.example.com",
    S3_ACCESS_KEY_ID: "fake-id",
    S3_SECRET_ACCESS_KEY: "fake-secret",
    S3_BUCKET: "bucket",
    S3_ENDPOINT: "https://example.r2.cloudflarestorage.com",
  }

  it("defaults to local files served by the backend", () => {
    expect(fileStorage({})).toEqual({ kind: "local", backendUrl: "http://localhost:9000/static" })
    expect(fileStorage({ MEDUSA_BACKEND_URL: "https://api.example.com" })).toEqual({
      kind: "local",
      backendUrl: "https://api.example.com/static",
    })
  })
  it("builds R2 (S3) options, with region auto by default", () => {
    expect(fileStorage(s3)).toEqual({
      kind: "s3",
      options: {
        file_url: "https://files.example.com",
        access_key_id: "fake-id",
        secret_access_key: "fake-secret",
        region: "auto",
        bucket: "bucket",
        endpoint: "https://example.r2.cloudflarestorage.com",
        prefix: "",
        acl: false,
        additional_client_config: {
          forcePathStyle: true,
          requestChecksumCalculation: "WHEN_REQUIRED",
          responseChecksumValidation: "WHEN_REQUIRED",
        },
      },
    })
    expect(fileStorage({ ...s3, S3_REGION: "apac" })).toMatchObject({ options: { region: "apac" } })
  })
  it("fails when an S3 setting is missing, without printing any secret", () => {
    const { S3_BUCKET: _omit, ...missing } = s3
    expect(() => fileStorage(missing)).toThrow(/S3_BUCKET/)
    try {
      fileStorage(missing)
    } catch (error) {
      expect(String(error)).not.toContain("fake-secret")
    }
  })
  it.each(["dev", "dev/", "/dev/"])("puts files in the folder of S3_PREFIX: %s", (prefix) => {
    expect(fileStorage({ ...s3, S3_PREFIX: prefix })).toMatchObject({ options: { prefix: "dev/" } })
  })
  it("refuses a strange S3_PREFIX", () => {
    expect(() => fileStorage({ ...s3, S3_PREFIX: "../x" })).toThrow(EnvError)
  })
  it("doesn't double the slash after S3_FILE_URL", () => {
    expect(fileStorage({ ...s3, S3_FILE_URL: "https://files.example.com/" })).toMatchObject({
      options: { file_url: "https://files.example.com" },
    })
  })
  it("refuses an unknown storage kind", () => {
    expect(() => fileStorage({ FILE_STORAGE: "ftp" })).toThrow(EnvError)
  })
})

describe("secretEnv (JWT_SECRET, COOKIE_SECRET)", () => {
  const strong = "4f1c9a7be2d84c06a3f5e1b7c9d2a8e4"
  it("accepts the fake dev values outside production", () => {
    expect(secretEnv({ JWT_SECRET: "dev-only-change-me-jwt" }, "JWT_SECRET")).toBe(
      "dev-only-change-me-jwt",
    )
    expect(secretEnv({ JWT_SECRET: "x", NODE_ENV: "development" }, "JWT_SECRET")).toBe("x")
  })
  it("accepts a long random secret in production", () => {
    expect(secretEnv({ JWT_SECRET: strong, NODE_ENV: "production" }, "JWT_SECRET")).toBe(strong)
  })
  it.each([
    "short-but-random-1234",
    "dev-only-change-me-jwt-padded-to-be-long-enough",
    "SUPERSECRET-supersecret-supersecret-123",
    "ci-only-cookie-0000000000000000000000000",
  ])("refuses a weak secret in production: %s", (value) => {
    expect(() => secretEnv({ JWT_SECRET: value, NODE_ENV: "production" }, "JWT_SECRET")).toThrow(
      /too weak for production/,
    )
  })
  it.each(["staging", "production", " Production "])(
    "refuses a weak secret also when only APP_ENV says %j (audit, finding 12)",
    (APP_ENV) => {
      const env = { JWT_SECRET: "dev-only-change-me-jwt", NODE_ENV: "development", APP_ENV }
      expect(() => secretEnv(env, "JWT_SECRET")).toThrow(/too weak for production/)
      expect(secretEnv({ ...env, JWT_SECRET: strong }, "JWT_SECRET")).toBe(strong)
      expect(secretEnv({ ...env, APP_ENV: "development" }, "JWT_SECRET")).toBe(env.JWT_SECRET)
    },
  )
  it("never puts the secret value in the error", () => {
    const value = "dev-only-but-very-long-value-1234567890"
    const error = (() => {
      try {
        secretEnv({ JWT_SECRET: value, NODE_ENV: "production" }, "JWT_SECRET")
      } catch (e) {
        return String(e)
      }
      return ""
    })()
    expect(error).not.toContain(value)
  })
  it("still requires the setting", () => {
    expect(() => secretEnv({ NODE_ENV: "production" }, "JWT_SECRET")).toThrow(EnvError)
  })
})
