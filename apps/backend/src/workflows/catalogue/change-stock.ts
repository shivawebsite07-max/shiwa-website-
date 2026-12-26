/**
 * The import changes the stock by a difference and inside the lock on the piece, like everything that sells it (ADR 0027). A sale in the same
 * second isn't written over: the sheet says 5 instead of 3, one is sold meanwhile, and 4 are left.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"

import { LockBusy, withStockLocks } from "../../checkout/stock"
import { sqlFrom } from "../../lib/db"

export type StockChange = { itemId: string; locationId: string; change: number }

/** Somebody is buying this piece right now. An import can wait longer than a customer */
const TRIES = 5

/** Never below zero: then the last pieces were sold meanwhile. Gives back what was really changed. */
async function changeOne(
  container: MedusaContainer,
  { itemId, locationId, change }: StockChange,
): Promise<StockChange> {
  const work = async () => {
    const [level] = await sqlFrom(container)<{ stocked: number }>(
      `select stocked_quantity::int as stocked from inventory_level
       where inventory_item_id = ? and location_id = ? and deleted_at is null`,
      [itemId, locationId],
    )
    const real = Math.max(change, -(level?.stocked ?? 0))
    if (level && real !== 0) {
      await container
        .resolve(Modules.INVENTORY)
        .adjustInventory([{ inventoryItemId: itemId, locationId, adjustment: real }])
    }
    return { itemId, locationId, change: level ? real : 0 }
  }
  for (let tries = 1; ; tries++) {
    try {
      return await withStockLocks(container, [itemId], work)
    } catch (error) {
      if (!(error instanceof LockBusy) || tries >= TRIES) throw error
    }
  }
}

async function undo(container: MedusaContainer, done: readonly StockChange[]): Promise<void> {
  for (const one of [...done].reverse()) await changeOne(container, { ...one, change: -one.change })
}

export const changeStockStep = createStep(
  "change-stock",
  async (changes: StockChange[], { container }) => {
    const done: StockChange[] = []
    try {
      for (const change of changes) done.push(await changeOne(container, change))
    } catch (error) {
      // A step that fails halfway isn't undone by Medusa, so it tidies up itself
      await undo(container, done)
      throw error
    }
    return new StepResponse(done, done)
  },
  async (done, { container }) => {
    if (done?.length) await undo(container, done)
  },
)
