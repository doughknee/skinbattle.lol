import { describe, expect, it } from 'vitest'
import {
  CATALOG_PRICE_TIERS,
  SKIN_TRAIT_OPTIONS,
  championDroughtBadge,
  championMatchesFilter,
  filterAndSortChampions,
  filterAndSortSkins,
  hasActiveChampionFilters,
  hasActiveSkinFilters,
  normalizeChampionsSearch,
  normalizeSkinsSearch,
  resolveCatalogSliceBridge,
  shortChampionSkinName,
  skinCardFactLine,
  skinCardTag,
  skinMatchesTrait,
  type ChampionsSort,
  type SkinsCatalogSearch,
  type SkinsSort,
} from './catalogHelpers'
import type { CatalogChampionEntry, CatalogSkinEntry } from './types'

describe('catalog search parameters', () => {
  it('omits defaults, blank text and unrelated fields', () => {
    const raw = { sort: 'az', trait: 'all', filter: 'all', q: ' ', extra: true }
    expect(normalizeSkinsSearch(raw)).toStrictEqual({})
    expect(normalizeChampionsSearch(raw)).toStrictEqual({})
    expect(hasActiveSkinFilters({ sort: 'newest', trait: 'all' })).toBe(false)
    expect(hasActiveChampionFilters({ sort: 'top-rated', q: ' ' })).toBe(false)
  })

  it('trims and caps queries and handles numeric URL decoding', () => {
    const q = 'a'.repeat(80)
    expect(normalizeSkinsSearch({
      q: '  ahri ', trait: 1350, price: '1350', line: 'k-da', year: 2024, sort: 'rating',
    })).toEqual({ q: 'ahri', price: 1350, line: 'k-da', year: '2024', sort: 'rating' })
    expect(normalizeChampionsSearch({ q: '  ' + q + 'b ', sort: 'za', filter: 'club-1000' }))
      .toEqual({ q, sort: 'za', filter: 'club-1000' })
    expect(normalizeSkinsSearch({ q: q + 'b' })).toEqual({ q })
    for (const price of CATALOG_PRICE_TIERS) {
      expect(normalizeSkinsSearch({ price, year: '2020' })).toEqual({ price, year: '2020' })
      expect(hasActiveSkinFilters({ price })).toBe(true)
    }
    expect(hasActiveSkinFilters({ q: 'lux' })).toBe(true)
    expect(hasActiveChampionFilters({ filter: 'two-years' })).toBe(true)
  })

  it('keeps an emoji intact at the 80th code point in both lenses', () => {
    const q = 'x'.repeat(79) + '🌙'
    expect(normalizeSkinsSearch({ q: q + 'z' })).toEqual({ q })
    expect(normalizeChampionsSearch({ q: q + 'z' })).toEqual({ q })
  })

  it('prefers an explicit valid price to the 1,350 RP shortcut', () => {
    expect(normalizeSkinsSearch({ trait: '1350', price: '975' })).toEqual({ price: 975 })
    expect(normalizeSkinsSearch({ trait: 1350, price: 390 })).toEqual({ trait: '1350' })
    expect(normalizeSkinsSearch({ trait: 'legacy', price: 975 })).toEqual({ trait: 'legacy', price: 975 })
  })

  it('rejects malformed values, including arrays masquerading as scalars', () => {
    expect(normalizeSkinsSearch({
      q: ['a'], trait: 'mythic', sort: 'drought', price: 390, year: '2024-04', line: 'a'.repeat(65),
    })).toStrictEqual({})
    expect(normalizeSkinsSearch({ price: [975], year: ['2024'], line: '../K/DA' })).toStrictEqual({})
    expect(normalizeChampionsSearch({ q: 1, sort: 'rating', filter: 'legacy' })).toStrictEqual({})
  })
})

const unknown: CatalogSkinEntry = {
  id: 'a', name: 'Alpha', slug: 'alpha-a', championId: 'Lux', championName: 'Lux',
  num: 1, splashUrl: '', rating: null, rank: null, release: null, cost: null,
  rarity: null, availability: null, sets: [],
}
const beta = {
  ...unknown, id: 'b', name: 'Beta', num: 2, release: '2024-05-02', cost: 1350,
  rank: 2, rating: 1600, availability: 'Legacy', sets: ['Other', 'K/DA'],
}
const gamma = {
  ...unknown, id: 'g', name: 'Gamma', championName: 'Ahri', championId: 'Ahri',
  cost: 1820, release: '2020-04-30', rating: 1600, rank: 1,
}
const delta = { ...unknown, id: 'd', name: 'Delta', num: 3 }
const skins = [delta, gamma, beta, unknown]

