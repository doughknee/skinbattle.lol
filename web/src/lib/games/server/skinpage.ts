// Skin page engine (server-only): everything one skin's stable URL shows -
// catalog identity, community rating ± uncertainty with rank (uncertainty
// is a feature: low-confidence skins get a "needs more votes" flag, not an
// embarrassment), its standing in its own wardrobe, the rivals either side
// of it, the committed facts, the verdict placing it in the field, and the
// rest of its skin line.
//
// skinPageState is anonymous by construction - no cookie read, no viewer -
// so every visitor gets the same HTML and the edge can cache /skins/$slug.
// The viewer's own take is skinPersonalTake, called from the client after
// hydration. Both strictly read-only: nothing is minted or written on view
// (peekUser refreshes an existing guest's last-seen, nothing more).

import type { DatabaseSync } from 'node:sqlite'
import type {
  SkinLinePeer,
  SkinPageState,
  SkinPeerCard,
  SkinPersonalTake,
} from '../types'
import { getDb } from './db'
import {
  allCatalogSkins,
  catalogSkinTotal,
  championSkins,
  ensureCatalog,
  getCatalogSkin,
  type CatalogSkin,
} from './catalog'
import { peekUser } from './guests'
import { globalRank, ratedCount, RATED_IN_CATALOG, skinVoters } from './ratings'
import { factsFor, skinSets } from './facts'
import { skinAnswerBlock } from '../answer'
import { kebab, skinIdFromSlug, skinSlug } from '../slug'

// Below this many battles the rating is flagged as still calibrating
// ("Early ranking - needs more votes").
export const CALIBRATED_BATTLES = 10

// Sibling skins linked from a dossier. Taken as the NEXT few in release order,
// wrapping past the end of the wardrobe, so every skin appears in exactly this
// many siblings' lists - a fixed "first 8" would orphan everything after the
// eighth. Deterministic either way, which is what a crawler needs.
const RELATED_SKINS = 6

// Same-line skins shown under "More in <line>".
const LINE_PEERS = 6

// "New this patch" window: League patches land ~biweekly, so three weeks
// catches the current drop plus stragglers.
const NEW_WINDOW_MS = 21 * 86_400_000

// Decided once on the server so the cached HTML and the hydrating client
// agree: a render-time Date.now() would flip across the window's edge between
// the edge-cached markup and the browser. A future (pre-announced) date is
// not "new" - it has not landed yet.
export function isNewRelease(release: string | null | undefined, now = Date.now()): boolean {
  if (!release) return false
  const age = now - Date.parse(`${release}T00:00:00Z`)
  return Number.isFinite(age) && age >= 0 && age < NEW_WINDOW_MS
}

interface RatedRow {
  skinId: string
  rating: number
  battles: number
}

// Rating desc, skin id asc on ties - the order the champion ranking prints.
const byRating = (a: RatedRow, b: RatedRow) =>
  b.rating - a.rating || Number(a.skinId) - Number(b.skinId) || a.skinId.localeCompare(b.skinId)

// A champion's rated wardrobe in ranking order, each with its 1-indexed rank
// by the OG card's rule (skins rated strictly higher + 1, so exact ties share
// a rank). Same catalog join and battles > 0 rule as globalRank.
function championStandings(
  db: DatabaseSync,
  championId: string,
): (RatedRow & { rank: number })[] {
  const rows = (
    db
      .prepare(
        `SELECT r.skin_id AS skinId, r.rating AS rating, r.battles AS battles
           ${RATED_IN_CATALOG} AND c.champion_id = ?`,
      )
      .all(championId) as unknown as RatedRow[]
  ).sort(byRating)
  let rank = 0
  return rows.map((row, i) => {
    if (i === 0 || row.rating !== rows[i - 1].rating) rank = i + 1
    return { ...row, rank }
  })
}

function factFields(skinId: string) {
  const f = factsFor(skinId)
  return {
    cost: f?.cost ?? null,
    release: f?.release ?? null,
    rarity: f?.rarity ?? null,
    availability: f?.availability ?? null,
  }
}

function peerCard(
  skin: CatalogSkin,
  row: RatedRow & { rank: number },
): SkinPeerCard {
  return {
    skinId: skin.id,
    name: skin.name,
    slug: skinSlug(skin.name, skin.id),
    splashUrl: skin.splashUrl,
    championName: skin.championName,
    rank: row.rank,
    rating: Math.round(row.rating),
    battles: row.battles,
    ...factFields(skin.id),
  }
}

