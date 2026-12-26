import { useCallback, useEffect, useRef, useState } from "react"

/** Calls our admin API with the login of the person using admin (the page and the API share one address). */
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const { method = options.body === undefined ? "GET" : "POST", body } = options
  const form = body instanceof FormData
  const response = await fetch(`/admin${path}`, {
    method,
    credentials: "include",
    headers: body === undefined || form ? {} : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
  })
  const data = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) {
    throw new Error(data.message ?? `The server answered with an error (${response.status}).`)
  }
  return data as T
}

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Loads something when the page opens and again after `reload()`. */
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState("")
  const newest = useRef(0)
  const reload = useCallback(async () => {
    // While somebody types a search, an older answer may arrive last: it doesn't count
    const mine = ++newest.current
    try {
      const answer = await api<T>(path)
      if (mine !== newest.current) return
      setData(answer)
      setError("")
    } catch (problem) {
      if (mine === newest.current) setError(messageOf(problem))
    }
  }, [path])
  useEffect(() => {
    void reload()
  }, [reload])
  return { data, error, reload }
}

export const showTime = (value: string | null | undefined): string =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      })
    : ""
