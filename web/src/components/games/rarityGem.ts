// League client rarity gemstones (official CommunityDragon art in
// public/rarity/). Only these six tiers carry a gem in the client; Rare and
// Standard skins show none, so the duel does the same.
export const RARITY_GEM_TIERS = [
  'Epic',
  'Legendary',
  'Mythic',
  'Ultimate',
  'Exalted',
  'Transcendent',
] as const

export type RarityGemTier = (typeof RARITY_GEM_TIERS)[number]

export interface RarityGem {
  src: string
  label: RarityGemTier
}

const GEMS = new Map<string, RarityGem>(
  RARITY_GEM_TIERS.map((label) => [
    label.toLowerCase(),
    { src: `/rarity/${label.toLowerCase()}.png`, label },
  ]),
)

export function rarityGem(rarity: string | null | undefined): RarityGem | null {
  if (typeof rarity !== 'string') return null
  return GEMS.get(rarity.trim().toLowerCase()) ?? null
}
