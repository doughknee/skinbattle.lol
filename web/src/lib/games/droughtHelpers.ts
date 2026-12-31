// Pure helpers for /rankings/drought: the milestone lenses, the ?champion=
// spotlight, the relative duration bar, sort order, and the share and
// citation text. Client-safe and side-effect free, so every rule the page
// leans on is unit-tested in droughtHelpers.test.ts.

import type { DroughtRow, DroughtState } from './types'

// ─── formatting ─────────────────────────────────────────────────────────────

export const n = (v: number): string => v.toLocaleString('en-US')

// Parsed and printed as UTC: a date-only release must name the same day in
// every timezone, and must not shift between the server render and the client.
export const fmtDate = (iso: string, month: 'short' | 'long' = 'short'): string =>
  new Date(iso.length > 10 ? iso : `${iso}T00:00:00Z`).toLocaleDateString(
    'en-US',
    { month, day: 'numeric', year: 'numeric', timeZone: 'UTC' },
  )

// Floored, not rounded: 729 days must read 1.9 years, never a premature 2.0.
export const years = (days: number): string =>
  (Math.floor((days / 365.25) * 10) / 10).toFixed(1)

export const daysLabel = (days: number): string =>
  `${n(days)} ${days === 1 ? 'day' : 'days'}`

export const yearsLabel = (days: number): string => {
  const y = years(days)
  return `${y} ${y === '1.0' ? 'year' : 'years'}`
}

// ─── milestone lenses ───────────────────────────────────────────────────────

export const CLUB_DAYS = 1000
export const TWO_YEARS_DAYS = 730
export const FRESH_DAYS = 90

export type Milestone = 'all' | 'club' | 'two-years' | 'fresh'

export const MILESTONES: { key: Milestone; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'club', label: '1,000+ days' },
  { key: 'two-years', label: '2+ years' },
  { key: 'fresh', label: 'Fresh (<90d)' },
]

export function inMilestone(row: Pick<DroughtRow, 'days'>, m: Milestone): boolean {
  switch (m) {
    case 'club':
      return row.days >= CLUB_DAYS
    case 'two-years':
      return row.days >= TWO_YEARS_DAYS
    case 'fresh':
      return row.days < FRESH_DAYS
    default:
      return true
  }
}

export function milestoneCounts(rows: Pick<DroughtRow, 'days'>[]): Record<Milestone, number> {
  const counts: Record<Milestone, number> = { all: 0, club: 0, 'two-years': 0, fresh: 0 }
  for (const r of rows) {
    for (const { key } of MILESTONES) if (inMilestone(r, key)) counts[key]++
  }
  return counts
}

// ─── sorting ────────────────────────────────────────────────────────────────

export type SortKey = 'days' | 'champion' | 'skins' | 'released'
export type SortDir = 1 | -1

const VALUE: Record<SortKey, (r: DroughtRow) => string | number> = {
  days: (r) => r.days,
  champion: (r) => r.championName,
  skins: (r) => r.skinCount,
  released: (r) => r.lastSkinDate,
}

// Where each column starts when you first click it: longest drought, biggest
// wardrobe and most recent skin first; champions A to Z.
export const FIRST_DIR: Record<SortKey, SortDir> = {
  days: -1,
  champion: 1,
  skins: -1,
  released: -1,
}

// Champion name breaks every tie, so the order is total and the same list
// renders identically on the server and after hydration.
export function sortDroughtRows(rows: DroughtRow[], key: SortKey, dir: SortDir): DroughtRow[] {
  const read = VALUE[key]
  return [...rows].sort((a, b) => {
    const x = read(a)
    const y = read(b)
    return (
      (x < y ? -1 : x > y ? 1 : 0) * dir ||
      a.championName.localeCompare(b.championName, 'en-US')
    )
  })
}

// ─── the relative duration bar ──────────────────────────────────────────────

// Scaled against the longest drought. Any non-zero wait keeps a visible sliver
// so a fresh champion still reads as "a little", not "missing".
export function droughtBarWidth(days: number, longestDays: number): number {
  if (!(longestDays > 0) || !(days > 0)) return 0
  const pct = (100 * days) / longestDays
  return Math.min(100, Math.max(2, Math.round(pct * 10) / 10))
}

// ─── ?champion=<slug> spotlight ─────────────────────────────────────────────

// The spotlight key: a champion id lowercased (the same slug /champions/$id
// and /battle?champion= use). Anything else is dropped, so a hand-typed or
// hostile value can never reach the page as more than "no spotlight".
export function normalizeChampionParam(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const slug = raw.trim().toLowerCase()
  return /^[a-z0-9]{1,32}$/.test(slug) ? slug : undefined
}

export const championSlug = (championId: string): string => championId.toLowerCase()

export type Spotlight =
  | { kind: 'ranked'; row: DroughtRow }
  | { kind: 'undated'; championId: string; championName: string; skinCount: number }
  | null

export function findSpotlight(
  state: Pick<DroughtState, 'rows' | 'undated'>,
  slug: string | undefined,
): Spotlight {
  if (!slug) return null
  const row = state.rows.find((r) => championSlug(r.championId) === slug)
  if (row) return { kind: 'ranked', row }
  const u = state.undated.find((r) => championSlug(r.championId) === slug)
  if (u) {
    return { kind: 'undated', championId: u.championId, championName: u.championName, skinCount: u.skinCount }
  }
  return null
}

export const rowAnchorId = (championId: string): string =>
  `drought-champ-${championSlug(championId)}`

// "#14 longest wait", with the leader named plainly.
export const waitRankLabel = (rank: number): string =>
  rank === 1 ? 'Longest wait' : `#${rank} longest wait`

// ─── share + citation ───────────────────────────────────────────────────────

export const DROUGHT_PATH = '/rankings/drought'

// The hook, the top three, one ask. No link: shareOrCopy owns the link.
export function droughtShareText(top: Pick<DroughtRow, 'championName' | 'days'>[]): string {
  if (top.length === 0) {
    return 'The Skin Drought Index: days since every League champion got a skin.'
  }
  const medals = ['🥇', '🥈', '🥉']
  const lines = ['Longest skin droughts in League right now:']
  top.slice(0, 3).forEach((r, i) => {
    lines.push(`${medals[i]} ${r.championName}: ${daysLabel(r.days)} (${yearsLabel(r.days)})`)
  })
  lines.push('Find your main on the Skin Drought Index:')
  return lines.join('\n')
}

export function droughtCitation(retrievedIso: string): string {
  return `SkinBattle, "The Skin Drought Index", skinbattle.lol${DROUGHT_PATH}, retrieved ${fmtDate(retrievedIso, 'long')}.`
}
