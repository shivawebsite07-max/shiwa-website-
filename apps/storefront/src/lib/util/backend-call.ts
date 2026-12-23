import "server-only"
import { FetchError } from "@medusajs/js-sdk"
import { headers as requestHeaders } from "next/headers"

/** The visitor's address, for the backend's limits. It sees only this server's own address otherwise. */
export async function visitorHeaders(): Promise<Record<string, string>> {
  const name = process.env.TRUSTED_IP_HEADER?.toLowerCase()
  const value = name ? (await requestHeaders()).get(name) : null
  return name && value ? { [name]: value } : {}
}

/** Messages of the backend are written for customers; anything else is not. */
export const messageOf = (error: unknown): string =>
  error instanceof FetchError && error.status && error.status !== 500 && error.message
    ? error.message
    : "Something went wrong. Please try again."
