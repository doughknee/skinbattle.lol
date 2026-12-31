// RPC surface for the games framework. Handlers dynamic-import the server
// modules so nothing under ./server (node:sqlite, jimp, fs) can leak into
// the client bundle.
//
// Migration note: when game logic moves to the Go API, these functions keep
// their signatures and become thin fetch wrappers - components don't change.

import { createServerFn } from '@tanstack/react-start'
import type {
  BattleMode,
  BattleUndoResult,
  BattleVoteResult,
  CatalogState,
  ChampionsCatalogState,
  ChampionWardrobeState,
  ChromaVisionState,
  DailyHubState,
  DroughtState,
  HomeState,
  GuessOption,
  LeaderboardsState,
  MirrorState,
  MirrorTier,
  PriceCheckState,
  QuickBattleState,
  RankingsIndex,
  RankingsState,
  MethodologyState,
  RoadmapState,
  SettleHubState,
  SkinPageState,
  SkinPersonalTake,
  SkinsCatalogState,
  SplashdleState,
  SharedTierListState,
  TierFeedState,
  TierListResult,
  TierListState,
  TierName,
  TierScopeCatalog,
} from './types'
import type { ShareMode } from './share'

// Every game call may carry the localStorage backup of the guest token so a
// cleared cookie can be restored without losing progress (see server/guests.ts).
interface GuestInput {
  restoreToken?: string | null
}

// ─── runtime input validation ────────────────────────────────────────────────
//
// A server function's payload is whatever JSON a caller POSTs, whatever the
// TypeScript signature says. Each validator below checks the shape at runtime
// and returns a fresh object holding only the known fields, so a malformed
// body fails here with a clear message instead of a TypeError deep in a
// handler. Zero dependencies on purpose: these run on every game request.

export class InputValidationError extends Error {
  constructor(message: string) {
    super(`Invalid request: ${message}`)
    this.name = 'InputValidationError'
  }
}

type Obj = Record<string, unknown>

function fail(message: string): never {
  throw new InputValidationError(message)
}

export function plainObject(d: unknown, label = 'payload'): Obj {
  if (d === undefined) return {}
  if (d === null || typeof d !== 'object' || Array.isArray(d)) {
    fail(`${label} must be an object`)
  }
  const proto = Object.getPrototypeOf(d)
  if (proto !== Object.prototype && proto !== null) fail(`${label} must be a plain object`)
  return d as Obj
}

function str(o: Obj, key: string, max: number): string {
  const v = o[key]
  if (typeof v !== 'string') fail(`${key} must be a string`)
  if (v.length === 0) fail(`${key} must not be empty`)
  if (v.length > max) fail(`${key} is too long`)
  return v
}

// Optional strings: absent, null and "" all mean "not given" - callers have
// long sent "" for an unset field (an empty name box, no restore token yet).
function optStr(o: Obj, key: string, max: number): string | undefined {
  if (o[key] === undefined || o[key] === null || o[key] === '') return undefined
  return str(o, key, max)
}

function optInt(o: Obj, key: string, min: number, max: number): number | undefined {
  const v = o[key]
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'number' || !Number.isInteger(v)) fail(`${key} must be an integer`)
  if (v < min || v > max) fail(`${key} is out of range`)
  return v
}

function optBool(o: Obj, key: string): boolean | undefined {
  const v = o[key]
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'boolean') fail(`${key} must be a boolean`)
  return v
}

function optEnum<T extends string>(o: Obj, key: string, allowed: readonly T[]): T | undefined {
  const v = o[key]
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    fail(`${key} must be one of ${allowed.join(', ')}`)
  }
  return v as T
}

function strArray(v: unknown, key: string, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(v)) fail(`${key} must be an array`)
  if (v.length > maxItems) fail(`${key} has too many items`)
  for (const item of v) {
    if (typeof item !== 'string' || item.length === 0 || item.length > maxLen) {
      fail(`${key} must hold non-empty strings`)
    }
  }
  return v as string[]
}

