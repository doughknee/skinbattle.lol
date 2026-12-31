// Client-safe catalog controls. Fuse owns text matching in the routes.
import { CLUB_DAYS, TWO_YEARS_DAYS, n } from './droughtHelpers'
import { kebab } from './slug'
import type { CatalogChampionEntry, CatalogSkinEntry, CatalogSkinLineOption } from './types'

type Option<T extends string> = { value: T; label: string }

export type SkinsSort = 'az' | 'za' | 'rating' | 'newest' | 'price-desc' | 'price-asc' | 'champion'
export type SkinTrait = 'all' | 'legendary' | '1350' | 'legacy' | 'prestige'
export type SkinsCatalogSearch = {
  q?: string
  sort?: SkinsSort
  trait?: SkinTrait
  price?: number
  line?: string
  year?: string
}

export const SKIN_SORT_OPTIONS: Option<SkinsSort>[] = [
  { value: 'az', label: 'A → Z' },
  { value: 'za', label: 'Z → A' },
  { value: 'rating', label: 'Battle Rating' },
  { value: 'newest', label: 'Newest' },
  { value: 'price-desc', label: 'Price high to low' },
  { value: 'price-asc', label: 'Price low to high' },
  { value: 'champion', label: 'By Champion' },
]

export const SKIN_TRAIT_OPTIONS: Option<SkinTrait>[] = [
  { value: 'all', label: 'All' },
  { value: 'legendary', label: 'Legendary+' },
  { value: '1350', label: '1,350 RP' },
  { value: 'legacy', label: 'Legacy' },
  { value: 'prestige', label: 'Mythic+' },
]

export const CATALOG_PRICE_TIERS = [520, 750, 975, 1350, 1820, 3250] as const

export type ChampionsSort = 'az' | 'za' | 'top-rated' | 'drought' | 'most-skins' | 'fewest-skins'
export type ChampionFilter = 'all' | 'club-1000' | 'two-years' | 'big-wardrobe'
export type ChampionsCatalogSearch = {
  q?: string
  sort?: ChampionsSort
  filter?: ChampionFilter
}

export const CHAMPION_SORT_OPTIONS: Option<ChampionsSort>[] = [
  { value: 'az', label: 'A → Z' },
  { value: 'za', label: 'Z → A' },
  { value: 'top-rated', label: 'Top Rated' },
  { value: 'drought', label: 'Longest Drought' },
  { value: 'most-skins', label: 'Most Skins' },
  { value: 'fewest-skins', label: 'Fewest Skins' },
]

export const CHAMPION_FILTER_OPTIONS: Option<ChampionFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'club-1000', label: '1,000+ days' },
  { value: 'two-years', label: '2+ years' },
  { value: 'big-wardrobe', label: '15+ skins' },
]

function query(raw: unknown) {
  return typeof raw === 'string' ? Array.from(raw.trim()).slice(0, 80).join('').trimEnd() : ''
}

function priceTier(raw: unknown) {
  return CATALOG_PRICE_TIERS.find((tier) => raw === tier || raw === String(tier))
}

export function normalizeSkinsSearch(raw: Record<string, unknown>): SkinsCatalogSearch {
  const search: SkinsCatalogSearch = {}
  const q = query(raw.q)
  const sort = SKIN_SORT_OPTIONS.find((o) => o.value === raw.sort)?.value
  // TanStack can decode unquoted numeric URL parameters as numbers.
  const trait = raw.trait === 1350 ? '1350' : SKIN_TRAIT_OPTIONS.find((o) => o.value === raw.trait)?.value
  const price = priceTier(raw.price)
  const year = typeof raw.year === 'number' ? String(raw.year) : raw.year
  if (q) search.q = q
  if (sort && sort !== 'az') search.sort = sort
  // A specific price supersedes the 1,350 RP shortcut in hand-written URLs.
  if (trait && trait !== 'all' && !(trait === '1350' && price)) search.trait = trait
  if (price) search.price = price
  if (typeof raw.line === 'string' && /^[a-z0-9-]{1,64}$/.test(raw.line)) search.line = raw.line
  if (typeof year === 'string' && /^\d{4}$/.test(year)) search.year = year
  return search
}

export function normalizeChampionsSearch(raw: Record<string, unknown>): ChampionsCatalogSearch {
  const search: ChampionsCatalogSearch = {}
  const q = query(raw.q)
  const sort = CHAMPION_SORT_OPTIONS.find((o) => o.value === raw.sort)?.value
  const filter = CHAMPION_FILTER_OPTIONS.find((o) => o.value === raw.filter)?.value
  if (q) search.q = q
  if (sort && sort !== 'az') search.sort = sort
  if (filter && filter !== 'all') search.filter = filter
  return search
}

// A different ordering alone never narrows the results.
export function hasActiveSkinFilters({ q, trait = 'all', price, line, year }: SkinsCatalogSearch): boolean {
  return Boolean(q?.trim() || trait !== 'all' || price != null || line || year)
}

export function hasActiveChampionFilters({ q, filter = 'all' }: ChampionsCatalogSearch): boolean {
  return Boolean(q?.trim() || filter !== 'all')
}

const mythic = new Set(['Mythic', 'Exalted', 'Transcendent'])
const premium = new Set(['Legendary', 'Ultimate', ...mythic])
const prestigeName = /\bprestige\b/i

export function skinMatchesTrait(skin: CatalogSkinEntry, trait: SkinTrait): boolean {
  switch (trait) {
    case 'all': return true
    case 'legendary': return (skin.cost ?? 0) >= 1820 || premium.has(skin.rarity ?? '')
    case '1350': return skin.cost === 1350
    case 'legacy': return skin.availability === 'Legacy'
    case 'prestige': return mythic.has(skin.rarity ?? '') || prestigeName.test(skin.name)
  }
}

