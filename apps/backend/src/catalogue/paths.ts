import type { MedusaContainer } from "@medusajs/framework/types"

import { categoryPath, productPath } from "../lib/catalogue"
import { sqlFrom } from "../lib/db"
import { REDIRECTS_MODULE } from "../modules/redirects"
import type RedirectsModuleService from "../modules/redirects/service"
import type { EntityType, PathChange } from "../modules/redirects/service"

export type EntityPath = { type: EntityType; id: string; path: string }

export async function productPaths(
  container: MedusaContainer,
  productIds: string[],
): Promise<EntityPath[]> {
  const rows = await sqlFrom(container)<{ id: string; handle: string }>(
    "select id, handle from product where id = any(?) and deleted_at is null",
    [productIds],
  )
  return rows.map((row) => ({ type: "product", id: row.id, path: productPath(row.handle) }))
}

/** All category addresses. A new handle for "Necklace Sets" also moves every sub-category below it. */
export async function categoryPaths(container: MedusaContainer): Promise<EntityPath[]> {
  const rows = await sqlFrom(container)<{ id: string; handle: string; parent: string | null }>(
    "select id, handle, parent_category_id as parent from product_category where deleted_at is null",
  )
  const byId = new Map(rows.map((row) => [row.id, row]))
  return rows.map((row) => {
    const handles = [row.handle]
    let parent = row.parent ? byId.get(row.parent) : undefined
    while (parent && handles.length < 10) {
      handles.unshift(parent.handle)
      parent = parent.parent ? byId.get(parent.parent) : undefined
    }
    return { type: "category", id: row.id, path: categoryPath(handles) }
  })
}

/** Notes current addresses and adds a 301 for every one that changed. */
export async function recordPaths(
  container: MedusaContainer,
  paths: EntityPath[],
  by: string | null = null,
): Promise<PathChange[]> {
  const redirects = container.resolve<RedirectsModuleService>(REDIRECTS_MODULE)
  const changes: PathChange[] = []
  try {
    for (const path of paths) {
      const change = await redirects.recordPath(path.type, path.id, path.path, by)
      if (change) changes.push(change)
    }
  } catch (error) {
    await undoPaths(container, changes)
    throw error
  }
  return changes
}

export async function undoPaths(container: MedusaContainer, changes: PathChange[]): Promise<void> {
  const redirects = container.resolve<RedirectsModuleService>(REDIRECTS_MODULE)
  for (const change of [...changes].reverse()) await redirects.undoPathChange(change)
}
