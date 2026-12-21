/**
 * Runs N operations at the same moment, to test races (PRD T07, T35, T36, T42; CLAUDE.md rule 17).
 *
 * Every operation waits at a start barrier until all N are ready, then they all go at once.
 * An operation can also call `checkpoint()` to wait until all N reach the same point (for example
 * "everyone has read the stock"), which makes a race certain instead of lucky. If any operation calls
 * `checkpoint()`, all of them must, or the waiting ones fail after `timeoutMs`.
 */

export class BarrierTimeoutError extends Error {
  override name = "BarrierTimeoutError"
}

/** A meeting point for a fixed number of parties: `wait()` resolves when all of them have arrived. */
export function createBarrier(parties: number, timeoutMs: number): { wait: () => Promise<void> } {
  let arrived = 0
  let release!: () => void
  const allArrived = new Promise<void>((resolve) => {
    release = resolve
  })
  return {
    wait: () => {
      arrived += 1
      if (arrived === parties) release()
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(new BarrierTimeoutError(`Only ${arrived} of ${parties} reached the barrier`)),
          timeoutMs,
        )
      })
      return Promise.race([allArrived, timeout]).finally(() => clearTimeout(timer))
    },
  }
}

export type ConcurrentContext = {
  /** 0 … count-1 */
  index: number
  /** Wait here until every operation has reached its own checkpoint. */
  checkpoint: () => Promise<void>
}

export type ConcurrentResult<T> = {
  results: PromiseSettledResult<T>[]
  fulfilled: T[]
  rejected: unknown[]
}

export async function runConcurrently<T>(
  count: number,
  operation: (context: ConcurrentContext) => Promise<T>,
  { timeoutMs = 10_000 }: { timeoutMs?: number } = {},
): Promise<ConcurrentResult<T>> {
  if (!Number.isInteger(count) || count < 1)
    throw new RangeError(`count must be 1 or more: ${count}`)
  const start = createBarrier(count, timeoutMs)
  const checkpoint = createBarrier(count, timeoutMs)
  const results = await Promise.allSettled(
    Array.from({ length: count }, async (_, index) => {
      await start.wait()
      return operation({ index, checkpoint: checkpoint.wait })
    }),
  )
  return {
    results,
    fulfilled: results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
    rejected: results.flatMap((r) => (r.status === "rejected" ? [r.reason] : [])),
  }
}
