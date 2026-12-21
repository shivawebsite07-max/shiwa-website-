import { describe, expect, it } from "vitest"
import { BarrierTimeoutError, createBarrier, runConcurrently } from "./concurrency"

describe("runConcurrently", () => {
  it("runs every operation and collects successes and failures", async () => {
    const outcome = await runConcurrently(5, async ({ index }) => {
      if (index === 3) throw new Error("boom")
      return index * 10
    })
    expect(outcome.fulfilled.sort((a, b) => a - b)).toEqual([0, 10, 20, 40])
    expect(outcome.rejected).toEqual([new Error("boom")])
    expect(outcome.results).toHaveLength(5)
  })

  it("starts no operation before all of them are ready", async () => {
    let started = 0
    const seenAtStart: number[] = []
    await runConcurrently(8, async () => {
      seenAtStart.push(started)
      started += 1
      await Promise.resolve()
    })
    // All 8 bodies begin in the same tick, after the barrier released them together
    expect(seenAtStart).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })

  it("checkpoint makes everyone finish step 1 before anyone starts step 2", async () => {
    const log: string[] = []
    await runConcurrently(4, async ({ index, checkpoint }) => {
      log.push(`read ${index}`)
      await checkpoint()
      log.push(`write ${index}`)
    })
    expect(log.slice(0, 4).every((line) => line.startsWith("read"))).toBe(true)
    expect(log.slice(4).every((line) => line.startsWith("write"))).toBe(true)
  })

  it("fails instead of hanging when only some operations reach a checkpoint", async () => {
    const outcome = await runConcurrently(
      3,
      async ({ index, checkpoint }) => {
        if (index === 0) await checkpoint()
        return index
      },
      { timeoutMs: 50 },
    )
    expect(outcome.rejected).toHaveLength(1)
    expect(outcome.rejected[0]).toBeInstanceOf(BarrierTimeoutError)
  })

  it.each([0, -1, 1.5])("refuses a count of %s", async (count) => {
    await expect(runConcurrently(count, async () => 1)).rejects.toThrow(RangeError)
  })
})

describe("createBarrier", () => {
  it("releases everyone when the last party arrives", async () => {
    const barrier = createBarrier(2, 1000)
    const first = barrier.wait()
    await expect(Promise.all([first, barrier.wait()])).resolves.toEqual([undefined, undefined])
  })
})
