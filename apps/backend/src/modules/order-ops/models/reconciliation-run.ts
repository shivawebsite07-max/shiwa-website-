import { model } from "@medusajs/framework/utils"

/** One run of a check that compares our books with somebody else's (Task 6.7; PRD §10, §11; ADR 0029). Ids and numbers only. */
export const ReconciliationRun = model.define(
  { name: "reconciliationRun", tableName: "reconciliation_run" },
  {
    id: model.id({ prefix: "rrun" }).primaryKey(),
    kind: model.enum([
      "payments",
      "payments_week",
      "stock",
      "shipments",
      "refunds",
      "cod_remittance",
      "settlements",
      "disputes",
    ]),
    status: model.enum(["running", "done", "failed"]).default("running"),
    finished_at: model.dateTime().nullable(),
    /** What was looked at, what was put right, and what a person must look at */
    checked: model.number().default(0),
    fixed: model.number().default(0),
    mismatches: model.number().default(0),
    /** For example { "missing": ["pay_…"] } */
    details: model.json().nullable(),
    error: model.text().nullable(),
  },
)
