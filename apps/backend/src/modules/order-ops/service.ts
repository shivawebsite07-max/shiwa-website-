import { MedusaService } from "@medusajs/framework/utils"

import { InvoiceNumber, InvoiceSeries, MoneyLedger, PaymentBalance } from "./models/money"
import { CheckoutException, RefundRequest } from "./models/open-points"
import { OrderOps, OrderOpsHistory } from "./models/order-ops"
import { OrderCancellation } from "./models/cancellation"
import { CounterSale } from "./models/counter-sale"
import { ReconciliationRun } from "./models/reconciliation-run"
import { CartStoreCredit, PayoutAccount, StoreCreditAccount } from "./models/store-credit"

/** Owns the tables. Reading and writing are SQL statements in src/orders. */
class OrderOpsModuleService extends MedusaService({
  OrderOps,
  OrderOpsHistory,
  MoneyLedger,
  PaymentBalance,
  InvoiceSeries,
  InvoiceNumber,
  CheckoutException,
  RefundRequest,
  ReconciliationRun,
  OrderCancellation,
  CounterSale,
  StoreCreditAccount,
  CartStoreCredit,
  PayoutAccount,
}) {}

export default OrderOpsModuleService
