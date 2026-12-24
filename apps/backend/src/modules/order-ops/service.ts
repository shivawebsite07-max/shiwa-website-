import { MedusaService } from "@medusajs/framework/utils"

import { InvoiceNumber, InvoiceSeries, MoneyLedger } from "./models/money"
import { CheckoutException, RefundRequest } from "./models/open-points"
import { OrderOps, OrderOpsHistory } from "./models/order-ops"
import { ReconciliationRun } from "./models/reconciliation-run"

/** Owns the tables. Reading and writing are SQL statements in src/orders. */
class OrderOpsModuleService extends MedusaService({
  OrderOps,
  OrderOpsHistory,
  MoneyLedger,
  InvoiceSeries,
  InvoiceNumber,
  CheckoutException,
  RefundRequest,
  ReconciliationRun,
}) {}

export default OrderOpsModuleService
