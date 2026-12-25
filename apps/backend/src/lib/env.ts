/**
 * Reads and checks the settings (environment variables) that medusa-config.ts needs.
 *
 * Fails fast with a clear message when a required setting is missing or has a bad value,
 * so a broken .env never starts a half-working store. Never logs setting values.
 */

export type Env = Record<string, string | undefined>

export class EnvError extends Error {
  override name = "EnvError"
}

export function requireEnv(env: Env, name: string): string {
  const value = env[name]?.trim()
  if (!value) {
    throw new EnvError(`Missing required setting ${name}. See .env.example.`)
  }
  return value
}

const WEAK_SECRET_MARKERS = ["dev-only", "test-only", "ci-only", "change-me", "supersecret"]

/**
 * A signing secret (JWT_SECRET, COOKIE_SECRET) or key. In production and on staging, whichever of the two settings says so, it must be long and must not be one of the
 * fake values from .env.example or CI, so a copied dev .env can never run the live shop. Never prints the value.
 */
export function secretEnv(env: Env, name: string): string {
  const value = requireEnv(env, name)
  const live = ["staging", "production"].includes(env.APP_ENV?.trim().toLowerCase() ?? "")
  if (live || env.NODE_ENV === "production") {
    const lower = value.toLowerCase()
    if (value.length < 32 || WEAK_SECRET_MARKERS.some((marker) => lower.includes(marker))) {
      throw new EnvError(
        `${name} is too weak for production: use at least 32 random characters (e.g. openssl rand -hex 32).`,
      )
    }
  }
  return value
}

export function optionalEnv(env: Env, name: string, fallback: string): string {
  const value = env[name]?.trim()
  return value ? value : fallback
}

export const WORKER_MODES = ["shared", "worker", "server"] as const
export type WorkerMode = (typeof WORKER_MODES)[number]

/** PRD §7: one process does both jobs at launch ("shared"); split into server + worker later. */
export function workerMode(env: Env): WorkerMode {
  const value = optionalEnv(env, "MEDUSA_WORKER_MODE", "shared")
  if (!(WORKER_MODES as readonly string[]).includes(value)) {
    throw new EnvError(
      `MEDUSA_WORKER_MODE must be one of ${WORKER_MODES.join(", ")} (got "${value}").`,
    )
  }
  return value as WorkerMode
}

export function booleanEnv(env: Env, name: string, fallback: boolean): boolean {
  const value = env[name]?.trim().toLowerCase()
  if (value === undefined || value === "") return fallback
  if (value === "true") return true
  if (value === "false") return false
  throw new EnvError(`${name} must be "true" or "false" (got "${value}").`)
}

export type S3FileOptions = {
  file_url: string
  access_key_id: string
  secret_access_key: string
  region: string
  bucket: string
  endpoint: string
  /** Folder inside the bucket, ending in "/", or "" for none. */
  prefix: string
  acl: false
  additional_client_config: {
    forcePathStyle: true
    requestChecksumCalculation: "WHEN_REQUIRED"
    responseChecksumValidation: "WHEN_REQUIRED"
  }
}

export type FileStorage =
  { kind: "local"; backendUrl: string } | { kind: "s3"; options: S3FileOptions }

/**
 * FILE_STORAGE=local (default, for development) keeps uploads in apps/backend/static.
 * FILE_STORAGE=s3 uses Cloudflare R2 through its S3-compatible API; every S3_* setting is then required.
 */
export function fileStorage(env: Env): FileStorage {
  const kind = optionalEnv(env, "FILE_STORAGE", "local")
  if (kind === "local") {
    return {
      kind: "local",
      backendUrl: `${optionalEnv(env, "MEDUSA_BACKEND_URL", "http://localhost:9000")}/static`,
    }
  }
  if (kind === "s3") {
    return {
      kind: "s3",
      options: {
        file_url: requireEnv(env, "S3_FILE_URL").replace(/\/+$/, ""),
        access_key_id: requireEnv(env, "S3_ACCESS_KEY_ID"),
        secret_access_key: requireEnv(env, "S3_SECRET_ACCESS_KEY"),
        // Cloudflare R2 uses the region name "auto".
        region: optionalEnv(env, "S3_REGION", "auto"),
        bucket: requireEnv(env, "S3_BUCKET"),
        endpoint: requireEnv(env, "S3_ENDPOINT"),
        prefix: folderPrefix(optionalEnv(env, "S3_PREFIX", "")),
        // R2 has no per-file permissions (ACLs): a whole bucket is public or private. See ADR 0012.
        acl: false,
        additional_client_config: {
          // R2 needs path-style addressing.
          forcePathStyle: true,
          // The AWS client adds its own checksums by default, which R2 has refused in the past.
          requestChecksumCalculation: "WHEN_REQUIRED",
          responseChecksumValidation: "WHEN_REQUIRED",
        },
      },
    }
  }
  throw new EnvError(`FILE_STORAGE must be "local" or "s3" (got "${kind}").`)
}

/** "dev", "/dev/" and "dev/" all become "dev/". */
function folderPrefix(value: string): string {
  const folder = value.replace(/^\/+|\/+$/g, "")
  if (!folder) return ""
  if (!/^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(folder)) {
    throw new EnvError("S3_PREFIX may only have small letters, digits, - and / (for example dev).")
  }
  return `${folder}/`
}
