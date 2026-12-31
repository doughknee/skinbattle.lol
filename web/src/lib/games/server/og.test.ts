import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Jimp } from 'jimp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DroughtState } from '../types'
import { championsCatalogState, setMeta, skinsCatalogState } from './catalog'
import { puzzleDay } from './daily'
import { appendEvent, getDb } from './db'
import { factsFor } from './facts'
import { droughtIndex } from './insights'
import {
  buildChampionsOgMeta, buildDroughtOgMeta, buildRankingOgMeta, buildSkinOgMeta, buildSkinsOgMeta,
  ogCardResponse, rankingsOgResponse, skinOgResponse,
} from './og'

vi.mock('./insights', () => ({ droughtIndex: vi.fn() }))

// db.ts resolves its data directory at import time. Isolate both SQLite and
// the PNG cache so every run exercises the renderer without touching dev data.
const dataDir = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'ranking-og-'))
  vi.stubEnv('GAMES_DATA_DIR', dir)
  return dir
})

afterAll(() => {
  getDb().close()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(dataDir, { recursive: true, force: true })
})

describe('buildRankingOgMeta', () => {
  const state = {
    slice: 'champion-akali',
    totalCount: 3,
    answer: { confidence: 'provisional' as const },
    rows: [{ battles: 1 }],
    leaderVoters: { members: 0, guests: 1 },
  }

  it('shows a provisional leader with singular proof even if only one skin is rated', () => {
    expect(buildRankingOgMeta(state)).toEqual({
      mode: 'provisional',
      label: 'EARLY LEADER · NEEDS VOTES',
      battles: 1,
      voters: 1,
      proof: '1 battle · 1 voter',
      hook: 'Think they got it wrong?',
      cta: 'Vote now →',
    })
  })

  it('formats the settled leader sample and combines members with guests', () => {
    expect(buildRankingOgMeta({
      ...state,
      answer: { confidence: 'confident' },
      rows: [{ battles: 12345 }, { battles: 9 }],
      leaderVoters: { members: 1000, guests: 6 },
    })).toMatchObject({
      mode: 'settled',
      label: 'COMMUNITY SETTLED',
      proof: '12,345 battles · 1,006 voters',
      hook: 'Think they got it wrong?',
      cta: 'Vote now →',
    })
  })

  it('omits proof and invites the first vote on an empty slice', () => {
    expect(buildRankingOgMeta({
      ...state,
      answer: { confidence: 'empty' },
      rows: [],
      leaderVoters: { members: 0, guests: 0 },
    })).toMatchObject({
      mode: 'empty',
      label: 'NO BATTLES YET',
      proof: '',
      hook: 'No votes yet · claim #1',
      cta: 'Cast first vote →',
    })
  })

  it('keeps an unrated one-skin champion in the empty state', () => {
    expect(buildRankingOgMeta({
      slice: 'champion-locke',
      totalCount: 1,
      rows: [],
      answer: { confidence: 'empty' },
      leaderVoters: { members: 0, guests: 0 },
    })).toMatchObject({
      mode: 'empty',
      label: 'NO BATTLES YET',
      proof: '',
      cta: 'Cast first vote →',
    })
  })

  it('only uses the single-skin label for a champion and omits zero voters', () => {
    const single = { ...state, totalCount: 1, leaderVoters: { members: 0, guests: 0 } }
    expect(buildRankingOgMeta(single)).toMatchObject({
      mode: 'single',
      label: 'CHAMPION SKIN',
      proof: '1 battle',
      hook: 'Rank it against the roster',
      cta: 'Vote now →',
    })
    expect(buildRankingOgMeta({ ...single, slice: 'year-2026' }).mode).toBe('provisional')
  })
})

