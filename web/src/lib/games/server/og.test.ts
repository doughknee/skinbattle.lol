import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Jimp } from 'jimp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { setMeta } from './catalog'
import { getDb } from './db'
import { buildRankingOgMeta, rankingsOgResponse } from './og'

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

describe('rankingsOgResponse', () => {
  beforeAll(async () => {
    const splash = await new Jimp({ width: 16, height: 9, color: 0xd6b66fff }).getBuffer('image/jpeg')
    vi.stubGlobal('fetch', async (url: string) =>
      url === '/1.jpg' ? new Response(new Uint8Array(splash)) : new Response(null, { status: 404 }),
    )

    const db = getDb()
    setMeta(db, 'dd_version', '1')
    setMeta(db, 'catalog_rev', 'cdragon-1')
    setMeta(db, 'synced_at', new Date().toISOString())
    db.exec(`
      INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url) VALUES
        ('1', 'Akali', 'Akali', 1, 'K/DA Akali', '/1.jpg'),
        ('2', 'Akali', 'Akali', 2, 'Prestige K/DA Akali (2022)', '/2.jpg'),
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
