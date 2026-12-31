import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { RARITY_GEM_TIERS, rarityGem } from './rarityGem'

const publicDir = (file: string) =>
  fileURLToPath(new URL(`../../../public${file}`, import.meta.url))

describe('rarityGem', () => {
  it.each([
    ['Epic', '/rarity/epic.png'],
    ['Legendary', '/rarity/legendary.png'],
    ['Mythic', '/rarity/mythic.png'],
    ['Ultimate', '/rarity/ultimate.png'],
    ['Exalted', '/rarity/exalted.png'],
    ['Transcendent', '/rarity/transcendent.png'],
  ])('maps %s to its client gem', (tier, src) => {
    expect(rarityGem(tier)).toEqual({ src, label: tier })
  })

  it('is case- and whitespace-insensitive', () => {
    expect(rarityGem('  legendary ')).toEqual({ src: '/rarity/legendary.png', label: 'Legendary' })
    expect(rarityGem('MYTHIC')?.label).toBe('Mythic')
  })

  it.each([['Rare'], [null], [undefined], [''], ['Standard'], ['Prestige']])(
    'shows no gem for %s, like the League client',
    (rarity) => {
      expect(rarityGem(rarity)).toBeNull()
    },
  )

  it('ships a real PNG for every gem tier', () => {
    for (const tier of RARITY_GEM_TIERS) {
      const path = publicDir(rarityGem(tier)!.src)
      expect(existsSync(path), path).toBe(true)
      const bytes = readFileSync(path)
      expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG')
    }
  })
})
