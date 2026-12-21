import { resolveBackendUrl } from "@shiva/shared"

/**
 * The Medusa backend address for this code. NEXT_PUBLIC_ values must be read with their full name so
 * Next.js can put them into the browser bundle; MEDUSA_BACKEND_INTERNAL_URL is only ever set on the server.
 */
export function backendUrl(): string {
  return resolveBackendUrl(
    {
      NEXT_PUBLIC_MEDUSA_BACKEND_URL: process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL,
      MEDUSA_BACKEND_INTERNAL_URL: process.env.MEDUSA_BACKEND_INTERNAL_URL,
    },
    typeof window === "undefined",
  )
}
