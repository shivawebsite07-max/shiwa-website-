import type { Context, InferTypeOf } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import {
  FIRST_DUMMY_NUMBER,
  findCountry,
  formatProductCode,
  readProductCode,
  type CodePrefix,
} from "../../lib/catalogue"
import { assertPaise } from "../../lib/money"
import CodeCounter from "./models/code-counter"
import MrpHistory from "./models/mrp-history"
import ProductDetails from "./models/product-details"
import RealMetalDetails from "./models/real-metal-details"
import VariantDetails from "./models/variant-details"
import { describeIssues, saveDetailsSchema, type SaveDetailsInput } from "./validation"

export type ProductDetailsRow = InferTypeOf<typeof ProductDetails>
export type VariantDetailsRow = InferTypeOf<typeof VariantDetails>

/** The part of MikroORM's transaction manager used here. Values are always `?` bindings. */
type SqlManager = { execute: <T = unknown>(sql: string, values?: unknown[]) => Promise<T> }

type Row = Record<string, unknown>
/** What was there before a save, so a failed workflow can put it back exactly. */
export type DetailsSnapshot = {
  product_id: string
  details: Row | null
  variants: Row[]
  mrp_history: Row[]
}

export type ChangeSource = "admin" | "import" | "scheduled" | "system"
export type ChangedBy = { source: ChangeSource; changed_by: string | null }

const Generated = MedusaService({
  ProductDetails,
  VariantDetails,
  RealMetalDetails,
  CodeCounter,
  MrpHistory,
})
type GeneratedService = InstanceType<typeof Generated>

class JewelleryModuleService extends Generated {
  /** Postgres hands BIGINT columns over as text; everyone outside gets whole paise as a number. */
  // @ts-expect-error the generated method has several overloads; the values keep their type
  override async listVariantDetails(
    ...args: Parameters<GeneratedService["listVariantDetails"]>
  ): Promise<VariantDetailsRow[]> {
    const rows = (await super.listVariantDetails(...args)) as VariantDetailsRow[]
    return rows.map((row) =>
      row.mrp_paise === undefined ? row : { ...row, mrp_paise: assertPaise(Number(row.mrp_paise)) },
    )
  }