function optStrArray(o: Obj, key: string, maxItems: number, maxLen: number): string[] | undefined {
  const v = o[key]
  if (v === undefined || v === null) return undefined
  return strArray(v, key, maxItems, maxLen)
}

// Bounds. Generous next to real traffic (a guest token is 32 hex chars, the
// battle client sends at most 16 recent ids, a Tier Drop board holds <= 30
// skins), tight enough that nobody streams megabytes into a handler.
const TOKEN_MAX = 128
const SIGNED_TOKEN_MAX = 4096
const ID_MAX = 64
const SLUG_MAX = 200
const RECENT_MAX = 64
const TIER_ITEMS_MAX = 64
const OFFSET_MAX = 1_000_000
const TIER_NAMES: readonly TierName[] = ['S', 'A', 'B', 'C', 'D']
const BATTLE_MODES: readonly BattleMode[] = ['shuffle', 'champion']
const SHARE_MODES: readonly ShareMode[] = ['reveal', 'hide', 'board']

export function parseGuestInput(d: unknown): GuestInput {
  const o = plainObject(d)
  const v = o.restoreToken
  if (v === undefined || v === '') return {}
  if (v === null) return { restoreToken: null }
  return { restoreToken: str(o, 'restoreToken', TOKEN_MAX) }
}

type MirrorPageInput = GuestInput & { tier: TierName; offset: number; limit?: number }

export function parseMirrorTierPageInput(d: unknown): MirrorPageInput {
  const o = plainObject(d)
  const tier = optEnum(o, 'tier', TIER_NAMES)
  const offset = optInt(o, 'offset', 0, OFFSET_MAX)
  if (!tier || offset === undefined) fail('tier and offset are required')
  return { ...parseGuestInput(o), tier, offset, limit: optInt(o, 'limit', 1, 120) }
}

function parseTiers(v: unknown, key: string): Partial<Record<TierName, string[]>> {
  const o = plainObject(v, key)
  const out: Partial<Record<TierName, string[]>> = {}
  for (const k of Object.keys(o)) {
    if (!(TIER_NAMES as readonly string[]).includes(k)) fail(`${key} has an unknown tier`)
    if (o[k] === undefined) continue
    out[k as TierName] = strArray(o[k], `${key}.${k}`, TIER_ITEMS_MAX, ID_MAX)
  }
  return out
}

export function parseSkinGuess(d: unknown): GuestInput & { skinId: string } {
  const o = plainObject(d)
  return { ...parseGuestInput(o), skinId: str(o, 'skinId', ID_MAX) }
}

export function parsePriceGuess(d: unknown): GuestInput & { tier: number } {
  const o = plainObject(d)
  const tier = optInt(o, 'tier', 0, 1_000_000)
  if (tier === undefined) fail('tier is required')
  return { ...parseGuestInput(o), tier }
}

export function parseRankingsInput(d: unknown): {
  slice: string
  offset?: number
  includeH2h?: boolean
  limit?: number
} {
  const o = plainObject(d)
  return {
    slice: str(o, 'slice', SLUG_MAX),
    offset: optInt(o, 'offset', 0, OFFSET_MAX),
    includeH2h: optBool(o, 'includeH2h'),
    limit: optInt(o, 'limit', 1, 1000),
  }
}

export function parseSlugInput(d: unknown): { slug: string } {
  return { slug: str(plainObject(d), 'slug', SLUG_MAX) }
}

export function parseIdInput(d: unknown): { id: string } {
  return { id: str(plainObject(d), 'id', SLUG_MAX) }
}

export function parsePersonalTakeInput(
  d: unknown,
): GuestInput & { skinId: string; championId: string } {
  const o = plainObject(d)
  return {
    ...parseGuestInput(o),
    skinId: str(o, 'skinId', ID_MAX),
    championId: str(o, 'championId', ID_MAX),
  }
}

export function parseQuickBattleInput(
  d: unknown,
): GuestInput & { champion?: string; skin?: string } {
  const o = plainObject(d)
  return {
    ...parseGuestInput(o),
    champion: optStr(o, 'champion', ID_MAX),
    skin: optStr(o, 'skin', ID_MAX),
  }
}

