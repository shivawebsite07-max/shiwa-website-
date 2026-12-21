import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { runConcurrently } from "./helpers/concurrency"
import { createTestSchema, type TestSchema } from "./helpers/test-db"

/**
 * Demo that the concurrency helper catches a real race in Postgres (Task 1.4). The same pattern will test
 * stock (T07, T42) and refunds (T36). N buyers each add 1 to a counter.
 */
const N = 10
let db: TestSchema

beforeAll(async () => {
  db = await createTestSchema(N + 2)
  await db.pool.query(`CREATE TABLE ${db.schema}.counter (id int PRIMARY KEY, value int NOT NULL)`)
})
afterAll(async () => {
  await db.drop()
})
beforeEach(async () => {
  await db.pool.query(
    `INSERT INTO ${db.schema}.counter (id, value) VALUES (1, 0) ON CONFLICT (id) DO UPDATE SET value = 0`,
  )
})

async function counterValue(): Promise<number> {
  const { rows } = await db.pool.query<{ value: number }>(
    `SELECT value FROM ${db.schema}.counter WHERE id = 1`,
  )
  return rows[0]?.value ?? Number.NaN
}

describe("concurrency helper against real Postgres", () => {
  it("catches the race: read-then-write without a lock loses updates", async () => {
    await runConcurrently(N, async ({ checkpoint }) => {
      const { rows } = await db.pool.query<{ value: number }>(
        `SELECT value FROM ${db.schema}.counter WHERE id = 1`,
      )
      await checkpoint() // everyone has read 0 before anyone writes: the race happens every time
      await db.pool.query(`UPDATE ${db.schema}.counter SET value = $1 WHERE id = 1`, [
        (rows[0]?.value ?? 0) + 1,
      ])
    })
    // N buyers, but the counter only moved once: the bug this kind of test exists to catch
    expect(await counterValue()).toBe(1)
  })

  it("a row lock (SELECT … FOR UPDATE) makes every update count", async () => {
    const outcome = await runConcurrently(N, async () => {
      const client = await db.pool.connect()
      try {
        await client.query("BEGIN")
        const { rows } = await client.query<{ value: number }>(
          `SELECT value FROM ${db.schema}.counter WHERE id = 1 FOR UPDATE`,
        )
        await client.query(`UPDATE ${db.schema}.counter SET value = $1 WHERE id = 1`, [
          (rows[0]?.value ?? 0) + 1,
        ])
        await client.query("COMMIT")
      } catch (error) {
        await client.query("ROLLBACK")
        throw error
      } finally {
        client.release()
      }
    })
    expect(outcome.rejected).toEqual([])
    expect(await counterValue()).toBe(N)
  })
})
