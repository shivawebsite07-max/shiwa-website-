import { model } from "@medusajs/framework/utils"

/** The report line of one sheet row. */
const ImportRow = model
  .define(
    { name: "importRow", tableName: "catalogue_import_row" },
    {
      id: model.id({ prefix: "impr" }).primaryKey(),
      job_id: model.text(),
      row_number: model.number(),
      product_code: model.text().nullable(),
      name: model.text().nullable(),
      /** What the dry run says will happen. */
      action: model.enum(["create", "update", "unchanged", "error"]),
      /** What happened. */
      result: model.enum(["pending", "created", "updated", "unchanged", "failed", "skipped"]),
      errors: model.array(),
      warnings: model.array(),
      /** Column names whose value differs from the shop. */
      changes: model.array(),
      data: model.json().nullable(),
    },
  )
  .indexes([{ on: ["job_id", "row_number"], unique: true }])

export default ImportRow