const alphabetical = new Intl.Collator('en').compare

export function filterAndSortSkins(
  skins: CatalogSkinEntry[],
  search: SkinsCatalogSearch,
  matchedIds?: ReadonlySet<string>,
): CatalogSkinEntry[] {
  const { trait = 'all', price, line, year, sort = 'az' } = search
  const filtered = skins.filter((skin) =>
    (!matchedIds || matchedIds.has(skin.id)) &&
    skinMatchesTrait(skin, trait) &&
    (price == null || skin.cost === price) &&
    (!year || skin.release?.slice(0, 4) === year) &&
    (!line || skin.sets.some((set) => kebab(set) === line)),
  )
  return filtered.sort((a, b) => {
    let order = 0
    switch (sort) {
      case 'za': order = alphabetical(b.name, a.name); break
      case 'rating': order = (a.rank ?? Infinity) - (b.rank ?? Infinity); break
      case 'newest': order = (b.release ?? '').localeCompare(a.release ?? ''); break
      case 'price-desc': order = (b.cost ?? -Infinity) - (a.cost ?? -Infinity); break
      case 'price-asc': order = (a.cost ?? Infinity) - (b.cost ?? Infinity); break
      case 'champion': order = alphabetical(a.championName, b.championName) || a.num - b.num; break
    }
    return order || alphabetical(a.name, b.name) || alphabetical(a.id, b.id)
  })
}

export function championMatchesFilter(champion: CatalogChampionEntry, filter: ChampionFilter): boolean {
  switch (filter) {
    case 'all': return true
    case 'club-1000': return (champion.droughtDays ?? 0) >= CLUB_DAYS
    case 'two-years': return (champion.droughtDays ?? 0) >= TWO_YEARS_DAYS
    case 'big-wardrobe': return champion.skinCount >= 15
  }
}

export function filterAndSortChampions(
  champions: CatalogChampionEntry[],
  search: ChampionsCatalogSearch,
  matchedIds?: ReadonlySet<string>,
): CatalogChampionEntry[] {
  const { filter = 'all', sort = 'az' } = search
  const filtered = champions.filter((champion) =>
    (!matchedIds || matchedIds.has(champion.championId)) && championMatchesFilter(champion, filter),
  )
  return filtered.sort((a, b) => {
    let order = 0
    switch (sort) {
      case 'za': order = alphabetical(b.championName, a.championName); break
      case 'top-rated':
        order = (b.topSkin?.rating ?? -Infinity) - (a.topSkin?.rating ?? -Infinity) ||
          (a.topSkin?.rank ?? Infinity) - (b.topSkin?.rank ?? Infinity)
        break
      case 'drought': order = (b.droughtDays ?? -1) - (a.droughtDays ?? -1); break
      case 'most-skins': order = b.skinCount - a.skinCount; break
      case 'fewest-skins': order = a.skinCount - b.skinCount; break
    }
    return order || alphabetical(a.championName, b.championName) || alphabetical(a.championId, b.championId)
  })
}

export function resolveCatalogSliceBridge(
  search: SkinsCatalogSearch,
  skinLines: CatalogSkinLineOption[],
  matchedCount?: number,
): { slice: string; label: string; rankingsTo: string; tierBoard: string | null } | null {
  const { q, trait = 'all', price, line, year } = search
  if (q?.trim() || [trait !== 'all', price != null, !!line, !!year].filter(Boolean).length !== 1) {
    return null
  }

  function bridge(kind: string, key: string | number, label: string) {
    const slice = `${kind}-${key}`
    return {
      slice,
      label,
      rankingsTo: `/rankings/${slice}`,
      tierBoard: matchedCount !== undefined && matchedCount < 4 ? null : `${kind}:${key}`,
    }
  }

  const tier = trait === '1350' ? 1350 : priceTier(price)
  if (tier) return bridge('price', tier, `${n(tier)} RP`)
  if (year && /^\d{4}$/.test(year)) return bridge('year', year, year)
  const option = skinLines.find((item) => item.slug === line)
  return option && option.count >= 4 ? bridge('line', option.slug, option.name) : null
}

export function skinCardTag(
  { name, rarity, availability }: Pick<CatalogSkinEntry, 'name' | 'rarity' | 'availability'>,
): string | null {
  if (prestigeName.test(name)) return 'Prestige'
  if (rarity && mythic.has(rarity)) return rarity
  return availability === 'Legacy' ? 'Legacy' : null
}

export function shortChampionSkinName(skinName: string, championName: string): string {
  const suffix = ` ${championName}`
  return skinName.toLowerCase().endsWith(suffix.toLowerCase())
    ? skinName.slice(0, -suffix.length).trim() || skinName
    : skinName
}

export function skinCardFactLine({ cost, release, sets }: Pick<CatalogSkinEntry, 'cost' | 'release' | 'sets'>): string {
  return [cost == null ? null : `${n(cost)} RP`, release?.slice(0, 4), sets[0]]
    .filter(Boolean).slice(0, 2).join(' · ')
}

export function championDroughtBadge(
  days: number | null,
  { always = false }: { always?: boolean } = {},
): { label: string; club: boolean } | null {
  if (days === null || (!always && days < TWO_YEARS_DAYS)) return null
  if (days >= CLUB_DAYS) return { label: `${n(CLUB_DAYS)}d+`, club: true }
  return { label: `${n(days)}d`, club: false }
}