// Other skins in this skin's primary line, any champion: rated first by
// rating, then the unrated newest first. Global rank, because a line spans
// wardrobes.
function linePeersFor(
  db: DatabaseSync,
  skinId: string,
): SkinPageState['linePeers'] {
  const line = skinSets(skinId)[0]
  if (!line) return null
  const members = allCatalogSkins(db).filter(
    (s) => s.id !== skinId && (factsFor(s.id)?.sets.includes(line) ?? false),
  )
  if (!members.length) return null
  const ratings = new Map(
    (
      db
        .prepare(
          `SELECT r.skin_id AS skinId, r.rating AS rating ${RATED_IN_CATALOG}
             AND r.skin_id IN (SELECT value FROM json_each(?))`,
        )
        .all(JSON.stringify(members.map((s) => s.id))) as unknown as {
        skinId: string
        rating: number
      }[]
    ).map((r) => [r.skinId, r.rating]),
  )
  const release = (s: CatalogSkin) => factsFor(s.id)?.release ?? ''
  const skins: SkinLinePeer[] = [...members]
    .sort((a, b) => {
      const ra = ratings.get(a.id)
      const rb = ratings.get(b.id)
      if (ra !== undefined && rb !== undefined) return rb - ra || Number(a.id) - Number(b.id)
      if (ra !== undefined || rb !== undefined) return ra !== undefined ? -1 : 1
      return release(b).localeCompare(release(a)) || Number(a.id) - Number(b.id)
    })
    .slice(0, LINE_PEERS)
    .map((s) => {
      const rating = ratings.get(s.id)
      return {
        skinId: s.id,
        name: s.name,
        slug: skinSlug(s.name, s.id),
        championName: s.championName,
        splashUrl: s.splashUrl,
        globalRank: rating === undefined ? null : globalRank(db, rating),
        rating: rating === undefined ? null : Math.round(rating),
        cost: factsFor(s.id)?.cost ?? null,
        release: factsFor(s.id)?.release ?? null,
      }
    })
  return { line, lineSlug: kebab(line), skins }
}

