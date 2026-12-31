import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Jimp } from 'jimp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { setMeta } from './catalog'
import { puzzleDay } from './daily'
import { appendEvent, getDb } from './db'
import { buildRankingOgMeta, buildSkinOgMeta, rankingsOgResponse, skinOgResponse } from './og'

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
    url === '/1.jpg' ? new Response(new Uint8Array(splash)) : new Response(null, { status: 404 }),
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
      standing: "Akali's #1 of 12 skins",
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
      standing: `Akali's #${championRank} of 12 skins`,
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
      standing: '#1,200 of 2,345 overall',
      badge: '#1,200',
      headline: 'of 2,345 overall',
      proof: '300 battles · 53 voters',
      hook: 'Rank it against the roster',
      cta: 'Vote now →',
    })
  })

  it.each([
    ['Akali', 12, 0, 'provisional', 'An Akali Skin'],
    ['Lux', 7, 1, 'empty', 'A Lux Skin'],
    ['Locke', 1, 0, 'empty', 'Only Locke Skin'],
    ['Ezreal', 1, -1, 'confident', 'Only Ezreal Skin'],
  ] as const)('invites a first vote for %s without a rank or proof', (
    championName, championTotal, battles, confidence, standing,
  ) => {
    expect(buildSkinOgMeta({
      ...state, championName, championTotal, battles, confidence,
    })).toMatchObject({
      mode: 'empty',
      label: 'NO BATTLES YET',
      standing,
      proof: '',
      hook: 'No votes yet · rate it first',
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
        ('14', 1700, 300, 4, 'today'), ('16', 2000, 50, 300, 'today'),
        ('100', 1875, 300, 1, 'today');
    `)
    vote('one', '10', '11')
    vote('one', '11', '12')
    for (let i = 0; i < 100; i++) vote(`guest-${i}`, '13', '16')
  })

  async function render(id: string) {
    const response = await skinOgResponse(id)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600')
    const png = Buffer.from(await response.arrayBuffer())
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    const image = await Jimp.fromBuffer(png)
    expect([image.width, image.height]).toEqual([1200, 630])
    return image
  }

  it.each([
    ['10', 'provisional-1-1-1-1-6', 0xd6b66fff],
    ['11', 'provisional-2-3-2-1-6', 0xeef3faff],
    ['12', 'provisional-3-4-3-1-6', 0xc98a55ff],
    ['13', 'settled-4-5-200-100-6', 0xf0d27aff],
    ['14', 'provisional-5-6-4-0-6', 0xf0d27aff],
    ['100', 'single-1-2-1-0-1', 0xd6b66fff],
    ['15', 'empty-0-0-0-0-6', null],
    ['7', 'empty-0-0-0-0-1', null],
  ] as const)('renders skin %s with the correct medal and cache key (%s)', async (id, key, medal) => {
    const image = await render(id)
    expect(cards(id)).toEqual([`og-skin-v7-${id}-${key}-${puzzleDay()}.png`])
    // Check the medal region independently of similarly colored brand and CTA pixels.
    const colors = new Set<number>()
    image.scan(70, 315, 130, 105, (x, y) => { colors.add(image.getPixelColor(x, y)) })
    if (medal) expect(colors.has(medal)).toBe(true)
    else expect(colors.has(0xd6b66fff)).toBe(false)
    if (id === '10') expect(image.getPixelColor(1000, 300)).not.toBe(0x050a12ff)
    else expect(image.getPixelColor(1000, 300)).toBe(0x050a12ff)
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

    vote('two', '1', '16')
    getDb().exec("UPDATE skin_ratings SET battles = 5 WHERE skin_id = '1'")
    await render('1')
    expect(cards('1')).toEqual([expect.stringContaining('-provisional-1-7-5-1-3-')])
    expect(cards('10')).toEqual(other)
  })

  it.each(['999999', 'invalid'])('returns 404 without fetching a splash for %s', async (id) => {
    const fetches = vi.mocked(fetch).mock.calls.length
    expect((await skinOgResponse(id)).status).toBe(404)
    expect(vi.mocked(fetch).mock.calls).toHaveLength(fetches)
  })
})