// Undo names the session's pool only so the reply can carry its Top 3. Same
// bound as a deal's `champion`; quickbattle applies the same slug test and
// single-skin fallback resolveScope does.
export function parseBattleUndoInput(d: unknown): GuestInput & { champion?: string } {
  const o = plainObject(d)
  return {
    ...parseGuestInput(o),
    champion: optStr(o, 'champion', ID_MAX),
  }
}

export function parseBattleVoteInput(d: unknown): GuestInput & {
  pairToken: string
  winnerId: string
  recent?: string[]
  mode?: BattleMode
  champion?: string
} {
  const o = plainObject(d)
  return {
    ...parseGuestInput(o),
    pairToken: str(o, 'pairToken', SIGNED_TOKEN_MAX),
    winnerId: str(o, 'winnerId', ID_MAX),
    recent: optStrArray(o, 'recent', RECENT_MAX, ID_MAX),
    mode: optEnum(o, 'mode', BATTLE_MODES),
    champion: optStr(o, 'champion', ID_MAX),
  }
}

export function parseTierListInput(d: unknown): GuestInput & { boardId?: string } {
  const o = plainObject(d)
  return { ...parseGuestInput(o), boardId: optStr(o, 'boardId', SLUG_MAX) }
}

export function parseTierFeedInput(d: unknown): {
  offset?: number
  axis?: string
  boardId?: string
} {
  const o = plainObject(d)
  return {
    offset: optInt(o, 'offset', 0, OFFSET_MAX),
    axis: optStr(o, 'axis', ID_MAX),
    boardId: optStr(o, 'boardId', SLUG_MAX),
  }
}

export function parseTierSubmitInput(d: unknown): GuestInput & {
  boardToken: string
  tiers: Partial<Record<TierName, string[]>>
  recent?: string[]
} {
  const o = plainObject(d)
  if (o.tiers === undefined || o.tiers === null) fail('tiers is required')
  return {
    ...parseGuestInput(o),
    boardToken: str(o, 'boardToken', SIGNED_TOKEN_MAX),
    tiers: parseTiers(o.tiers, 'tiers'),
    recent: optStrArray(o, 'recent', RECENT_MAX, SLUG_MAX),
  }
}

export function parseTierShareInput(d: unknown): {
  boardId: string
  tiers?: Partial<Record<TierName, string[]>> | null
  name?: string
  mode: ShareMode
} {
  const o = plainObject(d)
  const mode = optEnum(o, 'mode', SHARE_MODES)
  if (mode === undefined) fail('mode is required')
  const tiers =
    o.tiers === undefined ? undefined : o.tiers === null ? null : parseTiers(o.tiers, 'tiers')
  return {
    boardId: str(o, 'boardId', SLUG_MAX),
    ...(tiers !== undefined ? { tiers } : {}),
    name: optStr(o, 'name', 200),
    mode,
  }
}

export function parseSharedTierListInput(d: unknown): GuestInput & { id: string } {
  const o = plainObject(d)
  return { ...parseGuestInput(o), id: str(o, 'id', ID_MAX) }
}

export const fetchDailyHub = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput) => parseGuestInput(d))
  .handler(async ({ data }): Promise<DailyHubState> => {
    const { dailyHub } = await import('./server/splashdle')
    return dailyHub(data.restoreToken)
  })

export const fetchSplashdleState = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput) => parseGuestInput(d))
  .handler(async ({ data }): Promise<SplashdleState> => {
    const { splashdleState } = await import('./server/splashdle')
    return splashdleState(data.restoreToken)
  })

export const submitSplashdleGuess = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput & { skinId: string }) => parseSkinGuess(d))
  .handler(async ({ data }): Promise<SplashdleState> => {
    const { submitSplashdleGuess: submit } = await import('./server/splashdle')
    return submit(data.skinId, data.restoreToken)
  })

