import { createServerFn } from '@tanstack/react-start'

interface TakeSkin {
  skinId: string
  skinName: string
  splashUrl: string
  communityTied: boolean
}

export interface PersonalTakeSkin extends TakeSkin {
  yourRank: number
  communityRank: number | null
  rankDiff: number | null
}

export interface CommunityTakeSkin extends TakeSkin {
  communityRank: number
}

export interface PersonalTakeHotTake {
  skinName: string
  yourRank: number
  communityRank: number
  communityTied: boolean
}

export interface PersonalTakeState {
  championSlug: string | null
  championName: string | null
  picksInScope: number
  poolSize: number
  yourTop3: PersonalTakeSkin[]
  communityTop3: CommunityTakeSkin[]
  top3Overlap: number
  exactMatches: number
  hotTake: PersonalTakeHotTake | null
}

export function takeBattleUrl({ championSlug }: PersonalTakeState): string {
  return 'https://skinbattle.lol/battle' + (championSlug ? `?champion=${championSlug}` : '')
}

export function communityRankLabel({
  communityRank,
  communityTied,
}: Pick<PersonalTakeSkin, 'communityRank' | 'communityTied'>): string {
  if (communityRank === null) return 'unranked'
  return `${communityTied ? 'T' : ''}#${communityRank}`
}

export function twoSkinVerdict({ yourTop3, communityTop3 }: PersonalTakeState) {
  const rank = yourTop3[0]?.communityRank
  if (communityTop3.length < 2 || communityTop3[0].communityTied || rank == null) {
    return 'Community split'
  }
  return rank > 1 ? 'Flipped #1' : 'Exact match'
}

export function buildTakeShareText(state: PersonalTakeState): string {
  const { championName, picksInScope, yourTop3, communityTop3, top3Overlap, exactMatches } = state
  const size = yourTop3.length
  if (!size) return `Vote yours: ${takeBattleUrl(state)}`
  const leader = communityTop3[0]
  let comparison = `Overlap: ${top3Overlap}/${size}${exactMatches === size ? ' (exact order)' : ''}`
  if (state.poolSize === 2) {
    comparison = twoSkinVerdict(state)
  } else if (state.poolSize === 3) {
    comparison = exactMatches === 3 ? 'Exact order' : `Order match: ${exactMatches}/3`
  }
  return [
    `My ${championName ?? 'League Skin'} Top ${size} on SkinBattle (after ${picksInScope} ${picksInScope === 1 ? 'duel' : 'duels'}):`,
    ...yourTop3.map(
      (skin) => `${skin.yourRank}. ${skin.skinName} (Community ${communityRankLabel(skin)})`,
    ),
    ...(leader
      ? [`Community ${communityRankLabel(leader)}: ${leader.skinName} · ${comparison}`]
      : state.poolSize === 2 ? [comparison] : []),
    `Vote yours: ${takeBattleUrl(state)}`,
  ].join('\n')
}

interface TakeInput {
  restoreToken?: string | null
  champion?: string | null
}

export const fetchPersonalTake = createServerFn({ method: 'POST' })
  .inputValidator((input: TakeInput) => input)
  .handler(async ({ data }): Promise<PersonalTakeState> => {
    const { personalTakeState } = await import('./server/takeCard')
    return personalTakeState(data.restoreToken, data.champion)
  })
