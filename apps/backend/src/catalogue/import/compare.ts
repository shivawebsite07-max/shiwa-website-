/** Works out what the import would do with a sheet product (Task 3.3). Pure functions. */
import { SHEET_COLUMNS, toSheetRow, type ProductInput, type SheetColumn } from "../../lib/catalogue"
import type { CurrentProduct } from "./current"

/** A photo of the sheet, checked and cleaned, waiting in the job folder. */
export type StagedImage = { name: string; file: string; sha256: string; type: string }

export type Comparison = {
  action: "create" | "update" | "unchanged" | "error"
  /** "stock_qty: 4 → 5", for the report */
  changes: string[]
  errors: string[]
  warnings: string[]
}

/** Pieces per size, as the shop had them when the sheet was checked. Empty for a new product. */
export type SeenStock = Record<string, number>
export const stockBySize = (product: ProductInput | undefined): SeenStock =>
  Object.fromEntries(product?.sizes.map((s) => [s.size, s.stock]) ?? [])

/**
 * Pieces can be sold between the check and the confirmation. Where the sheet didn't change the count, the shop's
 * live count stays. Where it did, and the shop's count moved too, nobody can say what is right: an error.
 */
export function keepLiveStock(
  wanted: ProductInput,
  seen: SeenStock,
  current: ProductInput | undefined,
): { wanted: ProductInput; errors: string[] } {
  const now = stockBySize(current)
  const errors: string[] = []
  const sizes = wanted.sizes.map(({ size, stock }) => {
    const live = now[size]
    if (live === undefined || live === stock) return { size, stock }
    const before = seen[size]
    // No count from before: this import itself has just created it, so what the shop says is newer
    if (before === undefined || before === stock) return { size, stock: live }
    if (before !== live) {
      errors.push(
        `stock_qty: ${size} was ${before} when the sheet was checked and is ${live} now. Export a fresh sheet and check again.`,
      )
    }
    return { size, stock }
  })
  return { wanted: { ...wanted, sizes }, errors }
}

const short = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}…` : text || "(empty)")

export function changedColumns(current: ProductInput, wanted: ProductInput): SheetColumn[] {
  const before = toSheetRow(current)
  const after = toSheetRow(wanted)
  return SHEET_COLUMNS.filter((column) => before[column] !== after[column])
}

export function compareProduct(
  wanted: ProductInput,
  current: CurrentProduct | undefined,
  staged: StagedImage[],
  options: { publish: boolean; handleOwner?: string | undefined },
): Comparison {
  const errors: string[] = []
  const warnings: string[] = []
  const changes: string[] = []

  if (options.handleOwner && options.handleOwner !== current?.productId) {
    errors.push(`handle: "${wanted.handle}" already belongs to another product`)
  }
  const known = new Map(current?.images.map((image) => [image.name, image]) ?? [])
  const files = new Map(staged.map((image) => [image.name, image]))
  for (const name of wanted.images) {
    if (!files.has(name) && !known.has(name)) errors.push(`image_files: ${name} was not found`)
  }

  if (!current) {
    return { action: errors.length ? "error" : "create", changes, errors, warnings }
  }
  if (current.deleted) {
    errors.push(
      `product_code: ${wanted.code} belonged to a deleted product, and codes are never reused. Give it a new code.`,
    )
    return { action: "error", changes, errors, warnings }
  }

  const sizes = new Map(wanted.sizes.map((s) => [s.size, s.stock]))
  for (const variant of current.variants) {
    const stock = sizes.get(variant.size)
    if (stock === undefined) {
      errors.push(
        `size_options: ${variant.size} is in the shop but not in the sheet. To stop selling it, keep it with stock 0.`,
      )
    } else if (stock < variant.reserved) {
      errors.push(
        `stock_qty: ${stock} is less than the ${variant.reserved} already promised to customers (${variant.size})`,
      )
    }
  }

  const have = new Set(current.variants.map((v) => v.size))
  if (!current.sizeOptionId && wanted.sizes.some((s) => !have.has(s.size))) {
    errors.push(
      "size_options: this product was made by hand without a “Size” option; add the size in admin",
    )
  }

  const before = toSheetRow(current.product)
  const after = toSheetRow(wanted)
  for (const column of changedColumns(current.product, wanted)) {
    changes.push(`${column}: ${short(before[column])} → ${short(after[column])}`)
  }
  for (const image of staged) {
    const old = known.get(image.name)
    if (old && old.sha256 !== image.sha256) changes.push(`photo ${image.name}: new picture`)
  }
  if (options.publish && current.status !== "published") {
    changes.push(`status: ${current.status} → published`)
  }
  if (current.mixedPrices) {
    warnings.push("sizes have different prices in the shop; the sheet can only show the first one")
  }
  const action = errors.length ? "error" : changes.length ? "update" : "unchanged"
  return { action, changes, errors, warnings }
}