// The guessable catalog for autocomplete - shared by Splashdle and Chroma
// Vision (both guess across the full skin pool).
export const fetchSplashdleOptions = createServerFn({ method: 'GET' }).handler(
  async (): Promise<GuessOption[]> => {
    const { splashdleOptions } = await import('./server/splashdle')
    return splashdleOptions()
  },
)

export const fetchChromaVision = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput) => parseGuestInput(d))
  .handler(async ({ data }): Promise<ChromaVisionState> => {
    const { chromaVisionState } = await import('./server/chromavision')
    return chromaVisionState(data.restoreToken)
  })

export const submitChromaGuess = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput & { skinId: string }) => parseSkinGuess(d))
  .handler(async ({ data }): Promise<ChromaVisionState> => {
    const { submitChromaGuess: submit } = await import('./server/chromavision')
    return submit(data.skinId, data.restoreToken)
  })

export const fetchPriceCheck = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput) => parseGuestInput(d))
  .handler(async ({ data }): Promise<PriceCheckState> => {
    const { priceCheckState } = await import('./server/pricecheck')
    return priceCheckState(data.restoreToken)
  })

export const submitPriceGuess = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput & { tier: number }) => parsePriceGuess(d))
  .handler(async ({ data }): Promise<PriceCheckState> => {
    const { submitPriceGuess: submit } = await import('./server/pricecheck')
    return submit(data.tier, data.restoreToken)
  })

// Leaderboards are anonymous reads - guests can see the boards (they just
// can't occupy them).
export const fetchLeaderboards = createServerFn({ method: 'GET' }).handler(
  async (): Promise<LeaderboardsState> => {
    const { leaderboardsState } = await import('./server/leaderboards')
    return leaderboardsState()
  },
)

// Ranking slices are fully anonymous derived data, like the Drought Index.
// `offset` pages through slices deeper than one page of rows.
export const fetchRankings = createServerFn({ method: 'POST' })
  .inputValidator(
    (d: { slice: string; offset?: number; includeH2h?: boolean; limit?: number }) =>
      parseRankingsInput(d),
  )
  .handler(async ({ data }): Promise<RankingsState | null> => {
    const { rankingsState } = await import('./server/rankings')
    return rankingsState(data.slice, data.offset ?? 0, {
      includeH2h: data.includeH2h,
      limit: data.limit,
    })
  })

export const fetchRankingsIndex = createServerFn({ method: 'GET' }).handler(
  async (): Promise<RankingsIndex> => {
    const { rankingsIndex } = await import('./server/rankings')
    return rankingsIndex()
  },
)

// Skin pages are anonymous GETs: no cookie, no restore token, nothing about
// the viewer in the HTML, so /skins/$slug can be edge-cached like the
// champion pages. Returns null for unknown slugs/ids; the route 404s.
export const fetchSkinPage = createServerFn({ method: 'GET' })
  .inputValidator((d: { slug: string }) => parseSlugInput(d))
  .handler(async ({ data }): Promise<SkinPageState | null> => {
    const { skinPageState } = await import('./server/skinpage')
    return skinPageState(data.slug)
  })

// The viewer's own take on one skin, fetched by the dossier after hydration.
// Read-only (peekUser - never mints a guest); null when nobody is known or
// the viewer has never battled the skin.
export const fetchSkinPersonalTake = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput & { skinId: string; championId: string }) =>
    parsePersonalTakeInput(d),
  )
  .handler(async ({ data }): Promise<SkinPersonalTake | null> => {
    const { skinPersonalTake } = await import('./server/skinpage')
    return skinPersonalTake(data.skinId, data.restoreToken)
  })

// Home page state: the daily hero slide set + live community numbers.
// Anonymous like the Drought Index - personalization happens client-side
// against the Go API once the visitor is signed in.
export const fetchHome = createServerFn({ method: 'GET' }).handler(
  async (): Promise<HomeState> => {
    const { homeState } = await import('./server/home')
    return homeState()
  },
)

