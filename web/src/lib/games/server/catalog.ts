// Skin catalog, synced from Community Dragon and cached in SQLite.
//
// One fetch of CommunityDragon's skins.json covers every champion's skins
// with complete per-skin art (splash / tile / loadscreen / uncentered) -
// including the newest skins Data Dragon's splash CDN lacks. Champion id and
// display name come from Data Dragon's champion.json, whose patch number is
// the asset_version stamped on every game event. Version-aware: a future cron
// only needs to call ensureCatalog() on a schedule.

import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import type {
  CatalogChampionEntry,
  CatalogSkinEntry,
  CatalogState,
  ChampionsCatalogState,
  ChampionWardrobeState,
  SkinsCatalogState,
} from '../types'
import { kebab, skinSlug } from '../slug'
import { getDb } from './db'
import { puzzleDay } from './daily'
import { factsFor, skinSets } from './facts'
import { catalogEloIndex } from './rankings'
import { bumpCatalogVersion, cachedSync, getCatalogVersion, getRatingVersion } from './snapshotCache'

const CATALOG_TTL_MS = 5 * 60_000

const DD = 'https://ddragon.leagueoflegends.com'
const CDRAGON =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default'
// Re-check the versions endpoint at most this often while a catalog exists.
const SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000
// Forces a one-time re-import when the INGEST changes without a League patch
// bump (e.g. the Data Dragon → Community Dragon art switch). Without it a
// catalog already at the current patch - on a persistent volume - never
// rebuilds. Bump whenever the stored art/columns must be regenerated.
const CATALOG_REV = 'cdragon-1'

export interface CatalogSkin {
  id: string
  championId: string
  championName: string
  num: number
  name: string
  splashUrl: string
  tileUrl: string
  loadscreenUrl: string
  uncenteredSplashUrl: string
}

// Data Dragon champion summary - key (numeric, as string) → id + display name.
interface DDragonChampion {
  id: string
  key: string
  name: string
}

// CommunityDragon skin entry (only the fields we read).
interface CDragonSkin {
  id: number
  isBase: boolean
  name: string
  splashPath: string | null
  uncenteredSplashPath: string | null
  tilePath: string | null
  loadScreenPath: string | null
}

// Turn a CommunityDragon asset path into a CDN URL. Paths look like
// "/lol-game-data/assets/ASSETS/Characters/Aatrox/.../x.jpg"; the CDN serves
// them lowercased under the global/default root. The host is never lowercased.
function cdragonAsset(path: string | null | undefined): string {
  if (!path) return ''
  return CDRAGON + path.replace(/^\/lol-game-data\/assets/i, '').toLowerCase()
}

export function getMeta(db: DatabaseSync, k: string): string | null {
  const row = db.prepare('SELECT v FROM catalog_meta WHERE k = ?').get(k) as
    | { v: string }
    | undefined
  return row?.v ?? null
}

export function setMeta(db: DatabaseSync, k: string, v: string): void {
  db.prepare(
    'INSERT INTO catalog_meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v',
  ).run(k, v)
}

function skinCount(db: DatabaseSync): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM catalog_skins').get() as {
    c: number
  }
  return row.c
}

// Upstream fetch budget, per request. Riot's and CommunityDragon's CDNs answer
// in well under a second; anything slower is an outage, not a slow day.
const FETCH_TIMEOUT_MS = 5000
// After a failed sync, wait this long before the next attempt so an outage
// doesn't put three upstream fetches on every SSR hit. A stale catalog can
// afford the full wait; an EMPTY one retries sooner - the site is unusable
// until the first import lands.
const RETRY_COOLDOWN_MS = 10 * 60_000
const COLD_RETRY_COOLDOWN_MS = 30_000
const FAILED_AT_KEY = 'catalog_sync_failed_at'
// An import must carry at least this many skins, and when replacing an
// existing catalog at least this share of its size. A truncated or half-empty
// upstream payload then fails the sync and the stored rows stay intact.
export const MIN_CATALOG_ROWS = 100
export const MIN_CATALOG_RATIO = 0.85

// One refresh per database at a time: concurrent requests share it.
const inFlight = new WeakMap<DatabaseSync, Promise<string>>()

function recentFailure(db: DatabaseSync, cooldownMs: number): boolean {
  const failedAt = Date.parse(getMeta(db, FAILED_AT_KEY) ?? '')
  return Number.isFinite(failedAt) && Date.now() - failedAt < cooldownMs
}