describe('skin directory', () => {
  it('combines Fuse ids, exact price, trait, year and any matching set slug', () => {
    const search = { q: 'b', price: 1350, trait: 'legacy', year: '2024', line: 'k-da' } as const
    expect(filterAndSortSkins(skins, search, new Set(['a', 'b']))).toEqual([beta])
    expect(filterAndSortSkins(skins, search, new Set())).toEqual([])
    for (const conflict of [{ line: 'bad' }, { year: '2019' }, { price: 520 }, { trait: 'prestige' }] as const) {
      expect(filterAndSortSkins(skins, { ...search, ...conflict })).toEqual([])
    }
  })

  it('recognizes premium tiers, prestige as a whole word and legacy availability', () => {
    expect(skinMatchesTrait(gamma, 'legendary')).toBe(true)
    expect(skinMatchesTrait(beta, '1350')).toBe(true)
    expect(skinMatchesTrait(beta, 'legendary')).toBe(false)
    expect(skinMatchesTrait({ ...unknown, sets: ['Legacy'] }, 'legacy')).toBe(false)
    for (const rarity of ['Legendary', 'Ultimate', 'Mythic', 'Exalted', 'Transcendent']) {
      expect(skinMatchesTrait({ ...unknown, rarity }, 'legendary')).toBe(true)
      expect(skinMatchesTrait({ ...unknown, rarity }, 'prestige')).toBe(!['Legendary', 'Ultimate'].includes(rarity))
    }
    expect(skinMatchesTrait({ ...unknown, name: 'pReStIgE Ahri' }, 'prestige')).toBe(true)
    expect(skinMatchesTrait({ ...unknown, name: 'Prestiged' }, 'prestige')).toBe(false)
  })

  it('orders every lens, keeping unknowns last and the source array intact', () => {
    const ids = (sort?: SkinsSort) => filterAndSortSkins(skins, { sort }).map((s) => s.id).join('')
    expect(ids()).toBe('abdg')
    expect(ids('za')).toBe('gdba')
    expect(ids('rating')).toBe('gbad')
    expect(ids('newest')).toBe('bgad')
    expect(ids('price-desc')).toBe('gbad')
    expect(ids('price-asc')).toBe('bgad')
    expect(ids('champion')).toBe('gabd')
    expect(skins).toEqual([delta, gamma, beta, unknown])
  })
})

function champion(name: string, skinCount: number, droughtDays: number | null, rank?: number): CatalogChampionEntry {
  return {
    championId: name, championName: name, skinCount, droughtDays, lastSkinDate: null, splashUrl: '',
    ratedCount: rank ? 1 : 0,
    topSkin: rank ? { id: name, name, slug: name, rating: rank === 1 ? 1700 : 1600, rank } : null,
  }
}

const a = champion('A', 15, null)
const b = champion('B', 2, 730, 3)
const c = champion('C', 14, 1000, 2)
const d = champion('D', 2, 730, 1)
const champions = [d, c, b, a]

describe('champion directory', () => {
  it('includes the exact thresholds and intersects search matches by champion id', () => {
    expect(filterAndSortChampions(champions, { filter: 'club-1000' })).toEqual([c])
    expect(filterAndSortChampions(champions, { filter: 'two-years' }, new Set(['A', 'B']))).toEqual([b])
    expect(filterAndSortChampions(champions, { filter: 'big-wardrobe' })).toEqual([a])
    expect(championMatchesFilter(champion('E', 1, 729), 'two-years')).toBe(false)
    expect(championMatchesFilter(champion('E', 1, 999), 'club-1000')).toBe(false)
  })

  it('uses global rank for rating ties and alphabetical order for other ties', () => {
    const sorted = (sort?: ChampionsSort) => filterAndSortChampions(champions, { sort })
    expect(sorted()).toEqual([a, b, c, d])
    expect(sorted('za')).toEqual([d, c, b, a])
    expect(sorted('top-rated')).toEqual([d, c, b, a])
    expect(sorted('drought')).toEqual([c, b, d, a])
    expect(sorted('most-skins')).toEqual([a, c, b, d])
    expect(sorted('fewest-skins')).toEqual([b, d, c, a])
    expect(champions).toEqual([d, c, b, a])
  })
})

