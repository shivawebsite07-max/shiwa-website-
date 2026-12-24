"use client"

import { useSyncExternalStore } from "react"

const readToken = () => window.location.hash.slice(1)
const onHashChange = (changed: () => void) => {
  window.addEventListener("hashchange", changed)
  return () => window.removeEventListener("hashchange", changed)
}

/** The secret part of a link in our messages. It stands after the #, so no server log gets it. `null` until the browser runs. */
export const useLinkToken = (): string | null =>
  useSyncExternalStore(onHashChange, readToken, () => null)
