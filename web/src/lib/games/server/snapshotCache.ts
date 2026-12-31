import type { DatabaseSync, StatementSync } from 'node:sqlite'

type Entry = { version: string; expiresAt: number; value: unknown }
const MAX_ENTRIES = 128
let snapshots = new WeakMap<DatabaseSync, Map<string, Entry>>()
const catalogRevisions = new WeakMap<DatabaseSync, number>()
const catalogQueries = new WeakMap<DatabaseSync, StatementSync>()
const ratingQueries = new WeakMap<DatabaseSync, StatementSync>()

export function bumpCatalogVersion(db: DatabaseSync): void {
  catalogRevisions.set(db, (catalogRevisions.get(db) ?? 0) + 1)
}

export function getCatalogVersion(db: DatabaseSync): string {
  // The revision catches same-size reimports. Count also catches inserts
  // and deletes made directly, outside replaceCatalog.
  let query = catalogQueries.get(db)
  if (!query) {
    query = db.prepare('SELECT COUNT(*) AS n FROM catalog_skins')
    catalogQueries.set(db, query)
  }
  return `${catalogRevisions.get(db) ?? 0}:${query.get()!.n}`
}

export function getRatingVersion(db: DatabaseSync): string {
  let query = ratingQueries.get(db)
  if (!query) {
    // The production event log is game_events. Standalone rating databases
    // may have a dedicated rating_events log. Read only the last primary
    // key. Undo appends a battle_undone event and reverses the ratings.
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
        .all()
        .map((row) => row.name),
    )
    const events = tables.has('rating_events') ? 'rating_events' : 'game_events'
    // A refit can rewrite ratings without changing counts. A connection-wide
    // write counter would also invalidate on every guest's last_seen_at update.
    const refit = tables.has('catalog_meta')
      ? "(SELECT v FROM catalog_meta WHERE k = 'refit_at')"
      : 'NULL'
    const hasRating = db
      .prepare("SELECT 1 FROM pragma_table_info('skin_ratings') WHERE name = 'rating'")
      .get()
    query = db.prepare(`
      SELECT (SELECT COALESCE(MAX(id), 0) FROM ${events}) AS maxId,
             COUNT(*) AS rcnt, COALESCE(SUM(battles), 0) AS rbattles,
             ${hasRating ? 'COALESCE(TOTAL(rating), 0)' : '0'} AS elo, ${refit} AS refit
      FROM skin_ratings
    `)
    ratingQueries.set(db, query)
  }
  const row = query.get()!
  return `${row.maxId}:${row.rcnt}:${row.rbattles}:${row.elo}:${row.refit}`
}

export function cachedSync<T>(
  db: DatabaseSync,
  key: string,
  version: string,
  ttlMs: number,
  compute: () => T,
): T {
  // Never publish an uncommitted snapshot that might be rolled back.
  if (db.isTransaction) return compute()
  let cache = snapshots.get(db)
  if (!cache) {
    cache = new Map()
    snapshots.set(db, cache)
  }
  const hit = cache.get(key)
  if (hit?.version === version && hit.expiresAt > Date.now()) return hit.value as T

  const value = compute()
  cache.delete(key)
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!)
  cache.set(key, { version, expiresAt: Date.now() + ttlMs, value })
  return value
}

export async function cachedAsync<T>(
  db: DatabaseSync,
  key: string,
  version: string,
  ttlMs: number,
  compute: () => Promise<T>,
): Promise<T> {
  // Cache the promise itself so simultaneous callers share the work.
  const pending = cachedSync(db, key, version, ttlMs, compute)
  try {
    return await pending
  } catch (error) {
    const cache = snapshots.get(db)
    if (cache && cache.get(key)?.value === pending) cache.delete(key)
    throw error
  }
}

export function clearSnapshotCache(db?: DatabaseSync): void {
  if (db) snapshots.delete(db)
  else snapshots = new WeakMap()
}
