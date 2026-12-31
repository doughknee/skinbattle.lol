import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { BattlePair, BattleSkin } from '~/lib/games/types'
import {
  nextReign,
  pickRefill,
  reignLabel,
  reignTier,
  resolveUndoTransition,
  restoreOrder,
  seatChampion,
  type Reign,
} from './kingOfTheHill'

const skin = (skinId: string): BattleSkin => ({
  skinId,
  name: `Skin ${skinId}`,
  championId: 'Ahri',
  championName: 'Ahri',
  splashUrl: `${skinId}.jpg`,
})
const pair = (a: string, b: string): BattlePair => ({ token: `${a}|${b}`, a: skin(a), b: skin(b) })
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

describe('King of the Hill reign', () => {
  it('crowns a new winner, extends a defence and resets on a dethrone', () => {
    const crowned = nextReign(null, 'champ')
    expect(crowned).toEqual({ skinId: 'champ', count: 1 })
    const defended = nextReign(nextReign(crowned, 'champ'), 'champ')
    expect(defended).toEqual({ skinId: 'champ', count: 3 })
    expect(nextReign(defended, 'upstart')).toEqual({ skinId: 'upstart', count: 1 })
  })

  it('escalates the glow at 3 and 5 wins and labels the count', () => {
    expect([1, 2, 3, 4, 5, 9].map(reignTier)).toEqual([1, 1, 2, 2, 3, 3])
    expect(reignLabel(1)).toBe('King · 1 win')
    expect(reignLabel(4)).toBe('King · 4 wins')
  })
})

describe('seatChampion', () => {
  // The server deals the champion in slot a.
  const dealt = pair('champ', 'challenger')

  it('keeps a left-side winner on the left', () => {
    const { pair: seated, seated: ok } = seatChampion(dealt, 0, 'champ')
    expect(ok).toBe(true)
    expect([seated.a.skinId, seated.b.skinId]).toEqual(['champ', 'challenger'])
    expect(seated.token).toBe(dealt.token)
  })

  it('swaps so a right-side winner stays on the right', () => {
    const { pair: seated, seated: ok } = seatChampion(dealt, 1, 'champ')
    expect(ok).toBe(true)
    expect([seated.a.skinId, seated.b.skinId]).toEqual(['challenger', 'champ'])
    expect(seated.token).toBe(dealt.token)
  })

  it('reports a fallback pair that dropped the champion', () => {
    const fallback = pair('x', 'y')
    expect(seatChampion(fallback, 1, 'champ')).toEqual({ pair: fallback, seated: false })
  })
})

describe('restoreOrder (undo)', () => {
  it('puts a reversed undo pair back in on-screen order', () => {
    const restored = restoreOrder(pair('b', 'a'), ['a', 'b'])
    expect([restored.a.skinId, restored.b.skinId]).toEqual(['a', 'b'])
    expect(restoreOrder(pair('a', 'b'), ['a', 'b'])).toEqual(pair('a', 'b'))
  })
})

describe('resolveUndoTransition', () => {
  const onScreen = pair('champ', 'challenger')
  const reign: Reign = { skinId: 'champ', count: 2 }
  const base = {
    voteMode: 'champion' as const,
    currentMode: 'champion' as const,
    snapshotReign: reign,
    snapshotGen: 0,
    currentGen: 0,
    currentPair: onScreen,
  }

  it('restores the exact reign and queues nothing within one King of the Hill run', () => {
    expect(resolveUndoTransition(base)).toEqual({ next: null, reign })
  })

  it('re-queues the on-screen pair only when both the vote and now are Random', () => {
    const random = { ...base, voteMode: 'shuffle' as const, currentMode: 'shuffle' as const }
    expect(resolveUndoTransition({ ...random, snapshotReign: null })).toEqual({
      next: onScreen,
      reign: null,
    })
  })

  it('never leaks a King of the Hill challenger pair into Random', () => {
    // KOTH vote, then switched to Random (gen bumped), then Undo.
    expect(
      resolveUndoTransition({ ...base, currentMode: 'shuffle', currentGen: 1 }),
    ).toEqual({ next: null, reign: null })
  })

  it('does not queue a Random pair after switching into King of the Hill', () => {
    expect(
      resolveUndoTransition({ ...base, voteMode: 'shuffle', snapshotReign: null }),
    ).toEqual({ next: null, reign: null })
  })

  it('never revives a reign ended by toggling off and back on before Undo', () => {
    expect(resolveUndoTransition({ ...base, currentGen: 1 })).toEqual({
      next: null,
      reign: null,
    })
  })

  it('restores a first-vote reign of null (crowned by the undone vote)', () => {
    expect(resolveUndoTransition({ ...base, snapshotReign: null })).toEqual({
      next: null,
      reign: null,
    })
  })
})

describe('pickRefill', () => {
  const onScreen = pair('a', 'b')

  it('prefers the first candidate that shares no skin with the pair on screen', () => {
    expect(pickRefill(onScreen, [pair('a', 'c'), pair('d', 'e')])).toEqual(pair('d', 'e'))
    expect(pickRefill(onScreen, [pair('c', 'd'), pair('e', 'f')])).toEqual(pair('c', 'd'))
  })

  it('returns null when every candidate overlaps or is missing', () => {
    expect(pickRefill(onScreen, [pair('b', 'c'), null, undefined])).toBeNull()
  })
})

describe('King of the Hill wiring', () => {
  const arena = read('./DiagonalDuelArena.tsx')
  const battle = read('../../routes/battle/index.tsx')

  it('defaults both the arena and /battle to Random (shuffle)', () => {
    expect(arena).toContain("mode = 'shuffle',")
    expect(battle).toContain("useState<BattleMode>('shuffle')")
    expect(battle).toContain('aria-pressed={kingMode}')
    expect(battle).toContain('disabled={arenaBusy}')
    expect(battle).toContain('icon={faChessKing}')
  })

  it('sends the live mode, snapshots the reign for undo and keys splashes per side', () => {
    expect(arena).toMatch(/submitBattleVote\(\{\s*data: \{[^}]*\bmode,/)
    expect(arena).toMatch(/setBeforeVote\(\{[^}]*\breign,/)
    expect(arena).toContain('setReign(restored.reign)')
    expect(arena).toContain('seated.seated && !modeChanged ? nextReign(reign, winner.skinId) : null')
    expect(arena).toContain('<picture key={`${side}:${skin.skinId}`} className="ab-picture">')
  })
})
