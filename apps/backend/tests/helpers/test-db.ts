import { randomBytes } from "node:crypto"
import pg from "pg"

/**
 * Our own database tests use the separate test database from `pnpm dev:up` (never the dev data).
 * Each test file works in its own throwaway schema (write `${schema}.table` in queries), dropped at the end,
 * so files never see each other's rows.
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://medusa:devpassword@127.0.0.1:5432/medusa_test"

export type TestSchema = { pool: pg.Pool; schema: string; drop: () => Promise<void> }

export async function createTestSchema(poolSize = 20): Promise<TestSchema> {
  const schema = `t_${randomBytes(6).toString("hex")}`
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: poolSize })
  await pool.query(`CREATE SCHEMA ${schema}`)
  return {
    pool,
    schema,
    drop: async () => {
      await pool.query(`DROP SCHEMA ${schema} CASCADE`)
      await pool.end()
    },
  }
}
