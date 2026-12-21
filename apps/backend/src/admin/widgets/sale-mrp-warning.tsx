import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminPriceList, DetailWidgetProps } from "@medusajs/framework/types"
import { Alert } from "@medusajs/ui"

import { formatINR } from "../../lib/money"
import { useLoad } from "../lib/api"
import { Problem } from "../lib/fields"

type Warning = { variant_id: string; product_code: string; mrp: number; lowest_mrp_30_days: number }

/** A sale on a piece whose MRP was raised just before it looks like a fake discount (PRD §21, Task 3.4). */
const SaleMrpWarning = ({ data: list }: DetailWidgetProps<AdminPriceList>) => {
  const { data, error } = useLoad<{ warnings: Warning[] }>(
    `/catalogue/inflated-mrp?price_list_id=${list.id}`,
  )
  if (error) return <Problem text={error} />
  if (!data?.warnings.length) return null
  return (
    <Alert variant="warning">
      <p>
        The MRP of these pieces was raised in the 30 days before this sale. The discount can look
        bigger than it really is, which the rules on misleading prices forbid. Please check them
        before the sale starts.
      </p>
      <ul className="mt-2 list-disc pl-4">
        {data.warnings.map((w) => (
          <li key={w.variant_id}>
            {w.product_code}: MRP {formatINR(w.lowest_mrp_30_days)} → {formatINR(w.mrp)}
          </li>
        ))}
      </ul>
    </Alert>
  )
}

export const config = defineWidgetConfig({ zone: "price_list.details.before" })

export default SaleMrpWarning
