import { model } from "@medusajs/framework/utils"

/** One post office from India Post's list (Task 4.4). A pincode usually has several. Replaced as a whole. */
const PincodeOffice = model
  .define(
    { name: "pincodeOffice", tableName: "pincode_office" },
    {
      id: model.id({ prefix: "pin" }).primaryKey(),
      pincode: model.text(),
      office: model.text(),
      /** India Post delivers letters from here. Says nothing about our couriers. */
      delivers: model.boolean(),
      district: model.text(),
      state: model.text(),
      state_gst_code: model.text(),
    },
  )
  .indexes([{ on: ["pincode"] }])
  .checks([
    { name: "pincode_office_pincode_format", expression: `pincode ~ '^[1-9][0-9]{5}$'` },
    { name: "pincode_office_state_code_format", expression: `state_gst_code ~ '^[0-9]{2}$'` },
  ])

export default PincodeOffice
