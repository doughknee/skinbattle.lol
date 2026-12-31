// King of the Hill helpers for the duel arena. Pure so the reign rules are
// unit-testable without rendering the arena.
import type { BattleMode, BattlePair } from '~/lib/games/types'

export interface Reign {
  skinId: string
  count: number
}

// A defence extends the reign; any other winner starts a fresh one.
export function nextReign(reign: Reign | null, winnerId: string): Reign {
  return reign && reign.skinId === winnerId
    ? { skinId: winnerId, count: reign.count + 1 }
    : { skinId: winnerId, count: 1 }
}

// The server deals the champion in slot `a`. Keep the champion on the side it
// just won from so its splash never jumps across the seam. Pair tokens are
// order-independent, so swapping sides is safe. `seated` is false when the
// server fell back to an unrelated pair (e.g. the champion left the pool).
export function seatChampion(
  nextPair: BattlePair,
  side: 0 | 1,
  winnerId: string,
): { pair: BattlePair; seated: boolean } {
  const { a, b } = nextPair
  const champ = a.skinId === winnerId ? a : b.skinId === winnerId ? b : null
  if (!champ) return { pair: nextPair, seated: false }
  const challenger = champ === a ? b : a
  return {
    pair:
      side === 0
        ? { token: nextPair.token, a: champ, b: challenger }
        : { token: nextPair.token, a: challenger, b: champ },
    seated: true,
  }
}

// Soft escalation of the reigning glow: 1 win, 3+ wins, 5+ wins.
export function reignTier(count: number): 1 | 2 | 3 {
  return count >= 5 ? 3 : count >= 3 ? 2 : 1
}

export function reignLabel(count: number): string {
  return count === 1 ? 'King · 1 win' : `King · ${count} wins`
}

// Undo hands the matchup back in random order; restore the on-screen order
// the player last saw so neither splash swaps sides.
export function restoreOrder(pair: BattlePair, order: [string, string]): BattlePair {
  return pair.a.skinId === order[1] && pair.b.skinId === order[0]
    ? { token: pair.token, a: pair.b, b: pair.a }
    : pair
}

// What Undo should restore beside the matchup itself. The pair still on
// screen is only re-queued as `next` when both the undone vote and the
// current session are Random: a King of the Hill challenger pair carries the
// undone loser and must never leak into Random. A reign is only revived when
// King of the Hill is still on AND has not been switched off since the vote
// (a new generation means the player explicitly ended that reign).
export function resolveUndoTransition<P>(input: {
  voteMode: BattleMode
  currentMode: BattleMode
  snapshotReign: Reign | null
  snapshotGen: number
  currentGen: number
  currentPair: P
}): { next: P | null; reign: Reign | null } {
  const random = input.voteMode === 'shuffle' && input.currentMode === 'shuffle'
  const sameReign =
    input.currentMode === 'champion' && input.snapshotGen === input.currentGen
  return {
    next: random ? input.currentPair : null,
    reign: sameReign ? input.snapshotReign : null,
  }
}

// A background refill for Random's queued pair: prefer a candidate that
// shares no skin with the pair on screen.
export function pickRefill(
  current: BattlePair,
  candidates: Array<BattlePair | null | undefined>,
): BattlePair | null {
  const onScreen = new Set([current.a.skinId, current.b.skinId])
  return (
    candidates.find(
      (c): c is BattlePair => !!c && !onScreen.has(c.a.skinId) && !onScreen.has(c.b.skinId),
    ) ?? null
  )
}
