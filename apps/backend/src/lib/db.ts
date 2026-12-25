import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Plain SQL for reads that cross module borders (listing, search, price checks), with values always passed as
 * `?` bindings, never pasted into the text (docs/adr/0008). Writes to Medusa's own tables never
 * happen here, except for the address of a parcel when a customer is erased (docs/adr/0017), for a wrong count of reserved
 * pieces (docs/adr/0029) and for a sale across the counter (docs/adr/0030).
 */
export type SqlValue = string | number | boolean | null | Date | readonly string[]
export type Sql = {
  <Row>(text: string, values?: readonly SqlValue[]): Promise<Row[]>
}

type RawConnection = {
  raw: (text: string, values: readonly SqlValue[]) => Promise<{ rows: unknown[] }>
  transaction: <T>(work: (trx: RawConnection) => Promise<T>) => Promise<T>
}

/** For code that only gets the database connection, such as a module provider. */
export const sqlOn = (connection: unknown): Sql => wrap(connection as RawConnection)

const wrap =
  (connection: RawConnection): Sql =>
  async <Row>(text: string, values: readonly SqlValue[] = []) =>
    (await connection.raw(text, values)).rows as Row[]

export function sqlFrom(container: MedusaContainer): Sql {
  return wrap(
    container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as RawConnection,
  )
}

/** Runs several statements in one transaction: all of them happen, or none. */
export function inTransaction<T>(
  container: MedusaContainer,
  work: (sql: Sql) => Promise<T>,
): Promise<T> {
  const connection = container.resolve(
    ContainerRegistrationKeys.PG_CONNECTION,
  ) as unknown as RawConnection
  return connection.transaction((trx) => work(wrap(trx)))
}
