import { model } from "@medusajs/framework/utils"

/**
 * An email or phone number that a customer proved with a code and replaced later. What they bought as a guest with it
 * must be found when they delete their account (AC-05). Removed together with the account.
 */
const FormerContact = model
  .define(
    { name: "formerContact", tableName: "former_contact" },
    {
      id: model.id({ prefix: "fcon" }).primaryKey(),
      customer_id: model.text(),
      channel: model.enum(["email", "whatsapp"]),
      contact: model.text(),
    },
  )
  .indexes([{ on: ["customer_id", "channel", "contact"], unique: true }])

export default FormerContact
