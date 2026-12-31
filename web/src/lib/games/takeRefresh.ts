// When /battle's "My Top 3" panel should (re)load the player's personal take.
//
// The panel sits below the 100dvh arena, so a player who opened it and went
// back to voting cannot see it. Refetching on every vote there would be a
// server round trip per pick for a panel nobody is looking at. The rule:
//  - closed or still locked: never;
//  - opened and not loaded yet: load (the player just asked);
//  - loaded at the current revision: nothing to do;
//  - stale: reload once it is back in view, or when the player asks again.
export interface TakeFetchInput {
  open: boolean
  unlocked: boolean
  // Bumped on every vote AND every undo. A pick count can't stand in for it:
  // undo then revote the other way returns to the same count with a
  // different take behind it.
  revision: number
  // Revision at the panel's last load since it opened; null = not loaded yet.
  fetchedRevision: number | null
  // #personal-take intersects the viewport (true when that can't be observed).
  visible: boolean
  // The player just tapped My Top 3 and is being scrolled to the panel.
  requested: boolean
}

export function shouldFetchTake({
  open,
  unlocked,
  revision,
  fetchedRevision,
  visible,
  requested,
}: TakeFetchInput): boolean {
  if (!open || !unlocked) return false
  if (fetchedRevision === null) return true
  if (fetchedRevision === revision) return false
  return visible || requested
}

// The dock flashes only when the podium itself moved: a different skin or a
// different order. A rating nudge under an unchanged Top 3 is not news.
export function podiumChanged(
  before: readonly { skinId: string }[],
  after: readonly { skinId: string }[],
): boolean {
  return (
    before.length !== after.length || before.some((row, i) => row.skinId !== after[i].skinId)
  )
}
