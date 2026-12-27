/**
 * Has the courier paid us the cash of our delivered orders? (Task 7.1; PRD §10, §11; ADR 0034.) Every night: orders that were delivered longer
 * ago than the setting says and whose cash hasn't arrived in full. The owner hears of them once a day until it has.
 */
import type { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sqlFrom } from "../lib/db"
import { formatINR, type Paise } from "../lib/money"
import { alertOwner } from "../lib/owner-alerts"
import { getSetting } from "../settings"
import { recordRun, type Found } from "./runs"

/** So many are named in the alert; all are in the run's details */
const NAMED = 10

export const checkCodRemittance = (container: MedusaContainer): Promise<Found | null> =>
  recordRun(container, "cod_remittance", async () => {
    const { cod_remittance_days: days } = await getSetting(container, "cod")
    const orders = await sqlFrom(container)<{
      order_id: string
      number: number | null
      delivered: Date
      owed: Paise
    }>(
      `select l.order_id, o.display_id as number, min(l.occurred_at) filter (where l.type = 'cod_receivable') as delivered,
         sum(case l.direction when '+' then l.amount_paise else -l.amount_paise end)::float8 as owed
       from money_ledger l left join "order" o on o.id = l.order_id
       where l.type in ('cod_receivable', 'cod_remitted') group by l.order_id, o.display_id order by delivered, l.order_id`,
    )
    const oldest = Date.now() - days * 24 * 60 * 60 * 1000
    const late = orders.filter(({ owed, delivered }) => owed > 0 && delivered.getTime() < oldest)
    if (late.length > 0) {
      const sum = late.reduce((total, { owed }) => total + owed, 0)
      const names = late.slice(0, NAMED).map(({ number, order_id }) => `#${number ?? order_id}`)
      await alertOwner(container.resolve<Logger>(ContainerRegistrationKeys.LOGGER), {
        severity: "warning",
        key: "cod-remittance",
        title: `Cash from couriers is late: ${formatINR(sum)}`,
        details: `${late.length} orders were delivered more than ${days} days ago, but the courier hasn't paid all their cash: ${names.join(", ")}${late.length > NAMED ? " and more" : ""}.`,
      })
    }
    return {
      checked: orders.length,
      fixed: 0,
      mismatches: late.length,
      details: {
        late: late.map(({ order_id, owed }) => ({ order_id, owed_paise: owed })),
      },
    }
  })