// The Drought Index is fully anonymous - no guest token, nothing
// personalized, pure derived data over the catalog + facts snapshot.
export const fetchDrought = createServerFn({ method: 'GET' }).handler(
  async (): Promise<DroughtState> => {
    const { droughtIndex } = await import('./server/insights')
    return droughtIndex()
  },
)

// Roadmap totals are anonymous derived data: community-wide battle volume,
// rating coverage, and star/ban totals for the milestone meters.
export const fetchRoadmap = createServerFn({ method: 'GET' }).handler(
  async (): Promise<RoadmapState> => {
    const { roadmapState } = await import('./server/roadmap')
    return roadmapState()
  },
)

// Provenance figures for /methodology: how much data the ratings actually
// rest on right now. Anonymous aggregate counts, no guest token.
export const fetchMethodology = createServerFn({ method: 'GET' }).handler(
  async (): Promise<MethodologyState> => {
    const { methodologyState } = await import('./server/methodology')
    return methodologyState()
  },
)

// Quick Battle state: the current pair plus a preloaded next pair. (The
// manual Bradley-Terry refit is POST /games-refit, behind GAMES_ADMIN_SECRET.)
// `champion` scopes
// the deal to one wardrobe (/battle?champion=<id>, the "help settle" loop)
// and `skin` pins that skin into the first pair; an unresolvable scope deals
// from the whole catalog and comes back as `scope: null`.
export const fetchQuickBattle = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput & { champion?: string; skin?: string }) =>
    parseQuickBattleInput(d),
  )
  .handler(async ({ data }): Promise<QuickBattleState> => {
    const { quickBattleState } = await import('./server/quickbattle')
    return quickBattleState(data.restoreToken, {
      champion: data.champion,
      skin: data.skin,
    })
  })

// The /settle hub: which champion rankings are still provisional or untouched,
// by the same verdict rule the champion pages apply. Anonymous derived data.
export const fetchSettleHub = createServerFn({ method: 'GET' }).handler(
  async (): Promise<SettleHubState> => {
    const { settleHubState } = await import('./server/settle')
    return settleHubState()
  },
)

// The Mirror is strictly a read surface: viewing it never mints a user and
// never writes a row.
export const fetchMirror = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput) => parseGuestInput(d))
  .handler(async ({ data }): Promise<MirrorState> => {
    const { mirrorState } = await import('./server/mirror')
    return mirrorState(data.restoreToken)
  })

export const fetchMirrorTierPage = createServerFn({ method: 'POST' })
  .inputValidator((d: MirrorPageInput) => parseMirrorTierPageInput(d))
  .handler(async ({ data }): Promise<MirrorTier> => {
    const { mirrorTierPage } = await import('./server/mirror')
    return mirrorTierPage(data.tier, data.offset, data.restoreToken, data.limit)
  })

export const submitBattleVote = createServerFn({ method: 'POST' })
  .inputValidator(
    (
      d: GuestInput & {
        pairToken: string
        winnerId: string
        recent?: string[]
        // 'champion' = king-of-the-hill: the next pair is anchored on the
        // winner. Omitted/`shuffle` keeps today's fresh-pair behavior.
        mode?: BattleMode
        // Scopes the NEXT pair to one wardrobe (the "help settle" loop).
        champion?: string
      },
    ) => parseBattleVoteInput(d),
  )
  .handler(async ({ data }): Promise<BattleVoteResult> => {
    const { submitBattleVote: submit } = await import('./server/quickbattle')
    return submit(
      data.pairToken,
      data.winnerId,
      data.recent,
      data.restoreToken,
      data.mode,
      { champion: data.champion },
    )
  })

// Undo the player's most recent pick: reverses the rating updates and returns
// the exact matchup to decide again. Null when there's nothing to take back.
export const submitBattleUndo = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput & { champion?: string }) => parseBattleUndoInput(d))
  .handler(async ({ data }): Promise<BattleUndoResult | null> => {
    const { undoLastVote } = await import('./server/quickbattle')
    return undoLastVote(data.restoreToken, { champion: data.champion })
  })