  /**
   * Next free code for a type: SJ-NS-0143 after SJ-NS-0142. One atomic statement, so two people adding a product
   * at the same moment always get different codes. Numbers are never given out twice; a number that is taken but
   * not used is simply skipped. 9001 and up belong to dummy data.
   */
  @InjectTransactionManager()
  async nextProductCode(
    prefix: CodePrefix,
    @MedusaContext() context: Context = {},
  ): Promise<string> {
    const sql = context.transactionManager as unknown as SqlManager
    const [row] = await sql.execute<{ last_number: number }[]>(
      `insert into jewellery_code_counter (prefix, last_number) values (?, 1)
       on conflict (prefix) do update
         set last_number = jewellery_code_counter.last_number + 1, updated_at = now()
       returning last_number`,
      [prefix],
    )
    const number = Number(row?.last_number)
    if (number >= FIRST_DUMMY_NUMBER) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `All numbers for SJ-${prefix} up to ${FIRST_DUMMY_NUMBER - 1} are used.`,
      )
    }
    return formatProductCode(prefix, number)
  }

  /**
   * Saves the jewellery details of a product and its variants in one transaction and returns what was there
   * before. Unchanged data is not written, so saving the same thing twice changes nothing.
   */
  @InjectTransactionManager()
  async saveDetails(
    input: SaveDetailsInput,
    by: ChangedBy,
    @MedusaContext() context: Context = {},
  ): Promise<{ changed: boolean; before: DetailsSnapshot }> {
    const parsed = saveDetailsSchema.safeParse(input)
    if (!parsed.success) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, describeIssues(parsed.error))
    }
    const { product_id, details, variants } = parsed.data
    const sql = context.transactionManager as unknown as SqlManager

    // One save at a time per product
    await sql.execute("select pg_advisory_xact_lock(hashtextextended(?, 0))", [
      `jewellery:${product_id}`,
    ])
    const before = await this.readSnapshot(sql, product_id)

    if (before.details && before.details.product_code !== details.product_code) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `The code ${String(before.details.product_code)} can't be changed: it is on tags, videos and links.`,
      )
    }
    const [taken] = await sql.execute<{ product_id: string }[]>(
      "select product_id from jewellery_product_details where product_code = ? and product_id <> ?",
      [details.product_code, product_id],
    )
    if (taken) {
      throw new MedusaError(
        MedusaError.Types.DUPLICATE_ERROR,
        `The code ${details.product_code} already belongs to another product (codes are never reused).`,
      )
    }

    const country = findCountry(details.country_of_origin_code)
    const detailValues: Row = { ...details, country_of_origin_name: country?.name ?? "" }
    let changed = await this.writeRow(
      sql,
      "jewellery_product_details",
      "product_id",
      product_id,
      detailValues,
      before.details,
      () => generateEntityId(undefined, "jpd"),
    )

    for (const { variant_id, ...values } of variants) {
      const old = before.variants.find((v) => v.variant_id === variant_id) ?? null
      const [foreign] = await sql.execute<Row[]>(
        "select 1 from jewellery_variant_details where variant_id = ? and product_id <> ?",
        [variant_id, product_id],
      )
      if (foreign) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Variant ${variant_id} belongs to another product.`,
        )
      }
      const wrote = await this.writeRow(
        sql,
        "jewellery_variant_details",
        "variant_id",
        variant_id,
        { ...values, product_id },
        old,
        () => generateEntityId(undefined, "jvd"),
      )
      changed = changed || wrote
      if (!old || Number(old.mrp_paise) !== values.mrp_paise) {
        await sql.execute(
          "update jewellery_mrp_history set valid_to = now(), updated_at = now() where variant_id = ? and valid_to is null",
          [variant_id],
        )
        await sql.execute(
          `insert into jewellery_mrp_history (id, variant_id, mrp_paise, valid_from, source, changed_by)
           values (?, ?, ?, now(), ?, ?)`,
          [
            generateEntityId(undefined, "jmh"),
            variant_id,
            values.mrp_paise,
            by.source,
            by.changed_by,
          ],
        )
      }
    }

    // A code typed by hand or imported moves the counter past it, so it is never handed out again
    const code = readProductCode(details.product_code)
    if (!before.details && code && code.number < FIRST_DUMMY_NUMBER) {
      await sql.execute(
        `insert into jewellery_code_counter (prefix, last_number) values (?, ?)
         on conflict (prefix) do update
           set last_number = greatest(jewellery_code_counter.last_number, excluded.last_number), updated_at = now()`,
        [code.prefix, code.number],
      )
    }
    return { changed, before }
  }

  /** Puts back exactly what `saveDetails` found (used when a later step of the workflow fails). */
  @InjectTransactionManager()
  async restoreDetails(
    snapshot: DetailsSnapshot,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    const sql = context.transactionManager as unknown as SqlManager
    const id = snapshot.product_id
    await sql.execute(
      "delete from jewellery_mrp_history where variant_id in (select variant_id from jewellery_variant_details where product_id = ?)",
      [id],
    )
    await sql.execute("delete from jewellery_variant_details where product_id = ?", [id])
    await sql.execute("delete from jewellery_product_details where product_id = ?", [id])
    if (snapshot.details) {
      await this.insertRow(sql, "jewellery_product_details", snapshot.details)
    }
    for (const row of snapshot.variants) {
      await this.insertRow(sql, "jewellery_variant_details", row)
    }
    for (const row of snapshot.mrp_history) {
      await this.insertRow(sql, "jewellery_mrp_history", row)
    }
  }

  private async readSnapshot(sql: SqlManager, productId: string): Promise<DetailsSnapshot> {
    const [details] = await sql.execute<Row[]>(
      "select * from jewellery_product_details where product_id = ?",
      [productId],
    )
    const variants = await sql.execute<Row[]>(
      "select * from jewellery_variant_details where product_id = ? order by id",
      [productId],
    )
    const history = await sql.execute<Row[]>(
      `select h.* from jewellery_mrp_history h
       join jewellery_variant_details v on v.variant_id = h.variant_id where v.product_id = ?`,
      [productId],
    )
    return { product_id: productId, details: details ?? null, variants, mrp_history: history }
  }

  /** Insert, or update only when a value differs. Returns true if something was written. */
  private async writeRow(
    sql: SqlManager,
    table: string,
    keyColumn: string,
    key: string,
    values: Row,
    old: Row | null,
    newId: () => string,
  ): Promise<boolean> {
    if (!old) {
      await this.insertRow(sql, table, { id: newId(), [keyColumn]: key, ...values })
      return true
    }
    const columns = Object.keys(values).filter((column) => !sameValue(old[column], values[column]))
    if (columns.length === 0 && old.deleted_at === null) return false
    const set = [...columns.map((c) => `"${c}" = ${placeholder(values[c])}`), "deleted_at = null"]
    await sql.execute(
      `update "${table}" set ${set.join(", ")}, updated_at = now() where "${keyColumn}" = ?`,
      [...columns.flatMap((c) => bindings(values[c])), key],
    )
    return true
  }

  /** Table and column names here come from our own code and tables, never from a request. */
  private async insertRow(sql: SqlManager, table: string, row: Row): Promise<void> {
    const columns = Object.keys(row)
    await sql.execute(
      `insert into "${table}" (${columns.map((c) => `"${c}"`).join(", ")})
       values (${columns.map((c) => placeholder(row[c])).join(", ")})`,
      columns.flatMap((c) => bindings(row[c])),
    )
  }
}

/** MikroORM turns a bound array into "a, b", so text[] values are bound one by one. */
const placeholder = (value: unknown): string =>
  Array.isArray(value) ? `array[${value.map(() => "?").join(", ")}]::text[]` : "?"
const bindings = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value])

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => value === b[index])
  }
  // BIGINT columns come back as text from raw SQL
  if (typeof b === "number" && a !== null) return Number(a) === b
  return (a ?? null) === (b ?? null)
}

export default JewelleryModuleService
