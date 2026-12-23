import { MedusaService } from "@medusajs/framework/utils"

import { BlockedPincodeAttempt, CodBlock, CodRefusal, OrderSignal } from "./models/checks"
import TaxIdentity from "./models/tax-identity"

/** Owns the tables. Reading and writing are single SQL statements in src/checkout. */
class OrderChecksModuleService extends MedusaService({
  BlockedPincodeAttempt,
  CodBlock,
  CodRefusal,
  OrderSignal,
  TaxIdentity,
}) {}

export default OrderChecksModuleService