beforeAll(async () => {
  const splash = await new Jimp({ width: 16, height: 9, color: 0xd6b66fff }).getBuffer('image/jpeg')
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/4.jpg' ? new Response(null, { status: 404 }) : new Response(new Uint8Array(splash)),
  ))

  const db = getDb()
  setMeta(db, 'dd_version', '1')
  setMeta(db, 'catalog_rev', 'cdragon-1')
  setMeta(db, 'synced_at', new Date().toISOString())
  db.exec(`
    INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url) VALUES
      ('1', 'Akali', 'Akali', 1, 'K/DA Akali', '/1.jpg'),
      ('2', 'Akali', 'Akali', 2, 'True Damage Know My Name Akali', '/2.jpg'),
      ('3', 'Akali', 'Akali', 3, 'PROJECT: Akali', '/3.jpg'),
      ('4', 'Ezreal', 'Ezreal', 1, 'Pulsefire Ezreal', '/4.jpg'),
      ('5', 'Irelia', 'Irelia', 1, 'Divine Sword Irelia', '/5.jpg'),
      ('6', 'Irelia', 'Irelia', 2, 'High Noon Irelia', '/6.jpg'),
      ('7', 'Locke', 'Locke', 1, 'Locke Skin', '/7.jpg');
    INSERT INTO skin_ratings (skin_id, rating, uncertainty, battles, updated_at) VALUES
      ('1', 1600, 300, 4, 'today'), ('2', 1550, 300, 2, 'today'),
      ('3', 1500, 300, 2, 'today'), ('4', 1450, 300, 1, 'today');
  `)
})

describe('rankingsOgResponse', () => {
  it.each([
    ['champion-akali', 'podium with splash'],
    ['champion-ezreal', 'single skin with unavailable splash'],
    ['champion-irelia', 'empty ranking'],
    ['champion-locke', 'unrated single skin'],
    ['all', 'long headline with a full podium'],
  ])('renders %s (%s) as a 1200x630 PNG', async (slice) => {
    const response = await rankingsOgResponse(slice)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    const png = Buffer.from(await response.arrayBuffer())
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect(png.readUInt32BE(16)).toBe(1200)
    expect(png.readUInt32BE(20)).toBe(630)
  })

  it('keys the cached card by the leader sample and the full slice size', async () => {
    await rankingsOgResponse('champion-akali')
    expect(readdirSync(join(dataDir, 'cache'))).toContainEqual(
      expect.stringMatching(/^og-rankings-v7-champion-akali-provisional-1-2-3-4-0-3-/),
    )
  })

  it('replaces the stale PNG after a battle without pruning another slice', async () => {
    const dir = join(dataDir, 'cache')
    const cards = (champion: string) => readdirSync(dir).filter(
      (name) => name.startsWith(`og-rankings-v7-champion-${champion}-`) && name.endsWith('.png'),
    )
    expect((await rankingsOgResponse('champion-ezreal')).status).toBe(200)
    expect((await rankingsOgResponse('champion-akali')).status).toBe(200)
    const akali = cards('akali')
    expect(akali).toHaveLength(1)
    expect(cards('ezreal')).toEqual([expect.stringContaining('-single-4-1-0-1-')])

    getDb().exec("UPDATE skin_ratings SET battles = 2 WHERE skin_id = '4'")
    expect((await rankingsOgResponse('champion-ezreal')).status).toBe(200)
    expect(cards('ezreal')).toEqual([expect.stringContaining('-single-4-2-0-1-')])
    expect(cards('akali')).toEqual(akali)
  })

  it('returns 404 for an invalid slice', async () => {
    expect((await rankingsOgResponse('champion-unknown')).status).toBe(404)
  })
})