// Make sure the catalog exists and is reasonably fresh. Returns the Data
// Dragon patch version the catalog was built from (the asset_version stamped
// on every game event).
//
// Stale-while-revalidate: once a catalog exists, a due re-check never blocks
// the request - the stored version is returned at once and the sync runs in
// the background (deduplicated, and skipped during the post-failure cooldown).
// Only an empty catalog waits on Riot, since there is nothing to serve.
export async function ensureCatalog(db: DatabaseSync): Promise<string> {
  const version = getMeta(db, 'dd_version')
  const syncedAt = getMeta(db, 'synced_at')
  const populated = skinCount(db) > 0
  const revCurrent = getMeta(db, 'catalog_rev') === CATALOG_REV

  if (populated && version) {
    const fresh =
      revCurrent && syncedAt && Date.now() - Date.parse(syncedAt) < SYNC_INTERVAL_MS
    if (!fresh && !inFlight.has(db) && !recentFailure(db, RETRY_COOLDOWN_MS)) {
      refreshCatalog(db).catch((err) => {
        console.warn(`catalog sync failed, serving stale ${version}:`, err)
      })
    }
    return version
  }

  if (recentFailure(db, COLD_RETRY_COOLDOWN_MS)) {
    // A refresh already underway still gets to finish for this caller.
    const pending = inFlight.get(db)
    if (pending) return pending
    throw new Error('Could not load the skin catalog: upstream sync failed recently, retrying shortly.')
  }
  return refreshCatalog(db)
}

// Run (or join) the catalog sync for this database. Resolves to the synced
// patch version; rejects - after stamping the failure cooldown - if Riot or
// CommunityDragon is unreachable or returns something unusable.
export function refreshCatalog(db: DatabaseSync): Promise<string> {
  const pending = inFlight.get(db)
  if (pending) return pending
  const run = syncCatalog(db).finally(() => inFlight.delete(db))
  inFlight.set(db, run)
  return run
}

async function syncCatalog(db: DatabaseSync): Promise<string> {
  try {
    const version = getMeta(db, 'dd_version')
    const populated = skinCount(db) > 0
    const revCurrent = getMeta(db, 'catalog_rev') === CATALOG_REV
    const versions = (await ddJson(`${DD}/api/versions.json`)) as string[]
    const latest = Array.isArray(versions) ? versions[0] : undefined
    if (!latest || typeof latest !== 'string') throw new Error('empty versions list')

    // The skin list comes from Community Dragon, which updates on its own
    // clock: a patch's new skins can land there hours after Data Dragon's
    // version bumps, and entries get added or dropped mid-patch. Keying the
    // re-import on the version alone froze the catalog with whatever CDragon
    // held the first time each version was seen - production ran a patch
    // behind on two skins while the Go API, synced later, had them. So the
    // fetch happens every check and the import is keyed on the CONTENT: the
    // set of importable ids, fingerprinted.
    const [champData, skins] = await Promise.all([
      ddJson(`${DD}/cdn/${latest}/data/en_US/champion.json`) as Promise<{
        data: Record<string, DDragonChampion>
      }>,
      ddJson(`${CDRAGON}/v1/skins.json`) as Promise<Record<string, CDragonSkin>>,
    ])
    if (!champData || typeof champData.data !== 'object' || champData.data === null) {
      throw new Error('malformed champion.json')
    }
    if (!skins || typeof skins !== 'object') throw new Error('malformed skins.json')
    const fingerprint = catalogFingerprint(champData.data, skins)
    if (
      latest !== version ||
      !populated ||
      !revCurrent ||
      fingerprint !== getMeta(db, 'catalog_fingerprint')
    ) {
      replaceCatalog(db, champData.data, skins)
      setMeta(db, 'dd_version', latest)
      setMeta(db, 'catalog_rev', CATALOG_REV)
      setMeta(db, 'catalog_fingerprint', fingerprint)
    }
    setMeta(db, 'synced_at', new Date().toISOString())
    db.prepare('DELETE FROM catalog_meta WHERE k = ?').run(FAILED_AT_KEY)
    return latest
  } catch (err) {
    try {
      setMeta(db, FAILED_AT_KEY, new Date().toISOString())
    } catch {
      /* database gone (shutdown/test teardown) - nothing to stamp */
    }
    throw new Error(
      `Could not load the skin catalog: ${err instanceof Error ? err.message : err}`,
    )
  }
}

async function ddJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  const res = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!res.ok) throw new Error(`${url} → ${res.status}`)
  return res.json()
}

// Champion key (numeric) → { id, display name }.
function championsByKey(
  champions: Record<string, DDragonChampion>,
): Map<number, { id: string; name: string }> {
  const byKey = new Map<number, { id: string; name: string }>()
  for (const c of Object.values(champions)) {
    byKey.set(Number(c.key), { id: c.id, name: c.name })
  }
  return byKey
}

