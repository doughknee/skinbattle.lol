// /battle's My Top 3 panel lives below the fold. Votes cast while it is shut
// or scrolled away must not each cost a personal-take round trip.

import { describe, expect, it } from 'vitest'
import { podiumChanged, shouldFetchTake, type TakeFetchInput } from './takeRefresh'

// Drives the page's effect: one decision per render, a fetch marks the revision.
function session() {
  let fetches = 0
  let fetchedRevision: number | null = null
  const render = (s: Omit<TakeFetchInput, 'fetchedRevision' | 'requested'> & { requested?: boolean }) => {
    if (!s.open || !s.unlocked) {
      fetchedRevision = null
      return
    }
    if (shouldFetchTake({ requested: false, ...s, fetchedRevision })) {
      fetches++
      fetchedRevision = s.revision
    }
  }
  return { render, fetches: () => fetches }
}

describe('My Top 3 refresh guard', () => {
  it('fetches nothing for votes 5 through 50 while the panel stays shut', () => {
    const s = session()
    for (let revision = 5; revision <= 50; revision++) {
      s.render({ open: false, unlocked: true, revision, visible: false })
    }
    expect(s.fetches()).toBe(0)
  })

  it('loads once on open, skips off-screen votes, reloads once back in view', () => {
    const s = session()
    s.render({ open: true, unlocked: true, revision: 7, visible: false, requested: true })
    expect(s.fetches()).toBe(1)
    for (let revision = 8; revision <= 27; revision++) {
      s.render({ open: true, unlocked: true, revision, visible: false })
    }
    expect(s.fetches()).toBe(1)
    s.render({ open: true, unlocked: true, revision: 27, visible: true })
    expect(s.fetches()).toBe(2)
    // In view with nothing new: no reload.
    s.render({ open: true, unlocked: true, revision: 27, visible: true })
    expect(s.fetches()).toBe(2)
  })

  it('reloads a stale take when the player asks, even before it scrolls in', () => {
    expect(
      shouldFetchTake({ open: true, unlocked: true, revision: 9, fetchedRevision: 6, visible: false, requested: true }),
    ).toBe(true)
    expect(
      shouldFetchTake({ open: true, unlocked: false, revision: 9, fetchedRevision: null, visible: true, requested: true }),
    ).toBe(false)
  })

  it('reloads after an off-screen undo and revote that lands on the same pick count', () => {
    const s = session()
    // Opened at 10 picks (revision 10), then scrolled up to keep voting.
    s.render({ open: true, unlocked: true, revision: 10, visible: true, requested: true })
    expect(s.fetches()).toBe(1)
    s.render({ open: true, unlocked: true, revision: 10, visible: false })
    // Undo (9 picks, revision 11), revote the other winner (10 picks, revision 12).
    s.render({ open: true, unlocked: true, revision: 11, visible: false })
    s.render({ open: true, unlocked: true, revision: 12, visible: false })
    expect(s.fetches()).toBe(1)
    // Back in view: same pick count as the last load, but a different take.
    s.render({ open: true, unlocked: true, revision: 12, visible: true })
    expect(s.fetches()).toBe(2)
  })

  it('flashes the dock only when the podium moved', () => {
    const rows = (...ids: string[]) => ids.map((skinId) => ({ skinId }))
    expect(podiumChanged(rows('1', '2', '3'), rows('1', '2', '3'))).toBe(false)
    expect(podiumChanged(rows('1', '2', '3'), rows('2', '1', '3'))).toBe(true)
    expect(podiumChanged(rows('1', '2'), rows('1', '2', '3'))).toBe(true)
  })
})
