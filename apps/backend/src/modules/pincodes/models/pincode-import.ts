import { model } from "@medusajs/framework/utils"

/** Which file the list came from; the newest row is the list in use. */
const PincodeImport = model.define(
  { name: "pincodeImport", tableName: "pincode_import" },
  {
    id: model.id({ prefix: "pinimp" }).primaryKey(),
    file_name: model.text(),
    file_sha256: model.text(),
    offices: model.number(),
    pincodes: model.number(),
    skipped: model.number(),
    /** The small list for development and tests, never for the real shop */
    is_sample: model.boolean(),
  },
)

export default PincodeImport
