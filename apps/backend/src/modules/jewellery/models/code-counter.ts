import { model } from "@medusajs/framework/utils"

/** Last number given out per code type (SJ-NS → 142). Only goes up, so a number is never used twice. */
const CodeCounter = model.define(
  { name: "codeCounter", tableName: "jewellery_code_counter" },
  { prefix: model.text().primaryKey(), last_number: model.number() },
)

export default CodeCounter
