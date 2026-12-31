import { settleCta, type RankingState } from './settle'
import type { ChampionWardrobeSkin, RankingRow } from './types'

const traits = ['All', 'Legendary+', '1350 RP', 'Legacy'] as const
export type WardrobeTrait = (typeof traits)[number]
export const wardrobeSorts = ['Battle Rating', 'Newest', 'Release Order', 'Price'] as const
export type WardrobeSort = (typeof wardrobeSorts)[number]

export function championTitle(title: string) {
  return title.charAt(0).toUpperCase() + title.slice(1)
}

export function championBattleCta(
  wardrobe: ChampionWardrobeSkin[],
  state: RankingState,
  name: string,
) {
  // A champion pool needs two skins. Request a skin pin without a champion filter.
  if (wardrobe.length === 1) {
    const [skin] = wardrobe
    return { label: `Battle ${skin.name}`, search: { skin: Number(skin.id) } }
  }
  return { label: settleCta(state, name).label, search: undefined }
}

const premium = new Set(['Legendary', 'Ultimate', 'Mythic', 'Exalted', 'Transcendent'])

function hasTrait(skin: ChampionWardrobeSkin, trait: WardrobeTrait): boolean {
  switch (trait) {
    case 'All': return true
    case 'Legendary+': return (skin.cost ?? 0) >= 1820 || premium.has(skin.rarity ?? '')
    case '1350 RP': return skin.cost === 1350
    case 'Legacy': return skin.availability === 'Legacy'
  }
}

export function wardrobeTraits(skins: ChampionWardrobeSkin[]) {
  return traits.filter((trait) => trait === 'All' || skins.some((skin) => hasTrait(skin, trait)))
}

export function filterWardrobe(skins: ChampionWardrobeSkin[], query: string, trait: WardrobeTrait) {
  const needle = query.trim().toLowerCase()
  return skins.filter((skin) =>
    hasTrait(skin, trait) && (!needle || [skin.name, ...skin.sets].some(
      (text) => text.toLowerCase().includes(needle),
    )),
  )
}

export function sortWardrobe(
  skins: ChampionWardrobeSkin[],
  sort: WardrobeSort,
  ranked: ReadonlyMap<string, Pick<RankingRow, 'rank'>>,
) {
  // Preserve the server's tiebreaks for equal Elo, and put unknowns last.
  return [...skins].sort((a, b) => {
    switch (sort) {
      case 'Battle Rating':
        return (ranked.get(a.id)?.rank ?? Infinity) - (ranked.get(b.id)?.rank ?? Infinity) || a.num - b.num
      case 'Price':
        return (a.cost ?? Infinity) - (b.cost ?? Infinity) || a.num - b.num
      case 'Newest':
      case 'Release Order':
        if (!a.release || !b.release) return Number(!a.release) - Number(!b.release) || a.num - b.num
        return (sort === 'Newest' ? -1 : 1) * a.release.localeCompare(b.release) || a.num - b.num
    }
  })
}

export function skinFactLine({ cost, release, sets }: Pick<RankingRow, 'cost' | 'release'> & { sets?: string[] }) {
  return [
    cost == null ? null : `${cost.toLocaleString('en-US')} RP`,
    release?.slice(0, 4),
    sets?.[0],
  ].filter(Boolean).join(' · ')
}