describe("ogCardResponse('drought')", () => {
  const dir = join(dataDir, 'cache')
  const cards = () => readdirSync(dir).filter((name) => /^og-drought-v(4|7)-.*\.png$/.test(name))

  beforeEach(() => {
    mkdirSync(dir, { recursive: true })
    for (const name of cards()) rmSync(join(dir, name))
    vi.mocked(fetch).mockClear()
  })

  function drought(...waits: number[]): DroughtState {
    const names = ['Aurelion Sol', 'Tahm Kench', 'Renata Glasc', 'Kennen', 'Skarner']
    return {
      date: '2026-12-31', snapshotAt: '2026-12-30', patch: '16.24', undated: [],
      rows: waits.map((days, i) => ({
        rank: i + 1, championId: names[i]?.replaceAll(' ', '') ?? String(i),
        championName: names[i] ?? `Champion ${i}`, days,
        lastSkinId: String(i + 1), lastSkinSlug: 'last', lastSkinName: 'Last',
        lastSkinSplashUrl: `/last-${i + 1}.jpg`, lastSkinDate: '2023-01-01', skinCount: 1,
      })),
      stats: {
        champions: waits.length, longestDays: waits[0] ?? 0,
        overTwoYears: waits.filter((days) => days >= 730).length,
        averageDays: waits.length ? Math.round(waits.reduce((a, b) => a + b) / waits.length) : 0,
      },
    }
  }

  async function render(state: DroughtState, maxAge = 3600) {
    vi.mocked(droughtIndex).mockResolvedValueOnce(state)
    const response = await ogCardResponse('drought')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toBe(`public, max-age=${maxAge}`)
    const png = Buffer.from(await response.arrayBuffer())
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
    return png
  }

  it('counts the whole club, renders three medals and aligns waits beside long names', async () => {
    const state = drought(1406, 1200, 1100, 1000, 999)
    const meta = buildDroughtOgMeta(state)
    expect(meta).toMatchObject({
      label: 'DROUGHT INDEX', headline: '1,406 Days Without a Skin', proof: '4 in 1,000-Day Club',
      hook: 'Where is your main?', cta: 'Check the wait →',
    })
    expect(meta.top).toEqual(state.rows.slice(0, 3))
    const png = await render(state)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/last-1.jpg', expect.anything())
    expect(cards()).toEqual([
      expect.stringMatching(/^og-drought-v7-2026-12-31-AurelionSol-1406-TahmKench-1200-RenataGlasc-1100-4-5-5-/),
    ])
    const image = await Jimp.fromBuffer(png)
    expect(image.getPixelColor(1000, 300)).not.toBe(0x050a12ff)
    const headlineRows = new Set<number>()
    let headlineRight = 0
    image.scan(0, 148, 1200, 92, (x, y) => {
      if (image.getPixelColor(x, y) !== 0xffffffff) return
      headlineRows.add(y)
      headlineRight = Math.max(headlineRight, x)
    })
    expect([...headlineRows].filter((y) => !headlineRows.has(y - 1))).toHaveLength(1)
    expect(headlineRight).toBeLessThanOrEqual(56 + 660)

    const medals = new Set<number>()
    image.scan(70, 245, 80, 240, (x, y) => { medals.add(image.getPixelColor(x, y)) })
    for (const color of [0xd6b66fff, 0xeef3faff, 0xc98a55ff]) expect(medals.has(color)).toBe(true)

    // In "1,406d" the comma should sit next to the 1, without a blank half-cell.
    const ink = new Set<number>()
    image.scan(540, 265, 180, 52, (x, y) => {
      if (image.getPixelColor(x, y) === 0xf0d27aff) ink.add(x)
    })
    const columns = [...ink].sort((a, b) => a - b)
    const firstEnd = columns.find((x) => !ink.has(x + 1))!
    const commaStart = columns.find((x) => x > firstEnd)!
    expect(commaStart - firstEnd).toBeLessThanOrEqual(10)

    // The three trailing "d" glyphs must end at the same edge, inside the panel.
    const edges = [265, 350, 415].map((top, i) => {
      let right = 0
      image.scan(540, top, 200, 52, (x, y) => {
        if (image.getPixelColor(x, y) === (i === 0 ? 0xf0d27aff : 0xeef3faff)) right = Math.max(right, x)
      })
      return right
    })
    expect(Math.min(...edges)).toBeGreaterThan(700)
    expect(Math.max(...edges)).toBeLessThan(713)
    expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(2)
  })

  it('keeps the enlarged two-digit club proof on one line inside the column', async () => {
    const state = drought(1406, 1365, 1338, ...Array(9).fill(1000))
    expect(buildDroughtOgMeta(state).proof).toBe('12 in 1,000-Day Club')
    const image = await Jimp.fromBuffer(await render(state))
    const rows = new Set<number>()
    let right = 0
    image.scan(360, 95, 480, 85, (x, y) => {
      if (image.getPixelColor(x, y) !== 0xd6deecff) return
      rows.add(y)
      right = Math.max(right, x)
    })
    expect(rows.size).toBeGreaterThanOrEqual(24)
    expect(Math.max(...rows) - Math.min(...rows)).toBeLessThan(34)
    expect(right).toBeLessThan(56 + 676)
  })

  it.each([
    { waits: [], proof: '0 champions tracked' },
    { waits: [729], proof: '1 champion tracked' },
    { waits: [999, 730], proof: '2 waiting 2+ yrs' },
    { waits: [729, 500, 0], proof: '3 champions tracked' },
  ])('caches a card with $proof', async ({ waits, proof }) => {
    const state = drought(...waits)
    const meta = buildDroughtOgMeta(state)
    expect(meta.proof).toBe(proof)
    expect(meta.top).toHaveLength(waits.length)
    const png = await render(state)
    expect(cards()).toEqual([meta.filename])
    expect(fetch).toHaveBeenCalledTimes(waits.length ? 1 : 0)
    if (!waits.length) expect(meta.filename).toContain('-empty-')
    const image = await Jimp.fromBuffer(png)
    // The footer remains anchored even without a full podium.
    expect(image.getPixelColor(720, 555)).toBe(0xd6b66fff)
  })

  it('reuses the disk PNG and replaces only v4/v7 drought cards as each input changes', async () => {
    const other = 'og-games-v4-2026-12-30.png'
    writeFileSync(join(dir, other), 'other')
    writeFileSync(join(dir, 'og-drought-v4-2026-12-31.png'), 'legacy')
    const state = drought(1406, 1200, 1100, 1000)
    const { filename } = buildDroughtOgMeta(state)
    expect(filename).toMatch(/-r2\.png$/)
    writeFileSync(join(dir, filename.replace('-r2.png', '.png')), 'old layout')
    const png = await render(state)
    expect(cards()).toEqual([filename])
    let [previous] = cards()
    expect(readFileSync(join(dir, previous)).equals(png)).toBe(true)
    expect((await render(state)).equals(png)).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)

    async function refresh(next: DroughtState) {
      await render(next)
      const current = cards()
      expect(current).toHaveLength(1)
      expect(current[0]).not.toBe(previous)
      previous = current[0]
    }
    await refresh(drought(1406, 1200, 1100, 999)) // club count only
    await refresh(drought(1406, 1200, 1100, 729)) // two-year count only
    await refresh(drought(1406, 1200, 1100)) // tracked count only
    const next = drought(1406, 1200, 1099)
    await refresh(next)
    next.rows[1].championId = 'Kennen'
    await refresh(next)
    next.rows[1].championName = 'Kennen'
    await refresh(next)
    next.rows[0].lastSkinSplashUrl = '/corrected.jpg'
    await refresh(next)
    next.date = '2027-01-01'
    await refresh(next)
    expect(readdirSync(dir)).toContain(other)
  })

  it('never writes a missing splash fallback and retries the same key on recovery', async () => {
    const state = drought(1406, 1200, 1100)
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 500 }))
    const fallback = await Jimp.fromBuffer(await render(state, 60))
    expect(fallback.getPixelColor(1000, 300)).toBe(0x050a12ff)
    expect(cards()).toEqual([])

    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'))
    await render(state, 60)
    expect(cards()).toEqual([])
    const recovered = await Jimp.fromBuffer(await render(state))
    expect(recovered.getPixelColor(1000, 300)).not.toBe(0x050a12ff)
    expect(cards()).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})