export async function skinPageState(
  slugOrId: string,
): Promise<SkinPageState | null> {
  const db: DatabaseSync = getDb()
  await ensureCatalog(db)

  const skinId = skinIdFromSlug(slugOrId)
  if (!skinId) return null
  const skin = getCatalogSkin(db, skinId)
  if (!skin) return null

  const community = db
    .prepare(
      'SELECT rating, uncertainty, battles, wins FROM skin_ratings WHERE skin_id = ? AND battles > 0',
    )
    .get(skinId) as
    | { rating: number; uncertainty: number; battles: number; wins: number }
    | undefined
  const ratedTotal = ratedCount(db)
  const catalogTotal = catalogSkinTotal(db)

  // Head-to-head appearances only: `battles` also counts one appearance per
  // Tier Drop board, while `wins` is head-to-head only, so a win rate over
  // `battles` understates every skin that has been on a board. Same scan
  // skinVoters runs; one skin per render.
  const h2hBattles = community
    ? (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM game_events
              WHERE game = 'quick-battle' AND type = 'battle_voted'
                AND ? IN (json_extract(payload, '$.winnerId'),
                          json_extract(payload, '$.loserId'))`,
          )
          .get(skinId) as { c: number }
      ).c
    : 0

  // Rounded to the integers the page prints, not the raw floats: the verdict
  // and the rating card sit on one screen, and a ±204.6 that printed "±205"
  // beside a sentence saying "±204" is the page arguing with itself. The
  // rounded band is the one a reader can see, so it is the one that decides.
  const rating = community ? Math.round(community.rating) : 0
  const uncertainty = community ? Math.round(community.uncertainty) : 0
  const rank = community ? globalRank(db, community.rating) : 0

  // Heads behind THIS skin's battles - the dossier's own crowd, not its
  // champion's. Queried only when there is something to be behind, and only
  // ever as two counts: no id, no per-person total, no voting history leaves
  // this function, so nothing here can reach the page or its JSON-LD.
  const voters = community ? skinVoters(db, skinId) : { members: 0, guests: 0 }
  const answer = skinAnswerBlock({
    name: skin.name,
    community: community
      ? { rating, uncertainty, battles: community.battles, rank, voters }
      : null,
    rated: ratedTotal,
    total: catalogTotal,
  })

  // The wardrobe, release order, base look excluded - and its ranking.
  const wardrobe = championSkins(db, skin.championId)
  const byId = new Map(wardrobe.map((s) => [s.id, s]))
  const standings = championStandings(db, skin.championId).filter((r) => byId.has(r.skinId))
  const standingOf = new Map(standings.map((r) => [r.skinId, r]))
  const at = standings.findIndex((r) => r.skinId === skinId)
  const card = (i: number) =>
    i >= 0 && i < standings.length
      ? peerCard(byId.get(standings[i].skinId)!, standings[i])
      : null
  const above = at > 0 ? card(at - 1) : null
  const rivals = {
    above,
    below: at >= 0 ? card(at + 1) : null,
    // #1 to beat - by rank, not position: a skin tied at #1 has no one to
    // beat, and when `above` already holds a #1 a second #1 card would repeat
    // the same standing.
    leader: at >= 0 && standings[at].rank > 1 && above?.rank !== 1 ? card(0) : null,
  }

  // Wardrobe neighbours, wrapping - see RELATED_SKINS. A base look (num 0) is
  // not in the wardrobe, so it simply gets no siblings rather than a wrong set.
  const pos = wardrobe.findIndex((s) => s.id === skinId)
  const related =
    pos < 0
      ? []
      : Array.from(
          { length: Math.min(RELATED_SKINS, wardrobe.length - 1) },
          (_, k) => wardrobe[(pos + 1 + k) % wardrobe.length],
        ).map((s) => {
          const standing = standingOf.get(s.id)
          return {
            skinId: s.id,
            name: s.name,
            slug: skinSlug(s.name, s.id),
            splashUrl: s.splashUrl,
            rank: standing?.rank ?? null,
            rating: standing ? Math.round(standing.rating) : null,
            ...factFields(s.id),
          }
        })

  return {
    skinId,
    slug: skinSlug(skin.name, skinId),
    name: skin.name,
    championId: skin.championId,
    championName: skin.championName,
    splashUrl: skin.splashUrl,
    facts: factsFor(skinId),
    isNew: isNewRelease(factsFor(skinId)?.release),
    community: community
      ? {
          rating,
          uncertainty,
          battles: community.battles,
          wins: community.wins,
          h2hBattles,
          rank,
          calibrated: community.battles >= CALIBRATED_BATTLES,
        }
      : null,
    ratedTotal,
    catalogTotal,
    championRank: standingOf.get(skinId)?.rank ?? null,
    championRatedTotal: standings.length,
    championTotal: wardrobe.length,
    votersCount: voters.members + voters.guests,
    answer,
    rivals,
    related,
    linePeers: linePeersFor(db, skinId),
  }
}

// The viewer's own read of one skin, for the strip under the dossier hero.
// null when nobody is known (never mints a guest) or the viewer has never
// battled this skin.
export async function skinPersonalTake(
  skinId: string,
  restoreToken?: string | null,
): Promise<SkinPersonalTake | null> {
  const db: DatabaseSync = getDb()
  const skin = getCatalogSkin(db, skinId)
  if (!skin) return null
  const known = peekUser(db, restoreToken)
  if (!known) return null

  const mine = (
    db
      .prepare(
        `SELECT u.skin_id AS skinId, u.rating AS rating, u.battles AS battles
           FROM user_skin_ratings u
           JOIN catalog_skins c ON c.id = u.skin_id
          WHERE u.user_id = ? AND c.champion_id = ? AND c.num != 0 AND u.battles > 0`,
      )
      .all(known.user.id, skin.championId) as unknown as RatedRow[]
  )
  // A base look is not in the wardrobe, so read it directly.
  const own =
    mine.find((r) => r.skinId === skinId) ??
    (db
      .prepare(
        'SELECT skin_id AS skinId, rating, battles FROM user_skin_ratings WHERE user_id = ? AND skin_id = ? AND battles > 0',
      )
      .get(known.user.id, skinId) as RatedRow | undefined)
  if (!own) return null

  const community = db
    .prepare('SELECT rating FROM skin_ratings WHERE skin_id = ? AND battles > 0')
    .get(skinId) as { rating: number } | undefined
  const inWardrobe = skin.num !== 0
  return {
    rating: Math.round(own.rating),
    battles: own.battles,
    gap: community ? Math.round(own.rating - Math.round(community.rating)) : null,
    championRank: inWardrobe
      ? mine.filter((r) => r.rating > own.rating).length + 1
      : null,
    championRated: mine.length,
    guestToken: known.token,
  }
}
