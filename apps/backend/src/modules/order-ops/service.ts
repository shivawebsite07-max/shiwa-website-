import { MedusaService } from "@medusajs/framework/utils"

import { InvoiceNumber, InvoiceSeries, MoneyLedger, PaymentBalance } from "./models/money"
import { CheckoutException, RefundRequest } from "./models/open-points"
import { OrderOps, OrderOpsHistory } from "./models/order-ops"
import { OrderCancellation } from "./models/cancellation"
import { CounterSale } from "./models/counter-sale"
import { PaymentDispute, SettlementItem } from "./models/disputes"
import { ReconciliationRun } from "./models/reconciliation-run"
import {
  PackedPiece,
  PackingRecord,
  ProofFile,
  ReturnExchange,
  ReturnPiece,
  ReturnRequest,
} from "./models/returns"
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
  PackingRecord,
  PackedPiece,
  ProofFile,
  ReturnRequest,
  ReturnPiece,
  ReturnExchange,
  PaymentDispute,
  SettlementItem,
}) {}

export default OrderOpsModuleService