type CatalogRow = [string, string, string, number, string, string, string, string, string]

// The rows an upstream payload would import, one per skin id (a repeated id
// keeps its first entry - the table's primary key could only hold one), for
// every skin whose champion Data Dragon lists. Shared by the fingerprint and
// the import so the two can never disagree about what "the catalog" is.
function importableRows(
  champions: Record<string, DDragonChampion>,
  skins: Record<string, CDragonSkin>,
): CatalogRow[] {
  const byKey = championsByKey(champions)
  const rows = new Map<string, CatalogRow>()
  for (const skin of Object.values(skins)) {
    if (!skin || typeof skin.id !== 'number' || typeof skin.name !== 'string') continue
    const id = String(skin.id)
    if (rows.has(id)) continue
    // skin.id = championKey * 1000 + num. Base skins (num 0) are kept in
    // the catalog but excluded from guess pools by allCatalogSkins.
    const champ = byKey.get(Math.floor(skin.id / 1000))
    if (!champ) continue // a champion Data Dragon doesn't list this patch
    const splash = cdragonAsset(skin.splashPath)
    rows.set(id, [
      id,
      champ.id,
      champ.name,
      skin.id % 1000,
      skin.name,
      splash,
      cdragonAsset(skin.tilePath) || splash,
      cdragonAsset(skin.loadScreenPath) || splash,
      cdragonAsset(skin.uncenteredSplashPath) || splash,
    ])
  }
  return [...rows.values()]
}

// A stable digest of what replaceCatalog would import: every skin id, its
// name (renames must re-import too) and its splash URL (so repaired artwork
// re-imports). Same rows as the import, so a difference means the stored
// catalog is behind the upstream one and nothing else.
export function catalogFingerprint(
  champions: Record<string, DDragonChampion>,
  skins: Record<string, CDragonSkin>,
): string {
  const entries = importableRows(champions, skins)
    .map((r) => `${r[0]}:${r[4]}:${r[5]}`)
    .sort()
  return createHash('sha1').update(entries.join('\n')).digest('hex')
}

