import { describe, expect, it } from 'vitest'
import {
  droughtBarWidth,
  droughtCitation,
  droughtShareText,
  findSpotlight,
  fmtDate,
  inMilestone,
  milestoneCounts,
  normalizeChampionParam,
  rowAnchorId,
  sortDroughtRows,
  waitRankLabel,
  years,
  yearsLabel,
} from './droughtHelpers'
import type { DroughtRow } from './types'

const row = (over: Partial<DroughtRow>): DroughtRow => ({
  rank: 1,
  championId: 'Ezreal',
  championName: 'Ezreal',
  days: 100,
  lastSkinId: '81001',
  lastSkinSlug: 'nottingham-ezreal-81001',
  lastSkinName: 'Nottingham Ezreal',
  lastSkinSplashUrl: 'https://example.test/s.jpg',
  lastSkinDate: '2024-01-01',
  skinCount: 10,
  ...over,
})

const rows = [
  row({ rank: 1, championId: 'Skarner', championName: 'Skarner', days: 1406, lastSkinDate: '2023-01-01', skinCount: 4 }),
  row({ rank: 2, championId: 'Ivern', championName: 'Ivern', days: 1000, lastSkinDate: '2024-02-01', skinCount: 3 }),
  row({ rank: 3, championId: 'MonkeyKing', championName: 'Wukong', days: 800, lastSkinDate: '2024-06-01', skinCount: 9 }),
  row({ rank: 4, championId: 'Ahri', championName: 'Ahri', days: 89, lastSkinDate: '2026-10-01', skinCount: 18 }),
  row({ rank: 5, championId: 'Akali', championName: 'Akali', days: 89, lastSkinDate: '2026-10-01', skinCount: 15 }),
]

describe('milestones', () => {
  it('buckets on inclusive thresholds', () => {
    expect(inMilestone({ days: 1000 }, 'club')).toBe(true)
    expect(inMilestone({ days: 999 }, 'club')).toBe(false)
    expect(inMilestone({ days: 730 }, 'two-years')).toBe(true)
    expect(inMilestone({ days: 729 }, 'two-years')).toBe(false)
    expect(inMilestone({ days: 89 }, 'fresh')).toBe(true)
    expect(inMilestone({ days: 90 }, 'fresh')).toBe(false)
    expect(inMilestone({ days: 0 }, 'all')).toBe(true)
  })

  it('counts every lens, including empty ones', () => {
    expect(milestoneCounts(rows)).toEqual({ all: 5, club: 2, 'two-years': 3, fresh: 2 })
    expect(milestoneCounts([])).toEqual({ all: 0, club: 0, 'two-years': 0, fresh: 0 })
  })
})

describe('sortDroughtRows', () => {
  it('breaks day ties alphabetically in either direction', () => {
    const desc = sortDroughtRows(rows, 'days', -1).map((r) => r.championName)
    expect(desc).toEqual(['Skarner', 'Ivern', 'Wukong', 'Ahri', 'Akali'])
    const asc = sortDroughtRows(rows, 'days', 1).map((r) => r.championName)
    expect(asc).toEqual(['Ahri', 'Akali', 'Wukong', 'Ivern', 'Skarner'])
  })

  it('does not mutate its input', () => {
    const copy = [...rows]
    sortDroughtRows(rows, 'champion', 1)
    expect(rows).toEqual(copy)
  })
})

describe('droughtBarWidth', () => {
  it('scales against the longest wait with a visible floor', () => {
    expect(droughtBarWidth(1406, 1406)).toBe(100)
    expect(droughtBarWidth(703, 1406)).toBe(50)
    expect(droughtBarWidth(1, 1406)).toBe(2)
    expect(droughtBarWidth(0, 1406)).toBe(0)
    expect(droughtBarWidth(10, 0)).toBe(0)
    expect(droughtBarWidth(2000, 1406)).toBe(100)
  })
})

describe('spotlight', () => {
  it('normalizes and rejects hostile slugs', () => {
    expect(normalizeChampionParam('  MonkeyKing ')).toBe('monkeyking')
    expect(normalizeChampionParam('<script>')).toBeUndefined()
    expect(normalizeChampionParam('')).toBeUndefined()
    expect(normalizeChampionParam(42)).toBeUndefined()
  })

  it('finds ranked, undated and unknown champions', () => {
    const state = {
      rows,
      undated: [{ championId: 'Zaahen', championName: 'Zaahen', skinCount: 0 }],
    }
    expect(findSpotlight(state, 'monkeyking')).toMatchObject({ kind: 'ranked', row: { championName: 'Wukong' } })
    expect(findSpotlight(state, 'zaahen')).toEqual({ kind: 'undated', championId: 'Zaahen', championName: 'Zaahen', skinCount: 0 })
    expect(findSpotlight(state, 'nobody')).toBeNull()
    expect(findSpotlight(state, undefined)).toBeNull()
  })

  it('labels rank and anchors rows by slug', () => {
    expect(waitRankLabel(1)).toBe('Longest wait')
    expect(waitRankLabel(14)).toBe('#14 longest wait')
    expect(rowAnchorId('MonkeyKing')).toBe('drought-champ-monkeyking')
  })
})

describe('share and citation', () => {
  it('lists the top three with days and years', () => {
    const text = droughtShareText(rows)
    expect(text).toContain('🥇 Skarner: 1,406 days (3.8 years)')
    expect(text).toContain('🥉 Wukong: 800 days (2.1 years)')
    expect(text).not.toContain('Ahri')
    expect(text).not.toMatch(/—/)
  })

  it('floors years so the 2-year line is never crossed early', () => {
    expect(years(729)).toBe('1.9')
    expect(years(730)).toBe('1.9')
    expect(years(731)).toBe('2.0')
    expect(years(0)).toBe('0.0')
  })

  it('handles an empty index', () => {
    expect(droughtShareText([])).toMatch(/Skin Drought Index/)
  })

  it('formats the citation with a long UTC date', () => {
    expect(droughtCitation('2026-12-31')).toBe(
      'SkinBattle, "The Skin Drought Index", skinbattle.lol/rankings/drought, retrieved December 31, 2026.',
    )
  })

  it('formats dates in UTC and pluralizes years', () => {
    expect(fmtDate('2026-01-01')).toBe('Jan 1, 2026')
    expect(yearsLabel(366)).toBe('1.0 year')
    expect(yearsLabel(365)).toBe('0.9 years')
    expect(yearsLabel(1406)).toBe('3.8 years')
  })
})