describe('catalog share cards', () => {
  type Card = 'champions' | 'skins'
  const dir = join(dataDir, 'cache')
  const cards = (card: Card) => readdirSync(dir).filter((name) => name.startsWith(`og-${card}-`))

  beforeEach(() => {
    mkdirSync(dir, { recursive: true })
    for (const name of [...cards('champions'), ...cards('skins')]) rmSync(join(dir, name))
    vi.mocked(fetch).mockClear()
    const db = getDb()
    db.exec(`
      BEGIN;
      INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url)
        VALUES ('0', 'Akali', 'Akali', 0, 'Akali', '/base.jpg');
      INSERT INTO skin_ratings (skin_id, rating, uncertainty, battles, updated_at)
        VALUES ('5', 1599.8, 300, 1, 'today');
      UPDATE catalog_skins SET name = 'Prestige Masque of the Black Rose Katarina' WHERE id = '2';
    `)
    return () => { db.exec('ROLLBACK') }
  })

  async function render(card: Card, maxAge = 3600) {
    const response = await ogCardResponse(card)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toBe(`public, max-age=${maxAge}`)
    const png = Buffer.from(await response.arrayBuffer())
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
    return png
  }

  it('uses global rank to resolve rounded Elo ties and includes every ownable skin in the proof', async () => {
    const roster = await championsCatalogState()
    const champions = buildChampionsOgMeta({ ...roster, champions: [...roster.champions].reverse() })
    expect(champions).toMatchObject({
      mode: 'live', label: 'CHAMPION CATALOG', proof: '4 Champions · 7 Skins',
      headline: "Every Champion's Skins", hook: "Find your main's #1", cta: 'Browse roster →',
      splashUrl: '/1.jpg',
    })
    expect(champions.rows.map(({ id, value }) => [id, value])).toEqual([
      ['Akali', 1600], ['Irelia', 1600], ['Ezreal', 1450],
    ])
    expect(buildChampionsOgMeta(roster, () => undefined).splashUrl).toBe('/base.jpg')
    expect(buildChampionsOgMeta(roster, () => '/changed.jpg').filename).not.toBe(champions.filename)
    expect(buildChampionsOgMeta({ ...roster, totalSkins: 1971 }).proof).toBe('4 Champions · 1,971 Skins')

    const skins = buildSkinsOgMeta(await skinsCatalogState())
    expect(skins).toMatchObject({
      mode: 'live', label: 'SKIN CATALOG', proof: '7 Skins · 4 Champions',
      headline: 'Every League Skin, Ranked', hook: 'Filter by price, line & rank',
      cta: 'Explore catalog →', splashUrl: '/1.jpg',
    })
    expect(skins.rows.map(({ id, value }) => [id, value])).toEqual([
      ['1', 1600], ['5', 1600], ['2', 1550],
    ])
  })

  it.each(['champions', 'skins'] as const)('renders and refreshes only the %s cache family', async (card) => {
    const other = card === 'champions' ? 'skins' : 'champions'
    writeFileSync(join(dir, `og-${card}-v4-old.png`), 'legacy')
    writeFileSync(join(dir, `og-${other}-v7-other.png`), 'other')
    const png = await render(card)
    const first = cards(card)
    expect(first).toEqual([expect.stringMatching(new RegExp(`^og-${card}-v7-${puzzleDay()}-[a-f0-9]{16}[.]png$`))])
    expect((await render(card)).equals(png)).toBe(true)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/1.jpg', expect.anything())

    const image = await Jimp.fromBuffer(png)
    expect(image.getPixelColor(1000, 300)).not.toBe(0x050a12ff)
    // All three Elo labels end on the same edge, even with a long skin name.
    const edges = [260, 345, 415].map((top, i) => {
      let right = 0
      image.scan(550, top, 200, 55, (x, y) => {
        if (image.getPixelColor(x, y) === (i === 0 ? 0xf0d27aff : 0xeef3faff)) right = Math.max(right, x)
      })
      return right
    })
    expect(Math.min(...edges)).toBeGreaterThan(695)
    expect(Math.max(...edges)).toBeLessThan(714)
    expect(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(2)

    getDb().exec("UPDATE skin_ratings SET rating = 2085 WHERE skin_id = '5'")
    await render(card)
    const changed = cards(card)
    expect(changed).toHaveLength(1)
    expect(changed).not.toEqual(first)
    expect(fetch).toHaveBeenLastCalledWith('/5.jpg', expect.anything())
    getDb().exec("DELETE FROM catalog_skins WHERE id = '7'")
    await render(card)
    expect(cards(card)).toHaveLength(1)
    expect(cards(card)).not.toEqual(changed)
    expect(cards(other)).toEqual([`og-${other}-v7-other.png`])
  })

  it('keeps full catalog counts on one line inside the 660px heading column', async () => {
    // Extend the four champions and seven ownable skins to the reviewed totals.
    const insert = getDb().prepare(`
      INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url)
      VALUES (?, ?, ?, ?, 'Unrated', '/unused.jpg')
    `)
    for (let i = 0; i < 1971 - 7; i++) {
      const champion = `Champion${i % 169}`
      insert.run(`extra-${i}`, champion, champion, 1 + Math.floor(i / 169))
    }
    expect(buildChampionsOgMeta(await championsCatalogState()).proof).toBe('173 Champions · 1,971 Skins')
    for (const card of ['champions', 'skins'] as const) {
      const image = await Jimp.fromBuffer(await render(card))
      const ink = new Set<number>()
      let right = 0
      image.scan(300, 85, 900, 105, (x, y) => {
        if (image.getPixelColor(x, y) !== 0xd6deecff) return
        ink.add(y)
        right = Math.max(right, x)
      })
      expect(ink.size).toBeGreaterThanOrEqual(18)
      expect(Math.max(...ink) - Math.min(...ink)).toBeLessThan(30)
      expect(right).toBeGreaterThan(640)
      expect(right).toBeLessThanOrEqual(56 + 660)
    }
  })

  it('uses wardrobe sizes and base art for an unrated roster and no art for unrated skins', async () => {
    getDb().exec('DELETE FROM skin_ratings')
    const champions = buildChampionsOgMeta(await championsCatalogState())
    expect(champions.rows.map(({ value, unit }) => [value, unit])).toEqual([[3, 'skins'], [2, 'skins'], [1, 'skins']])
    expect(champions.splashUrl).toBe('/base.jpg')
    expect(buildSkinsOgMeta(await skinsCatalogState())).toMatchObject({ rows: [], splashUrl: null })
    await render('champions')
    await render('skins')
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/base.jpg', expect.anything())
    expect(cards('champions')).toEqual([champions.filename])
    expect(cards('skins')).toHaveLength(1)
  })

  it.each(['champions', 'skins'] as const)('retries a failed %s splash without caching the fallback', async (card) => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    await render(card, 60)
    expect(cards(card)).toEqual([])
    await render(card)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(cards(card)).toHaveLength(1)
  })
})

