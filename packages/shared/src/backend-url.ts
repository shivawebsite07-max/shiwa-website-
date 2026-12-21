/** The Medusa backend's address when nothing is set: the standard local port. */
export const DEFAULT_BACKEND_URL = "http://localhost:9000"

type BackendUrlEnv = {
  /** Address the browser uses (public). */
  NEXT_PUBLIC_MEDUSA_BACKEND_URL?: string | undefined
  /** Address the storefront's own server uses, when different (inside Docker: http://medusa:9000). */
  MEDUSA_BACKEND_INTERNAL_URL?: string | undefined
}

/**
 * Which backend address to call. Server code prefers the internal address, because inside Docker
 * "localhost" is the storefront container itself. The browser always uses the public address.
 * Empty strings count as "not set".
 */
export function resolveBackendUrl(env: BackendUrlEnv, isServer: boolean): string {
  const internal = env.MEDUSA_BACKEND_INTERNAL_URL?.trim()
  const publicUrl = env.NEXT_PUBLIC_MEDUSA_BACKEND_URL?.trim()
  if (isServer && internal) return internal
  if (publicUrl) return publicUrl
  return DEFAULT_BACKEND_URL
}