describe('ranking and tier board links', () => {
  const lines = [{ name: 'K/DA', slug: 'k-da', count: 4 }, { name: 'Tiny', slug: 'tiny', count: 3 }]
  const bridge = (search: SkinsCatalogSearch, count?: number) => resolveCatalogSliceBridge(search, lines, count)

  it('maps single dimensions and suppresses undersized tier boards', () => {
    expect(bridge({ price: 1350 })).toEqual({
      label: '1,350 RP', slice: 'price-1350', rankingsTo: '/rankings/price-1350', tierBoard: 'price:1350',
    })
    expect(bridge({ trait: '1350' })).toEqual(bridge({ price: 1350 }))
    expect(bridge({ line: 'k-da', sort: 'za', q: ' ' })).toEqual({
      label: 'K/DA', slice: 'line-k-da', rankingsTo: '/rankings/line-k-da', tierBoard: 'line:k-da',
    })
    expect(bridge({ year: '2024' }, 4)?.tierBoard).toBe('year:2024')
    expect(bridge({ year: '2024' }, 3)).toEqual({
      label: '2024', slice: 'year-2024', rankingsTo: '/rankings/year-2024', tierBoard: null,
    })
  })

  it('rejects queries, combined filters, unsupported traits, unknown and small lines', () => {
    const invalid: SkinsCatalogSearch[] = [
      {}, { q: 'lux', year: '2024' }, { trait: '1350', price: 1350 }, { price: 520, line: 'k-da' },
      { year: '2020', trait: 'legendary' }, { trait: 'prestige' }, { line: 'tiny' }, { line: 'missing' },
    ]
    for (const search of invalid) expect(bridge(search)).toBeNull()
  })
})

it('labels Mythic+ cards with their actual rarity unless the name says Prestige', () => {
  expect(SKIN_TRAIT_OPTIONS).toContainEqual({ value: 'prestige', label: 'Mythic+' })
  expect(skinCardTag({ name: 'Revenant Reign Viego', rarity: 'Exalted', availability: null })).toBe('Exalted')
  expect(skinCardTag({ name: 'Neo PAX Jax', rarity: 'Mythic', availability: 'Legacy' })).toBe('Mythic')
  expect(skinCardTag({ name: 'Prestige Coven Akali', rarity: 'Mythic', availability: 'Legacy' })).toBe('Prestige')
  expect(skinCardTag({ ...unknown, rarity: 'Transcendent' })).toBe('Transcendent')
  expect(skinCardTag(beta)).toBe('Legacy')
  expect(skinCardTag(unknown)).toBeNull()
})

it('shortens only a trailing champion name and always keeps a nonempty label', () => {
  expect(shortChampionSkinName('Blood Moon Aatrox', 'Aatrox')).toBe('Blood Moon')
  expect(shortChampionSkinName('True Damage Akali', 'akali')).toBe('True Damage')
  expect(shortChampionSkinName('Birdio', 'Galio')).toBe('Birdio')
  expect(shortChampionSkinName(' Akali', 'Akali')).toBe(' Akali')
})

it('keeps fact lines compact and badges accurate at milestone boundaries', () => {
  expect(skinCardFactLine(beta)).toBe('1,350 RP · 2024')
  expect(skinCardFactLine({ ...unknown, sets: ['K/DA'] })).toBe('K/DA')
  expect(skinCardFactLine(unknown)).toBe('')
  expect(championDroughtBadge(null, { always: true })).toBeNull()
  expect(championDroughtBadge(0, { always: true })).toEqual({ label: '0d', club: false })
  expect(championDroughtBadge(729)).toBeNull()
  expect(championDroughtBadge(730)).toEqual({ label: '730d', club: false })
  expect(championDroughtBadge(1000)).toEqual({ label: '1,000d+', club: true })
  expect(championDroughtBadge(1523)).toEqual({ label: '1,000d+', club: true })
})
