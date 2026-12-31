import { describe, expect, it } from 'vitest'
import {
  championBattleCta,
  championTitle,
  filterWardrobe,
  skinFactLine,
  sortWardrobe,
  wardrobeTraits,
} from './championPageHelpers'
import type { ChampionWardrobeSkin } from './types'

const unknown: ChampionWardrobeSkin = {
  id: '1', num: 1, name: 'New Ahri', slug: 'new-ahri-1', championId: 'Ahri',
  championName: 'Ahri', splashUrl: '', cost: null, rarity: null, release: null,
  availability: null, sets: [],
}
const coven = {
  ...unknown, id: '2', num: 2, name: 'Coven Ahri', sets: ['Coven', 'Other'],
  cost: 1350, release: '2021-08-12', availability: 'Legacy',
}
const guardian = {
  ...unknown, id: '3', num: 3, name: 'Star Guardian Ahri', cost: 1820, release: '2017-09-06',
}
const skins = [unknown, coven, guardian]

it('capitalizes only the first letter of a champion title', () => {
  expect(championTitle('the Rogue Assassin')).toBe('The Rogue Assassin')
  expect(championTitle('The Ashen Exorcist')).toBe('The Ashen Exorcist')
  expect(championTitle('')).toBe('')
})

describe('champion battle action', () => {
  it('requests the only skin by numeric id without a champion filter', () => {
    expect(championBattleCta([coven], 'empty', 'Ahri')).toStrictEqual({
      label: 'Battle Coven Ahri',
      search: { skin: 2 },
    })
  })

  it('uses the shared ranking label and default champion scope for larger pools', () => {
    expect(championBattleCta([coven, guardian], 'provisional', 'Ahri')).toStrictEqual({
      label: 'Vote on Ahri skins',
      search: undefined,
    })
    expect(championBattleCta(skins, 'settled', 'Ahri').label).toBe('Battle Ahri skins')
    expect(championBattleCta([], 'empty', 'Ahri').search).toBeUndefined()
  })
})

describe('wardrobe filters', () => {
  it('offers only relevant traits and combines them with name or skin line searches', () => {
    expect(wardrobeTraits([unknown])).toEqual(['All'])
    expect(wardrobeTraits(skins)).toEqual(['All', 'Legendary+', '1350 RP', 'Legacy'])
    expect(filterWardrobe(skins, '  CoVeN ', 'Legacy')).toEqual([coven])
    expect(filterWardrobe(skins, 'other', '1350 RP')).toEqual([coven])
    expect(filterWardrobe(skins, 'coven', 'Legendary+')).toEqual([])
    expect(filterWardrobe(skins, '', 'Legendary+')).toEqual([guardian])
    expect(filterWardrobe(skins, '', 'All')).toEqual(skins)
  })

  it.each(['Legendary', 'Ultimate', 'Mythic', 'Exalted', 'Transcendent'])(
    'includes unpriced %s skins in Legendary+', (rarity) => {
      expect(wardrobeTraits([{ ...unknown, rarity }])).toEqual(['All', 'Legendary+'])
    },
  )
})

it('sorts by server rank, release date in both directions or price, always putting unknowns last', () => {
  const ranks = new Map([['2', { rank: 2 }], ['3', { rank: 1 }]])
  expect(sortWardrobe(skins, 'Battle Rating', ranks)).toEqual([guardian, coven, unknown])
  expect(sortWardrobe(skins, 'Newest', ranks)).toEqual([coven, guardian, unknown])
  expect(sortWardrobe(skins, 'Release Order', ranks)).toEqual([guardian, coven, unknown])
  expect(sortWardrobe(skins, 'Price', ranks)).toEqual([coven, guardian, unknown])
  expect(skins).toEqual([unknown, coven, guardian])
})

it('prints only known facts and the primary skin line, with no dangling separators', () => {
  expect(skinFactLine(coven)).toBe('1,350 RP · 2021 · Coven')
  expect(skinFactLine(guardian)).toBe('1,820 RP · 2017')
  expect(skinFactLine({ cost: null, release: '2020-01-01' })).toBe('2020')
  expect(skinFactLine(unknown)).toBe('')
})