describe('buildSkinOgMeta', () => {
  const state = {
    championName: 'Akali',
    championRank: 1,
    championTotal: 12,
    globalRank: 42,
    ratedTotal: 2345,
    battles: 1,
    voters: { members: 0, guests: 1 },
    confidence: 'provisional' as const,
  }

  it('calls out an early leader without overselling one vote', () => {
    expect(buildSkinOgMeta(state)).toEqual({
      mode: 'provisional',
      label: 'EARLY LEADER · NEEDS VOTES',
      headline: 'of 12 Akali skins',
      championRank: 1,
      championTotal: 12,
      globalLine: '#42 of 2,345 overall',
      battles: 1,
      voters: 1,
      proof: '1 battle · 1 voter',
      hook: 'Think another skin wins?',
      cta: 'Vote now →',
    })
  })

  it.each([2, 3, 5])('shows the live standing at #%i and omits zero voters', (championRank) => {
    expect(buildSkinOgMeta({
      ...state, championRank, battles: 2, voters: { members: 0, guests: 0 },
    })).toMatchObject({
      mode: 'provisional',
      label: 'LIVE RATING · NEEDS VOTES',
      headline: 'of 12 Akali skins',
      championRank,
      proof: '2 battles',
      hook: 'Deserves higher or lower?',
      cta: 'Vote now →',
    })
  })

  it.each([1, 2])('keeps the rank-specific hook when #%i settles', (championRank) => {
    expect(buildSkinOgMeta({
      ...state, championRank, confidence: 'confident', battles: 12345,
      voters: { members: 1000, guests: 6 }, globalRank: 1234,
    })).toMatchObject({
      mode: 'settled',
      label: 'COMMUNITY SETTLED',
      globalLine: '#1,234 of 2,345 overall',
      proof: '12,345 battles · 1,006 voters',
      voters: 1006,
      hook: championRank === 1 ? 'Think another skin wins?' : 'Deserves higher or lower?',
    })
  })

  it('ranks an only skin against the roster, even with settled confidence', () => {
    expect(buildSkinOgMeta({
      ...state, championTotal: 1, confidence: 'confident', globalRank: 1200,
      battles: 300, voters: { members: 50, guests: 3 },
    })).toMatchObject({
      mode: 'single',
      label: 'CHAMPION SKIN',
      detail: 'Only Akali skin',
      badge: '#1,200',
      headline: 'of 2,345 overall',
      proof: '300 battles · 53 voters',
      hook: 'Rank it against the roster',
      cta: 'Vote now →',
    })
  })

  it('only gives a rated base look its global badge, never a wardrobe medal', () => {
    const meta = buildSkinOgMeta({ ...state, isBase: true, championRank: 0 })
    expect(meta).toMatchObject({
      mode: 'single', label: 'BASE SKIN', badge: '#42', headline: 'of 2,345 overall',
      detail: null, hook: 'Rank it against the roster',
    })
    expect(meta).not.toHaveProperty('championRank')
  })

  it('keeps an unrated base look distinct from the only non-base skin', () => {
    const meta = buildSkinOgMeta({ ...state, isBase: true, championTotal: 1, battles: 0 })
    expect(meta).toMatchObject({
      mode: 'empty', label: 'NO BATTLES YET', headline: 'Base Akali Skin',
      detail: 'Put this skin in the ring', hook: 'Where does it rank?',
    })
    expect(meta).not.toHaveProperty('badge')
  })

  it('omits a base look’s global badge when it falls below the rated field', () => {
    expect(buildSkinOgMeta({
      ...state, isBase: true, championRank: 0, globalRank: 11, ratedTotal: 10,
    })).toMatchObject({ label: 'BASE SKIN', badge: '', headline: 'Community rating' })
  })

  it.each([
    ['1002', '520 RP · 2010'],
    ['84071', 'Coven · 2023'],
  ])('shares catalog facts on the unrated card for %s', (id, detail) => {
    expect(buildSkinOgMeta({ ...state, facts: factsFor(id), battles: 0 })).toMatchObject({
      mode: 'empty', detail, proof: '', hook: 'Where does it rank?', cta: 'Cast first vote →',
    })
  })

  it.each([
    ['Akali', 12, 0, 'provisional', 'An Akali Skin'],
    ['Lux', 7, 1, 'empty', 'A Lux Skin'],
    ['Locke', 1, 0, 'empty', 'Only Locke Skin'],
    ['Ezreal', 1, -1, 'confident', 'Only Ezreal Skin'],
  ] as const)('invites a first vote for %s without a rank or proof', (
    championName, championTotal, battles, confidence, headline,
  ) => {
    expect(buildSkinOgMeta({
      ...state, championName, championTotal, battles, confidence,
    })).toMatchObject({
      mode: 'empty',
      label: 'NO BATTLES YET',
      headline,
      detail: 'Put this skin in the ring',
      proof: '',
      hook: 'Where does it rank?',
      cta: 'Cast first vote →',
    })
  })
})