// Tier List: serve the daily (or a coverage-picked) board to rank — or, when
// boardId is given, the exact scope the player picked in "make your own".
export const fetchTierList = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput & { boardId?: string }) => parseTierListInput(d))
  .handler(async ({ data }): Promise<TierListState> => {
    const { tierListState } = await import('./server/tierlist')
    return tierListState(data.restoreToken, data.boardId)
  })

// The "make your own" picker options, grouped by axis (champion/line/year/
// price/rarity). Anonymous catalog data — no guest token needed.
export const fetchTierScopes = createServerFn({ method: 'GET' }).handler(
  async (): Promise<TierScopeCatalog> => {
    const { tierScopes } = await import('./server/tierlist')
    return tierScopes()
  },
)

// The community tier-list browser: recent submissions, newest first, paged.
// Anonymous derived data.
export const fetchTierFeed = createServerFn({ method: 'POST' })
  .inputValidator((d: { offset?: number; axis?: string; boardId?: string }) =>
    parseTierFeedInput(d),
  )
  .handler(async ({ data }): Promise<TierFeedState> => {
    const { tierListFeed } = await import('./server/tierlist')
    return tierListFeed(data.offset ?? 0, data.axis, data.boardId)
  })

// Submit a tier list: its cross-tier comparisons feed the community ratings,
// and the result carries the post-submit "how you compare" rows + a next board.
export const submitTierList = createServerFn({ method: 'POST' })
  .inputValidator(
    (
      d: GuestInput & {
        boardToken: string
        tiers: Partial<Record<TierName, string[]>>
        recent?: string[]
      },
    ) => parseTierSubmitInput(d),
  )
  .handler(async ({ data }): Promise<TierListResult> => {
    const { submitTierList: submit } = await import('./server/tierlist')
    return submit(data.boardToken, data.tiers, data.recent, data.restoreToken)
  })

// Mint a short share link for a tier list: stores the payload, returns an id
// the share URL and image endpoint resolve by (keeps links short).
export const createTierShare = createServerFn({ method: 'POST' })
  .inputValidator(
    (d: {
      boardId: string
      tiers?: Partial<Record<TierName, string[]>> | null
      name?: string
      mode: ShareMode
    }) => parseTierShareInput(d),
  )
  .handler(async ({ data }): Promise<{ id: string }> => {
    const { createTierShare: create } = await import('./server/tierlist')
    return create(data)
  })

// Resolve a shared tier-list link (?s=<id>) for the recipient: the board to
// (re)rank, the reveal mode, and the sharer's ranking when it's shared.
export const fetchSharedTierList = createServerFn({ method: 'POST' })
  .inputValidator((d: GuestInput & { id: string }) => parseSharedTierListInput(d))
  .handler(async ({ data }): Promise<SharedTierListState> => {
    const { sharedTierListState } = await import('./server/tierlist')
    return sharedTierListState(data.id, data.restoreToken)
  })

// The catalog door. /skins and /champions read the games catalog - the same
// rows the rankings, the dossiers and the sitemap are built from - never the
// Go API's copy, which carries base looks and drifts by a skin or two.
export const fetchCatalog = createServerFn({ method: 'GET' }).handler(
  async (): Promise<CatalogState> => {
    const { catalogState } = await import('./server/catalog')
    return catalogState()
  },
)

export const fetchChampionsCatalog = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ChampionsCatalogState> => {
    const { championsCatalogState } = await import('./server/catalog')
    return championsCatalogState()
  },
)

export const fetchSkinsCatalog = createServerFn({ method: 'GET' }).handler(
  async (): Promise<SkinsCatalogState> => {
    const { skinsCatalogState } = await import('./server/catalog')
    return skinsCatalogState()
  },
)

export const fetchChampionWardrobe = createServerFn({ method: 'POST' })
  .inputValidator((d: { id: string }) => parseIdInput(d))
  .handler(async ({ data }): Promise<ChampionWardrobeState | null> => {
    const { championWardrobe } = await import('./server/catalog')
    return championWardrobe(data.id)
  })