function replaceCatalog(
  db: DatabaseSync,
  champions: Record<string, DDragonChampion>,
  skins: Record<string, CDragonSkin>,
): void {
  // Build every row first: the size check must pass BEFORE the delete. Only
  // distinct skins WITH artwork count toward the floor, so a payload padded
  // with repeated ids or blank art can't pass as a full catalog.
  const rows = importableRows(champions, skins)
  const usable = rows.filter((r) => r[5] !== '').length
  const existingCount = skinCount(db)
  const floor = Math.max(
    MIN_CATALOG_ROWS,
    existingCount > 0 ? Math.floor(existingCount * MIN_CATALOG_RATIO) : 0,
  )
  if (usable < floor) {
    throw new Error(
      `catalog import refused: ${usable} skins with artwork matched, need at least ${floor} (have ${existingCount})`,
    )
  }

  const insert = db.prepare(
    `INSERT OR REPLACE INTO catalog_skins
       (id, champion_id, champion_name, num, name,
        splash_url, tile_url, loadscreen_url, uncentered_splash_url)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM catalog_skins')
    for (const row of rows) insert.run(...row)
    db.exec('COMMIT')
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw err
  }
  // After the commit, outside the try: a failure here must not ROLLBACK a
  // transaction that already landed.
  bumpCatalogVersion(db)
}

const SKIN_COLUMNS = `id, champion_id AS championId, champion_name AS championName,
   num, name, splash_url AS splashUrl, tile_url AS tileUrl,
   loadscreen_url AS loadscreenUrl, uncentered_splash_url AS uncenteredSplashUrl`

// ─── the counts every public page prints ────────────────────────────────────
//
// One definition each, here, and every surface reads it from here: the home
// page counters, /skins, /champions, the champion pages, the ranking slices,
// /methodology and the dossiers. The Go API's Postgres catalog is NOT a
// source for any public count - it carries base looks (num 0) and syncs on
// its own schedule, and production printed 2,116 / 1,943 / 1,941 for what
// readers took to be one number until every page was routed through here.
//
// "Skin" means a skin someone can own: catalog rows with num != 0. The base
// look (num 0) stays in the table for direct lookups and the Tier Drop
// baseline, and is never counted.

// Skins in the catalog, base looks excluded. The denominator /skins, the
// methodology page and the dossier's coverage bar all print.
export function catalogSkinTotal(db: DatabaseSync): number {
  return cachedSync(db, 'catalogSkinTotal', getCatalogVersion(db), CATALOG_TTL_MS, () => {
    const row = db
      .prepare('SELECT COUNT(*) AS c FROM catalog_skins WHERE num != 0')
      .get() as { c: number }
    return row.c
  })
}

// Champions with at least one ownable skin - the same set /champions lists
// and the sitemap walks.
export function championCount(db: DatabaseSync): number {
  return cachedSync(db, 'championCount', getCatalogVersion(db), CATALOG_TTL_MS, () => {
    const row = db
      .prepare(
        'SELECT COUNT(DISTINCT champion_id) AS c FROM catalog_skins WHERE num != 0',
      )
      .get() as { c: number }
    return row.c
  })
}

export interface RosterEntry {
  championId: string
  championName: string
  // The base look's splash, the roster card art. Falls back to the first
  // skin's when a champion somehow has no num 0 row.
  splashUrl: string
  // Ownable skins - exactly championSkins(db, championId).length.
  skinCount: number
}

// The champion directory: one row per champion, base splash, and the count
// the champion page will print. Derived in one statement from the same
// num != 0 rule so the two cannot disagree.
export function championRoster(db: DatabaseSync): RosterEntry[] {
  return cachedSync(db, 'championRoster', getCatalogVersion(db), CATALOG_TTL_MS, () => {
    const rows = db
      .prepare(
        `SELECT champion_id AS championId,
                MAX(champion_name) AS championName,
                COALESCE(MAX(CASE WHEN num = 0 THEN splash_url END),
                         MIN(splash_url)) AS splashUrl,
                SUM(num != 0) AS skinCount
           FROM catalog_skins
          GROUP BY champion_id
         HAVING skinCount > 0
          ORDER BY champion_id`,
      )
      .all() as unknown as RosterEntry[]
    for (const row of rows) Object.freeze(row)
    return rows
  }).slice()
}

export function getCatalogSkin(
  db: DatabaseSync,
  skinId: string,
): CatalogSkin | null {
  const row = db
    .prepare(`SELECT ${SKIN_COLUMNS} FROM catalog_skins WHERE id = ?`)
    .get(skinId) as unknown as CatalogSkin | undefined
  return row ?? null
}

// Skins eligible for play surfaces. Base skins (num 0) live in the catalog
// for direct lookups but are never dealt into guess/battle pools.
export function allCatalogSkins(db: DatabaseSync): CatalogSkin[] {
  return cachedSync(db, 'allCatalogSkins', getCatalogVersion(db), CATALOG_TTL_MS, () => {
    const rows = db
      .prepare(
        `SELECT ${SKIN_COLUMNS} FROM catalog_skins
         WHERE num != 0 ORDER BY champion_id, num`,
      )
      .all() as unknown as CatalogSkin[]
    for (const row of rows) Object.freeze(row)
    return rows
  }).slice()
}

// One champion's wardrobe, base look excluded and in release order - the same
// set /skins, the battle pool and the champion page count, so a dossier's
// sibling links can never disagree with the champion page linking to it.
export function championSkins(
  db: DatabaseSync,
  championId: string,
): CatalogSkin[] {
  return db
    .prepare(
      `SELECT ${SKIN_COLUMNS} FROM catalog_skins
       WHERE champion_id = ? AND num != 0 ORDER BY num`,
    )
    .all(championId) as unknown as CatalogSkin[]
}

// ─── the catalog door ───────────────────────────────────────────────────────

function toEntry(
  skin: CatalogSkin,
  standing: { rating: number; rank: number } | undefined,
): CatalogSkinEntry {
  const facts = factsFor(skin.id)
  return {
    id: skin.id,
    num: skin.num,
    name: skin.name,
    slug: skinSlug(skin.name, skin.id),
    championId: skin.championId,
    championName: skin.championName,
    splashUrl: skin.splashUrl,
    cost: facts?.cost ?? null,
    release: facts?.release ?? null,
    rarity: facts?.rarity ?? null,
    availability: facts?.availability ?? null,
    sets: skinSets(skin.id),
    rating: standing ? Math.round(standing.rating) : null,
    rank: standing?.rank ?? null,
  }
}

// All three views share the same ownable skins, global ranks and puzzle day.
// Keep the per-champion lookup server-side, out of both directory responses.
async function enrichedCatalog() {
  const db = getDb()
  await ensureCatalog(db)
  const day = puzzleDay()
  const version = `${getCatalogVersion(db)}:${getRatingVersion(db)}:${day}`
  return cachedSync(db, 'enrichedCatalog', version, 30_000, () => {
    const todayMs = Date.parse(`${day}T00:00:00Z`)
    const standings = new Map(catalogEloIndex().map((row) => [row.skinId, row]))
    const lineCounts = new Map<string, number>()
    const years = new Set<string>()
    const wardrobes = new Map<string, Pick<ChampionWardrobeState, 'skins' | 'drought'>>()
    const champions = championRoster(db).map<CatalogChampionEntry>((row) => {
      wardrobes.set(row.championId, { skins: [], drought: null })
      return { ...row, ratedCount: 0, topSkin: null, droughtDays: null, lastSkinDate: null }
    })
    const byId = new Map(champions.map((champion) => [champion.championId, champion]))

    const skins = allCatalogSkins(db).map((row) => {
      const skin = toEntry(row, standings.get(row.id))
      const champion = byId.get(skin.championId)!
      const wardrobe = wardrobes.get(skin.championId)!
      wardrobe.skins.push(skin)

      const { id, name, slug, rating, rank, release } = skin
      if (rating !== null && rank !== null) {
        champion.ratedCount++
        if (!champion.topSkin || rank < champion.topSkin.rank) {
          champion.topSkin = { id, name, slug, rating, rank }
        }
      }

      // Like droughtIndex, keep the first skin in catalog order on a tie.
      if (release) {
        years.add(release.slice(0, 4))
        if (!champion.lastSkinDate || release > champion.lastSkinDate) {
          const releasedMs = Date.parse(`${release}T00:00:00Z`)
          const days = Math.max(0, Math.floor((todayMs - releasedMs) / 86_400_000))
          champion.lastSkinDate = release
          champion.droughtDays = days
          wardrobe.drought = { days, lastSkinName: name, lastSkinSlug: slug, lastSkinDate: release }
        }
      }
      for (const set of skin.sets) lineCounts.set(set, (lineCounts.get(set) ?? 0) + 1)
      return skin
    })

    const skinLines = [...lineCounts]
      .map(([name, count]) => ({ slug: kebab(name), name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    return { champions, skins, skinLines, years: [...years].sort().reverse(), wardrobes }
  })
}

export async function catalogState(): Promise<CatalogState> {
  const { champions, skins } = await enrichedCatalog()
  return { champions: champions.slice(), skins: skins.slice() }
}

export async function championsCatalogState(): Promise<ChampionsCatalogState> {
  const { champions, skins } = await enrichedCatalog()
  return { champions: champions.slice(), totalSkins: skins.length }
}

export async function skinsCatalogState(): Promise<SkinsCatalogState> {
  const { champions, skins, skinLines, years } = await enrichedCatalog()
  return {
    skins: skins.slice(),
    championCount: champions.length,
    skinLines: skinLines.slice(),
    years: years.slice(),
  }
}

// One champion's wardrobe, resolved case-insensitively (the route redirects
// to the lowercase id). Null when the catalog has no such champion.
export async function championWardrobe(
  championId: string,
): Promise<ChampionWardrobeState | null> {
  const db = getDb()
  const { wardrobes } = await enrichedCatalog()
  const row = db
    .prepare(
      'SELECT champion_id AS championId FROM catalog_skins WHERE LOWER(champion_id) = LOWER(?) LIMIT 1',
    )
    .get(championId) as { championId: string } | undefined
  if (!row) return null
  const wardrobe = wardrobes.get(row.championId)
  const skins = wardrobe?.skins.slice() ?? []
  const base = championBaseSkin(db, row.championId)
  return {
    championId: row.championId,
    championName: base?.championName ?? skins[0]?.championName ?? row.championId,
    splashUrl: base?.splashUrl ?? skins[0]?.splashUrl ?? null,
    skins,
    drought: wardrobe?.drought ?? null,
  }
}

// A champion's base (num 0) skin — the default look. The Tier List uses it
// as a baseline anchor for champion boards; the champion page as hero art.
export function championBaseSkin(
  db: DatabaseSync,
  championId: string,
): CatalogSkin | null {
  const row = db
    .prepare(`SELECT ${SKIN_COLUMNS} FROM catalog_skins WHERE champion_id = ? AND num = 0`)
    .get(championId) as unknown as CatalogSkin | undefined
  return row ?? null
}

// Every base (num 0) skin — used by the Tier List's champion-board candidate
// generation so coverage scoring and board hashes include the baseline.
export function baseCatalogSkins(db: DatabaseSync): CatalogSkin[] {
  return db
    .prepare(`SELECT ${SKIN_COLUMNS} FROM catalog_skins WHERE num = 0 ORDER BY champion_id`)
    .all() as unknown as CatalogSkin[]
}
