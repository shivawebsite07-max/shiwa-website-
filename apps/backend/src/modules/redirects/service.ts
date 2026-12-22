import type { Context } from "@medusajs/framework/types"
import {
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
  generateEntityId,
} from "@medusajs/framework/utils"

import Redirect from "./models/redirect"
import UrlPath from "./models/url-path"
import { normalisePath } from "./paths"

type SqlManager = { execute: <T = unknown>(sql: string, values?: unknown[]) => Promise<T> }
type RedirectRow = { from_path: string; to_path: string; status: number; created_by: string }
export type EntityType = "product" | "category"

/** What a path change replaced, so a failed workflow can put it back. */
export type PathChange = {
  entity_type: EntityType
  entity_id: string
  old_path: string | null
  new_path: string
  redirects_before: RedirectRow[]
}

class RedirectsModuleService extends MedusaService({ Redirect, UrlPath }) {
  /**
   * Notes the current address of a product or category. If it had another one, a 301 from the old address is
   * added. Returns null when nothing changed.
   */
  @InjectTransactionManager()
  async recordPath(
    entityType: EntityType,
    entityId: string,
    path: string,
    by: string | null = null,
    @MedusaContext() context: Context = {},
  ): Promise<PathChange | null> {
    const sql = context.transactionManager as unknown as SqlManager
    const newPath = normalisePath(path)
    await this.lock(sql)
    const [current] = await sql.execute<{ path: string }[]>(
      "select path from shop_url_path where entity_type = ? and entity_id = ?",
      [entityType, entityId],
    )
    if (current?.path === newPath) return null
    const oldPath = current?.path ?? null
    const before = await sql.execute<RedirectRow[]>(
      `select from_path, to_path, status, created_by from shop_redirect
       where from_path = any(array[?, ?]::text[]) or to_path = ?`,
      [oldPath ?? newPath, newPath, oldPath ?? newPath],
    )

    // Medusa keeps handles unique, so anyone else still listed at this address has moved or was deleted
    await sql.execute(
      "delete from shop_url_path where path = ? and not (entity_type = ? and entity_id = ?)",
      [newPath, entityType, entityId],
    )
    await sql.execute(
      `insert into shop_url_path (id, entity_type, entity_id, path) values (?, ?, ?, ?)
       on conflict (entity_type, entity_id) where deleted_at is null
         do update set path = excluded.path, updated_at = now()`,
      [generateEntityId(undefined, "upath"), entityType, entityId, newPath],
    )
    if (oldPath) await this.writeRedirect(sql, oldPath, newPath, by ?? "system")
    // A page now lives here, so it must not redirect away
    else await sql.execute("delete from shop_redirect where from_path = ?", [newPath])

    return {
      entity_type: entityType,
      entity_id: entityId,
      old_path: oldPath,
      new_path: newPath,
      redirects_before: before,
    }
  }

  @InjectTransactionManager()
  async undoPathChange(change: PathChange, @MedusaContext() context: Context = {}): Promise<void> {
    const sql = context.transactionManager as unknown as SqlManager
    await this.lock(sql)
    if (change.old_path) {
      await sql.execute(
        "update shop_url_path set path = ?, updated_at = now() where entity_type = ? and entity_id = ?",
        [change.old_path, change.entity_type, change.entity_id],
      )
    } else {
      await sql.execute("delete from shop_url_path where entity_type = ? and entity_id = ?", [
        change.entity_type,
        change.entity_id,
      ])
    }
    await sql.execute("delete from shop_redirect where from_path = any(array[?, ?]::text[])", [
      change.old_path ?? change.new_path,
      change.new_path,
    ])
    for (const row of change.redirects_before) {
      await sql.execute(
        `insert into shop_redirect (id, from_path, to_path, status, created_by) values (?, ?, ?, ?, ?)
         on conflict (from_path) where deleted_at is null do update set to_path = excluded.to_path`,
        [
          generateEntityId(undefined, "redir"),
          row.from_path,
          row.to_path,
          row.status,
          row.created_by,
        ],
      )
    }
  }

  /** The page is gone. Its old addresses keep pointing at it, so they answer 404 like the page itself. */
  @InjectTransactionManager()
  async forgetEntity(
    entityType: EntityType,
    entityId: string,
    @MedusaContext() context: Context = {},
  ): Promise<void> {
    const sql = context.transactionManager as unknown as SqlManager
    await sql.execute("delete from shop_url_path where entity_type = ? and entity_id = ?", [
      entityType,
      entityId,
    ])
  }

  /** A redirect added by hand in admin. Refuses loops, and always stores the final address (no chains). */
  @InjectTransactionManager()
  async addRedirect(
    from: string,
    to: string,
    by: string,
    @MedusaContext() context: Context = {},
  ): Promise<{ from_path: string; to_path: string }> {
    const sql = context.transactionManager as unknown as SqlManager
    const fromPath = normalisePath(from)
    const wanted = normalisePath(to)
    await this.lock(sql)
    const [live] = await sql.execute<unknown[]>("select 1 from shop_url_path where path = ?", [
      fromPath,
    ])
    if (live) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${fromPath} is a live page, so it can't redirect somewhere else.`,
      )
    }
    const [next] = await sql.execute<{ to_path: string }[]>(
      "select to_path from shop_redirect where from_path = ?",
      [wanted],
    )
    const toPath = next?.to_path ?? wanted
    if (toPath === fromPath) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${fromPath} → ${wanted} would go round in a circle.`,
      )
    }
    await this.writeRedirect(sql, fromPath, toPath, by)
    return { from_path: fromPath, to_path: toPath }
  }

  /** Where an old address goes now, or null. Always a single hop. */
  async resolvePath(path: string): Promise<{ to_path: string; status: number } | null> {
    const [row] = await this.listRedirects({ from_path: normalisePath(path) }, { take: 1 })
    return row ? { to_path: row.to_path, status: row.status } : null
  }

  /** `to` is a live page or already final. Keeps the table free of chains and loops. */
  private async writeRedirect(sql: SqlManager, from: string, to: string, by: string) {
    await sql.execute("delete from shop_redirect where from_path = ?", [to])
    await sql.execute(
      "update shop_redirect set to_path = ?, updated_at = now() where to_path = ? and from_path <> ?",
      [to, from, to],
    )
    await sql.execute(
      `insert into shop_redirect (id, from_path, to_path, status, created_by) values (?, ?, ?, 301, ?)
       on conflict (from_path) where deleted_at is null
         do update set to_path = excluded.to_path, updated_at = now()`,
      [generateEntityId(undefined, "redir"), from, to, by],
    )
  }

  /** One change at a time: two renames at the same moment could otherwise make a loop together. */
  private async lock(sql: SqlManager): Promise<void> {
    await sql.execute("select pg_advisory_xact_lock(hashtextextended('shop_redirect', 0))")
  }
}

export default RedirectsModuleService