describe('skinOgResponse', () => {
  const cards = (id: string) => readdirSync(join(dataDir, 'cache')).filter(
    (name) => name.startsWith(`og-skin-v7-${id}-`) && name.endsWith('.png'),
  )

  function vote(userId: string, winnerId: string, loserId: string) {
    appendEvent(getDb(), {
      userId, game: 'quick-battle', puzzleDate: puzzleDay(), type: 'battle_voted',
      payload: { winnerId, loserId }, questionAsked: 'vote', assetVersion: '1', trustTier: 'guest',
    })
  }

  beforeAll(() => {
    // Include a higher-rated base look and a skin without a rating. Only
    // the latter belongs in the denominator, and neither affects the rank.
    getDb().exec(`
      INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url) VALUES
        ('10', 'Evelynn', 'Evelynn', 1, 'K/DA Evelynn', '/1.jpg'),
        ('11', 'Evelynn', 'Evelynn', 2, 'Prestige K/DA ALL OUT Evelynn', '/11.jpg'),
        ('12', 'Evelynn', 'Evelynn', 3, 'Coven Evelynn', '/12.jpg'),
        ('13', 'Evelynn', 'Evelynn', 4, 'Soul Fighter Evelynn', '/13.jpg'),
        ('14', 'Evelynn', 'Evelynn', 5, 'Shadow Evelynn', '/14.jpg'),
        ('15', 'Evelynn', 'Evelynn', 6, 'Tango Evelynn', '/15.jpg'),
        ('16', 'Evelynn', 'Evelynn', 0, 'Evelynn', '/16.jpg'),
        ('100', 'Viego', 'Viego', 1, 'Lunar Beast Viego', '/100.jpg');
      INSERT INTO skin_ratings (skin_id, rating, uncertainty, battles, updated_at) VALUES
        ('10', 1900, 300, 1, 'today'), ('11', 1850, 300, 2, 'today'),
        ('12', 1800, 300, 3, 'today'), ('13', 1750, 80, 200, 'today'),
        ('14', 1700, 300, 4, 'today'), ('16', 1860, 50, 300, 'today'),
        ('100', 1875, 300, 1, 'today');
    `)
    vote('one', '10', '11')
    vote('one', '11', '12')
    for (let i = 0; i < 100; i++) vote(`guest-${i}`, '13', '16')
  })

  async function render(id: string, maxAge = 3600) {
    const response = await skinOgResponse(id)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toBe(`public, max-age=${maxAge}`)
    const png = Buffer.from(await response.arrayBuffer())
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    const image = await Jimp.fromBuffer(png)
    expect([image.width, image.height]).toEqual([1200, 630])
    return image
  }

  it.each([
    ['10', 'provisional-1-1-1-1-6-1900-300-10', 0xd6b66fff],
    ['11', 'provisional-2-3-2-1-6-1850-300-10', 0xeef3faff],
    ['12', 'provisional-3-4-3-1-6-1800-300-10', 0xc98a55ff],
    ['13', 'settled-4-5-200-100-6-1750-80-10', 0xf0d27aff],
    ['14', 'provisional-5-6-4-0-6-1700-300-10', 0xf0d27aff],
    ['100', 'single-1-2-1-0-1-1875-300-10', 0xd6b66fff],
    ['16', 'single-0-3-300-100-6-1860-50-10', 0xd6b66fff],
    ['15', 'empty-0-0-0-0-6-0-0-10', null],
    ['7', 'empty-0-0-0-0-1-0-0-10', null],
  ] as const)('renders skin %s with the correct medal and cache key (%s)', async (id, key, medal) => {
    const image = await render(id)
    expect(cards(id)).toEqual([`og-skin-v7-${id}-${key}-${puzzleDay()}.png`])
    // Check the medal region independently of similarly colored brand and CTA pixels.
    const colors = new Set<number>()
    image.scan(70, 315, 130, 105, (x, y) => { colors.add(image.getPixelColor(x, y)) })
    if (medal) expect(colors.has(medal)).toBe(true)
    else expect(colors.has(0xd6b66fff)).toBe(false)
    expect(image.getPixelColor(1000, 300)).not.toBe(0x050a12ff)
  })

  it('serves a short-lived fallback on splash 404 and caches the next successful fetch', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 404 }))
    const fallback = await render('5', 60)
    expect(fallback.getPixelColor(1000, 300)).toBe(0x050a12ff)
    expect(cards('5')).toEqual([])

    const recovered = await render('5')
    expect(recovered.getPixelColor(1000, 300)).not.toBe(0x050a12ff)
    expect(cards('5')).toHaveLength(1)
  })

  it.each(['2', '11'])('fits the long title on two lines over the dark column for skin %s', async (id) => {
    const image = await render(id)
    const rows = new Set<number>()
    let rightmost = 0
    image.scan(0, 160, 1200, 132, (x, y) => {
      if (image.getPixelColor(x, y) !== 0xffffffff) return
      rows.add(y)
      rightmost = Math.max(rightmost, x)
    })
    expect([...rows].filter((y) => !rows.has(y - 1))).toHaveLength(2)
    expect(rightmost).toBeLessThan(720)
  })

  it('reuses a PNG, then prunes only that skin after another battle', async () => {
    await render('10')
    const other = cards('10')
    await render('1')
    const fetches = vi.mocked(fetch).mock.calls.length
    await render('1')
    expect(vi.mocked(fetch).mock.calls).toHaveLength(fetches)
    expect(cards('1')).toEqual([expect.stringContaining('-provisional-1-7-4-0-3-')])

    vote('two', '1', '6')
    getDb().exec("UPDATE skin_ratings SET battles = 5 WHERE skin_id = '1'")
    await render('1')
    expect(cards('1')).toEqual([expect.stringContaining('-provisional-1-7-5-1-3-')])
    expect(cards('10')).toEqual(other)
  })

  it('refreshes the PNG for each rounded refit value and another skin entering the field', async () => {
    const db = getDb()
    async function checkKey(suffix: string) {
      await render('3')
      expect(cards('3')).toEqual([`og-skin-v7-3-provisional-3-9-2-0-3-${suffix}-${puzzleDay()}.png`])
    }
    db.exec('BEGIN')
    try {
      await checkKey('1500-300-10')
      db.exec("UPDATE skin_ratings SET rating = 1500.6 WHERE skin_id = '3'")
      await checkKey('1501-300-10')
      db.exec("UPDATE skin_ratings SET uncertainty = 299.4 WHERE skin_id = '3'")
      await checkKey('1501-299-10')
      db.exec(`INSERT INTO skin_ratings (skin_id, rating, uncertainty, battles, updated_at)
               VALUES ('5', 1300, 300, 1, 'today')`)
      await checkKey('1501-299-11')
    } finally {
      db.exec('ROLLBACK')
    }
  })

  it.each(['999999', 'invalid'])('returns 404 without fetching a splash for %s', async (id) => {
    const fetches = vi.mocked(fetch).mock.calls.length
    expect((await skinOgResponse(id)).status).toBe(404)
    expect(vi.mocked(fetch).mock.calls).toHaveLength(fetches)
  })
})
