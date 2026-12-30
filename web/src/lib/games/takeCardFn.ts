import { createServerFn } from '@tanstack/react-start'

interface TakeSkin {
  skinId: string
  skinName: string
  splashUrl: string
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

export function buildTakeShareText(state: PersonalTakeState): string {
  const { championName, picksInScope, yourTop3, communityTop3, top3Overlap } = state
  const size = yourTop3.length
  if (!size) return `Vote yours: ${takeBattleUrl(state)}`
  const leader = communityTop3[0]
  const comparison =
    state.poolSize < 3
      ? state.exactMatches === size ? 'Exact match' : 'Flipped #1'
      : `Overlap: ${top3Overlap}/${size}${state.exactMatches === 3 ? ' (exact order)' : ''}`
  return [
    `My ${championName ?? 'League Skin'} Top ${size} on SkinBattle (after ${picksInScope} ${picksInScope === 1 ? 'duel' : 'duels'}):`,
    ...yourTop3.map(
      ({ skinName, yourRank, communityRank }) =>
        `${yourRank}. ${skinName} (Community ${communityRank === null ? 'unranked' : '#' + communityRank})`,
    ),
    ...(leader ? [`Community #1: ${leader.skinName} · ${comparison}`] : []),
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
