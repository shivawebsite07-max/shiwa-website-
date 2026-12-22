import { model } from "@medusajs/framework/utils"

/**
 * Real gold or silver (PRD §13 right-hand column, §18 "Real-metal fields (P3)", decision 23). Created now so the
 * database has room for it; nothing writes here until the real-metal rules (HUID, labelling) are built.
 * Money columns are BIGINT paise in the migration.
 */
const RealMetalDetails = model.define(
  { name: "realMetalDetails", tableName: "jewellery_real_metal_details" },
  {
    id: model.id({ prefix: "jrm" }).primaryKey(),
    variant_id: model.text().unique(),
    huid: model.text().nullable(),
    purity: model.text().nullable(),
    gross_weight_mg: model.number().nullable(),
    net_weight_mg: model.number().nullable(),
    certificate_no: model.text().nullable(),
    certificate_lab: model.text().nullable(),
    metal_paise: model.number().nullable(),
    making_paise: model.number().nullable(),
    stone_paise: model.number().nullable(),
  },
)

export default RealMetalDetails
