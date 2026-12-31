// OG share-card renderer (server-only): every games surface gets a
// purpose-built 1200×630 image so links unfurl beautifully on
// Discord/Twitter/Reddit - "a citation that unfurls badly is a citation
// lost" (GAMES_ROADMAP, stable URLs & share cards).
//
// satori lays the card out from a plain VDOM (no React needed) using
// committed TTFs (web/assets/og - Cinzel + Inter, both OFL), then
// @resvg/resvg-js rasterizes to PNG. No system fonts, no headless browser -
// works identically in dev (Windows) and the alpine container.

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import satori from 'satori'
import { Resvg } from '@resvg/resvg-js'
import { DATA_DIR, getDb } from './db'
import { championsCatalogState, ensureCatalog, getCatalogSkin, skinsCatalogState } from './catalog'
import { filterAndSortChampions, filterAndSortSkins } from '../catalogHelpers'
import { factsFor, type SkinFacts } from './facts'
import { puzzleDay } from './daily'
import { communityBattleCount } from './quickbattle'
import { splashdleOgInfo } from './splashdle'
import { PALETTE, OG_RED } from '~/lib/brand'
import type { AnswerConfidence, AnswerVoters } from '../answer'
import type { ChampionsCatalogState, DroughtState, RankingsState, SkinsCatalogState } from '../types'

export const OG_CARDS = [
  'games',
  'splashdle',
  'quick-battle',
  'tier-list',
  'mirror',
  'price-check',
  'chroma-vision',
  'drought',
  'champions',
  'skins',
  'leaderboards',
] as const
export type OgCard = (typeof OG_CARDS)[number]
type StandardCard = Exclude<OgCard, 'drought' | 'champions' | 'skins'>

const W = 1200
const H = 630

// The downloadable tier-list share image is taller (5 tier rows of thumbnails).
const SHARE_W = 1200
const SHARE_H = 1000

// Tier colors for the share image, matching the in-app builder. [fill, text].
const TIER_HEX: Record<string, [string, string]> = {
  S: ['#c8423a', '#ffffff'],
  A: ['#d98a2b', '#0a1014'],
  B: ['#3fa05a', '#0a1014'],
  C: ['#3a78c8', '#ffffff'],
  D: ['#565a63', '#ffffff'],
}

// Hextech palette, sourced from the canonical brand constants (satori renders
// outside the browser, so it can't read the Tailwind/CSS tokens).
const C = {
  black: PALETTE['hextech-black'],
  gold1: PALETTE.gold1,
  gold2: PALETTE.gold2,
  gold5: PALETTE.gold5,
  blue2: PALETTE.blue2,
  grey1: PALETTE.grey1,
  icon: PALETTE.icon,
  red: OG_RED,
}

// ─── fonts ──────────────────────────────────────────────────────────────────

// Committed under web/assets/og; the Dockerfile copies them to /app/assets/og.
function fontsDir(): string {
  for (const dir of [
    process.env.OG_ASSETS_DIR,
    join(process.cwd(), 'assets', 'og'),
    join(process.cwd(), 'web', 'assets', 'og'),
  ]) {
    if (dir && existsSync(join(dir, 'Cinzel-Bold.ttf'))) return dir
  }
  throw new Error('OG fonts not found; expected web/assets/og/*.ttf')
}

let fontCache: { name: string; data: Buffer; weight: 400 | 600 | 700 }[] | null =
  null

function fonts() {
  if (fontCache) return fontCache
  const dir = fontsDir()
  fontCache = [
    { name: 'Cinzel', data: readFileSync(join(dir, 'Cinzel-Bold.ttf')), weight: 700 },
    { name: 'Inter', data: readFileSync(join(dir, 'Inter-Regular.ttf')), weight: 400 },
    { name: 'Inter', data: readFileSync(join(dir, 'Inter-SemiBold.ttf')), weight: 600 },
  ]
  return fontCache
}

// ─── tiny VDOM helpers (satori needs explicit flex everywhere) ──────────────

interface Node {
  type: string
  props: Record<string, unknown>
}

function el(
  type: string,
  style: Record<string, unknown>,
  ...children: (Node | string)[]
): Node {
  return {
    type,
    props: {
      style: { display: 'flex', ...style },
      children: children.length <= 1 ? children[0] : children,
    },
  }
}

const text = (
  content: string,
  style: Record<string, unknown>,
): Node => ({
  type: 'div',
  props: { style: { display: 'flex', ...style }, children: content },
})

const eyebrow = (s: string) =>
  text(s.toUpperCase(), {
    fontFamily: 'Inter',
    fontWeight: 600,
    fontSize: 24,
    letterSpacing: 8,
    color: C.gold2,
  })

const title = (s: string, size = 84) =>
  text(s, {
    fontFamily: 'Cinzel',
    fontWeight: 700,
    fontSize: size,
    color: C.gold1,
    lineHeight: 1.1,
  })

const body = (s: string, size = 30) =>
  text(s, {
    fontFamily: 'Inter',
    fontWeight: 400,
    fontSize: size,
    color: C.grey1,
    lineHeight: 1.45,
  })

// `cta` swaps the footer's right-hand line for a share card's ask - in gold,
// and large enough to survive a chat thumbnail.
function frame(bg: Node | null, content: Node[], cta?: string): Node {
  return el(
    'div',
    {
      width: W,
      height: H,
      backgroundColor: C.black,
      position: 'relative',
      fontFamily: 'Inter',
    },
    ...(bg ? [bg] : []),
    el(
      'div',
      {
        position: 'absolute',
        top: 24,
        left: 24,
        right: 24,
        bottom: 24,
        border: `2px solid ${C.gold5}`,
        flexDirection: 'column',
        // The words and the footer centre on the card as one group: a footer
        // pinned to the bottom edge read as extra headroom above the text.
        justifyContent: 'center',
        padding: 52,
      },
      el('div', { flexDirection: 'column', gap: 18 }, ...content),
      el(
        'div',
        { justifyContent: 'space-between', alignItems: 'baseline', marginTop: 44 },
        text('SKINBATTLE.LOL', {
          fontFamily: 'Cinzel',
          fontWeight: 700,
          fontSize: 30,
          letterSpacing: 6,
          color: C.gold2,
        }),
        cta
          ? text(cta, {
              fontFamily: 'Inter',
              fontWeight: 600,
              fontSize: 34,
              color: C.gold1,
            })
          : text('free · no account needed', {
              fontFamily: 'Inter',
              fontWeight: 400,
              fontSize: 24,
              color: C.grey1,
            }),
      ),
    ),
  )
}

// Center the original splash in the exposed part of the card. The leading
// edge of the crop is underneath the opaque portion of the scrim.
function rankingArt(dataUri: string): Node {
  return el(
    'div',
    { position: 'absolute', top: 0, left: 0, width: W, height: H, justifyContent: 'flex-end' },
    {
      type: 'img',
      props: {
        src: dataUri,
        width: 680,
        height: H,
        style: { objectFit: 'cover', objectPosition: '50% 22%', width: 680, height: H },
      },
    },
    el('div', {
      position: 'absolute',
      top: 0,
      left: 0,
      width: W,
      height: H,
      backgroundImage:
        'linear-gradient(to right, #050a12 0%, #050a12 46%, rgba(5,10,18,0.88) 56%, rgba(5,10,18,0.34) 69%, rgba(5,10,18,0.06) 85%, rgba(5,10,18,0.18) 100%)',
    }),
    el('div', {
      position: 'absolute',
      top: 0,
      left: 0,
      width: W,
      height: H,
      backgroundImage:
        'linear-gradient(to top, rgba(5,10,18,0.68) 0%, rgba(5,10,18,0) 28%)',
    }),
  )
}

// ─── data ───────────────────────────────────────────────────────────────────

async function fetchAsDataUri(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return `data:image/jpeg;base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

// The share cards' backdrop, composed with jimp (already here for the
// Splashdle crops) because satori has neither blur nor masks: the splash
// blurred edge to edge, with the crisp splash blended back in from the middle
// rightward through a horizontal alpha ramp. The satori overlay on top
// (shareBg) then leans dark on the left - black plus blur behind the words -
// and lifts to a light tint on the right, so the skin itself reads at near
// full strength where no words are. Contrast where the type is, art where it
// is not: what a chat thumbnail needs.
// The text column runs to ~90% of the width on its longest lines, so the
// crisp art only takes over on the right third; long lines still sit on the
// black-and-blur side.
const BLEND_FROM = 0.5 // the crisp art starts here, as a fraction of the width
const BLEND_TO = 0.74 // ...and is fully crisp from here

async function composeBackdrop(source: Buffer, crisp: boolean): Promise<string | null> {
  try {
    const { Jimp } = await import('jimp')
    const src = await Jimp.fromBuffer(source)
    src.cover({ w: W, h: H })
    const blurred = src.clone().blur(16)
    if (crisp) {
      // Grayscale ramp: black (transparent) on the left, white (opaque) on
      // the right, so masking the crisp copy with it fades the art in left to
      // right.
      const ramp = new Jimp({ width: W, height: H, color: 0x000000ff })
      const x0 = Math.round(W * BLEND_FROM)
      const x1 = Math.round(W * BLEND_TO)
      ramp.scan((x, _y, idx) => {
        const t = x <= x0 ? 0 : x >= x1 ? 1 : (x - x0) / (x1 - x0)
        const v = Math.round(255 * t)
        ramp.bitmap.data[idx] = v
        ramp.bitmap.data[idx + 1] = v
        ramp.bitmap.data[idx + 2] = v
        ramp.bitmap.data[idx + 3] = 255
      })
      const sharp = src.clone().mask({ src: ramp })
      blurred.composite(sharp, 0, 0)
    }
    const jpg = await blurred.getBuffer('image/jpeg', { quality: 84 })
    return `data:image/jpeg;base64,${jpg.toString('base64')}`
  } catch {
    return null
  }
}

async function shareBackground(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return null
    return composeBackdrop(Buffer.from(await res.arrayBuffer()), true)
  } catch {
    return null
  }
}

// Blur-only backdrop from an image the server already holds as a data URL
// (today's puzzle crop or mosaic): the card shows nothing the puzzle does not.
function backdropFromDataUri(dataUri: string): Promise<string | null> {
  const comma = dataUri.indexOf(',')
  if (comma < 0) return Promise.resolve(null)
  return composeBackdrop(Buffer.from(dataUri.slice(comma + 1), 'base64'), false)
}

// The overlay that finishes the share backdrop. 'split': black leaning left,
// a light tint right (the crisp art lives there). 'wash': one even tint over
// a blur-only backdrop. Both keep a low fade so the footer stays legible.
function shareBg(dataUri: string, mode: 'split' | 'wash' = 'split'): Node {
  return el(
    'div',
    { position: 'absolute', top: 0, left: 0, width: W, height: H },
    {
      type: 'img',
      props: {
        src: dataUri,
        width: W,
        height: H,
        style: { objectFit: 'cover', width: W, height: H },
      },
    },
    el('div', {
      position: 'absolute',
      top: 0,
      left: 0,
      width: W,
      height: H,
      backgroundImage:
        mode === 'wash'
          ? 'linear-gradient(to right, rgba(1,10,19,0.8) 0%, rgba(1,10,19,0.72) 100%)'
          : 'linear-gradient(to right, rgba(1,10,19,0.86) 0%, rgba(1,10,19,0.84) 48%, rgba(1,10,19,0.38) 74%, rgba(1,10,19,0.1) 100%)',
    }),
    el('div', {
      position: 'absolute',
      top: 0,
      left: 0,
      width: W,
      height: H,
      backgroundImage:
        'linear-gradient(to bottom, rgba(1,10,19,0) 72%, rgba(1,10,19,0.7) 100%)',
    }),
  )
}

function topSkin(): { name: string; splashUrl: string } | null {
  const db = getDb()
  const row = db
    .prepare(
      `SELECT c.name AS name, c.splash_url AS splashUrl
       FROM skin_ratings r JOIN catalog_skins c ON c.id = r.skin_id
       WHERE r.battles >= 5 ORDER BY r.rating DESC LIMIT 1`,
    )
    .get() as { name: string; splashUrl: string } | undefined
  return row ?? null
}

// ─── cards ──────────────────────────────────────────────────────────────────

// ─── the generic cards ──────────────────────────────────────────────────────
//
// Every surface without a verdict of its own - the home page, the battle
// modes, the dailies, the Mirror, the leaderboards - shares
// one layout built to the same rule as the verdict cards: at most five lines,
// the two that matter large, nothing under 30px, the ask in the footer, and
// the black-and-blur backdrop with the crisp art on the right wherever a skin
// is the subject. The dailies use today's own puzzle image, blurred all the
// way across, so the card can never leak more than the puzzle already shows.

const contextText = (s: string, compact = false): Node =>
  text(s.toUpperCase(), {
    fontFamily: 'Inter',
    fontWeight: 700,
    fontSize: compact ? 30 : 34,
    letterSpacing: compact ? 4 : 6,
    color: C.gold2,
  })

const pitch = (s: string): Node =>
  text(s, {
    fontFamily: 'Inter',
    fontWeight: 500,
    fontSize: 34,
    lineHeight: 1.25,
    color: C.icon,
  })

const stat = (s: string, color: string = C.gold1): Node =>
  text(s, { fontFamily: 'Inter', fontWeight: 600, fontSize: 32, color })

// The five tier letters - the visual signature Tier Drop and the Mirror share.
const tierChips = (colors: string[]): Node =>
  el(
    'div',
    { gap: 14, marginTop: 6 },
    ...['S', 'A', 'B', 'C', 'D'].map((t, i) =>
      el(
        'div',
        {
          width: 84,
          height: 84,
          alignItems: 'center',
          justifyContent: 'center',
          border: `2px solid ${C.gold5}`,
          backgroundColor: 'rgba(1,10,19,0.6)',
        },
        text(t, { fontFamily: 'Cinzel', fontWeight: 700, fontSize: 48, color: colors[i] }),
      ),
    ),
  )

// Today's puzzle image, framed, beside the words.
const puzzleImage = (dataUri: string): Node => ({
  type: 'img',
  props: {
    src: dataUri,
    width: 400,
    height: 225,
    style: { width: 400, height: 225, objectFit: 'cover', border: `2px solid ${C.gold2}` },
  },
})

function standardCard(opts: {
  bg: string | null
  wash?: boolean // blur-only backdrop (the dailies): one even tint, no crisp side
  context: string
  title: string
  lines: Node[]
  cta: string
  aside?: Node
}): Node {
  const column = el(
    'div',
    {
      flexDirection: 'column',
      gap: 14,
      width: opts.aside ? 600 : 1000,
    },
    contextText(opts.context, !!opts.aside),
    title(opts.title, stepDown(opts.title, [[16, 76], [26, 62]], 50)),
    ...opts.lines,
  )
  return frame(
    opts.bg ? shareBg(opts.bg, opts.wash ? 'wash' : 'split') : null,
    [
      opts.aside
        ? el(
            'div',
            { gap: 24, alignItems: 'center' },
            column,
            // The aside takes the rest of the width and centres in it, so it
            // never reaches the frame.
            el('div', { flexGrow: 1, justifyContent: 'center', alignItems: 'center' }, opts.aside),
          )
        : column,
    ],
    opts.cta,
  )
}

const PLAY_CTA = "Play today's · free · no account needed"

async function buildCard(card: StandardCard): Promise<Node> {
  const db = getDb()
  await ensureCatalog(db)
  const battles = communityBattleCount(db)
  const battlesLine = battles > 0 ? `${n(battles)} battles fought` : ''
  // The current #1 skin (5+ battles) is the art on every card whose subject
  // is the site rather than one skin - live, and it changes as votes land.
  const top = topSkin()
  const topBg = () => (top ? shareBackground(top.splashUrl) : Promise.resolve(null))

  switch (card) {
    case 'games': {
      const { ratedCount } = await import('./ratings')
      const rated = ratedCount(db)
      return standardCard({
        bg: await topBg(),
        context: 'Community skin rankings',
        title: 'Settle the skin debate',
        lines: [
          pitch('Every League skin, ranked by head-to-head battles.'),
          ...(battlesLine
            ? [stat([battlesLine, rated > 0 ? `${n(rated)} skins ranked` : ''].filter(Boolean).join(' · '))]
            : []),
          ...(top ? [stat(`#1 right now: ${top.name}`, C.gold2)] : []),
        ],
        cta: VOTE_CTA,
      })
    }
    case 'quick-battle':
      return standardCard({
        bg: await topBg(),
        context: 'Head-to-Head · endless',
        title: 'Which do you like more?',
        lines: [
          pitch('Two skins. Pick one. Every vote moves the rankings.'),
          ...(battlesLine ? [stat(battlesLine)] : []),
        ],
        cta: 'Battle now · free · no account needed',
      })
    case 'tier-list': {
      const lists = (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM game_events WHERE game = 'tier-list' AND type = 'tier_submitted'`,
          )
          .get() as { c: number }
      ).c
      return standardCard({
        bg: await topBg(),
        context: 'Tier Drop',
        title: 'Rank a wardrobe S to D',
        lines: [
          pitch("Drop a champion's skins into tiers, then see how the crowd ranked them."),
          tierChips([C.red, C.gold2, C.blue2, C.gold1, C.grey1]),
          ...(lists > 0 ? [stat(`${n(lists)} tier ${lists === 1 ? 'list' : 'lists'} submitted`)] : []),
        ],
        cta: 'Rank one now · free · no account needed',
      })
    }
    case 'mirror':
      return standardCard({
        bg: await topBg(),
        context: 'The Mirror',
        title: 'Your taste, reflected',
        lines: [
          pitch('Every battle builds your personal tier list. No forms, no setup.'),
          tierChips([C.gold1, C.gold2, C.blue2, C.grey1, C.red]),
        ],
        cta: 'Start battling · free · no account needed',
      })
    case 'splashdle': {
      const info = await splashdleOgInfo()
      return standardCard({
        bg: await backdropFromDataUri(info.crop),
        wash: true,
        context: `Splashdle #${info.puzzleNumber} · daily`,
        title: 'Name the skin',
        lines: [
          pitch('From a sliver of its splash. It zooms out with every miss. Six guesses, a new one every midnight Central.'),
        ],
        cta: PLAY_CTA,
        aside: puzzleImage(info.crop),
      })
    }
    case 'chroma-vision': {
      const { chromaOgInfo } = await import('./chromavision')
      const info = await chromaOgInfo()
      return standardCard({
        bg: await backdropFromDataUri(info.mosaic),
        wash: true,
        context: `Chroma Vision #${info.puzzleNumber} · daily`,
        title: 'Colors only',
        lines: [
          pitch('Name the skin from its colors alone. The mosaic sharpens with every miss. Six guesses.'),
        ],
        cta: PLAY_CTA,
        aside: puzzleImage(info.mosaic),
      })
    }
    case 'price-check': {
      const { priceCheckPuzzleNumber } = await import('./pricecheck')
      const { PRICE_TIERS } = await import('./facts')
      return standardCard({
        bg: await topBg(),
        context: `Price Point #${priceCheckPuzzleNumber(puzzleDay())} · daily`,
        title: 'Guess the price',
        lines: [
          pitch('Five skins a day. What did each one cost in RP? Legacy relics included.'),
          el(
            'div',
            { gap: 12, marginTop: 6 },
            ...PRICE_TIERS.map((t) =>
              el(
                'div',
                {
                  height: 60,
                  paddingLeft: 20,
                  paddingRight: 20,
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: `2px solid ${C.gold5}`,
                  backgroundColor: 'rgba(1,10,19,0.6)',
                },
                text(t.toLocaleString('en-US'), {
                  fontFamily: 'Cinzel',
                  fontWeight: 700,
                  fontSize: 30,
                  color: C.gold1,
                }),
              ),
            ),
          ),
        ],
        cta: PLAY_CTA,
      })
    }
    case 'leaderboards': {
      const { leaderboardsState } = await import('./leaderboards')
      const lb = await leaderboardsState()
      const most = lb.battleBoards.find((b) => b.period === 'all')?.entries[0]
      return standardCard({
        bg: await topBg(),
        context: 'Leaderboards',
        title: 'Streaks, solves, battles',
        lines: [
          pitch('The players keeping the dailies alive and settling the most battles.'),
          stat(
            most
              ? `Most battles: ${most.name} · ${n(most.battles)}`
              : 'The boards are open. Be the first name on them.',
          ),
        ],
        cta: 'Sign in to get on the board',
      })
    }
  }
}

// ─── public surface ─────────────────────────────────────────────────────────

// Cards are cached per UTC day (stat lines and the Splashdle crop change
// daily; scrapers re-fetch rarely anyway).
async function renderCard(card: StandardCard): Promise<Buffer> {
  const dir = join(DATA_DIR, 'cache')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `og-${card}-v4-${puzzleDay()}.png`)
  if (existsSync(path)) return readFileSync(path)

  const node = await buildCard(card)
  const svg = await satori(node as never, {
    width: W,
    height: H,
    fonts: fonts() as never,
  })
  const png = Buffer.from(
    new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render().asPng(),
  )
  writeFileSync(path, png)
  return png
}

// ─── the share cards ────────────────────────────────────────────────────────
//
// Discord, Reddit and X show the 1200px cards at roughly a third of their
// size. Keep the headline, standing and call to action legible in the feed.

const stepDown = (
  s: string,
  steps: [max: number, size: number][],
  floor: number,
): number => steps.find(([max]) => s.length <= max)?.[1] ?? floor

const VOTE_CTA = 'Vote now · free · no account needed'

const n = (v: number): string => v.toLocaleString('en-US')

function battleProof(battles: number, voters: number): string {
  if (battles <= 0) return ''
  return `${n(battles)} ${battles === 1 ? 'battle' : 'battles'}` +
    (voters > 0 ? ` · ${n(voters)} ${voters === 1 ? 'voter' : 'voters'}` : '')
}

interface SkinOgState {
  championName: string
  championRank: number
  championTotal: number
  isBase?: boolean
  facts?: Pick<SkinFacts, 'cost' | 'sets' | 'release'> | null
  globalRank: number
  ratedTotal: number
  battles: number
  voters: AnswerVoters
  confidence: AnswerConfidence
}

export function buildSkinOgMeta(state: SkinOgState) {
  const { championName, championRank, championTotal, globalRank, ratedTotal, battles, confidence } = state
  const voters = state.voters.members + state.voters.guests
  if (battles <= 0 || confidence === 'empty') {
    const article = /^[aeiou]/i.test(championName) ? 'An' : 'A'
    const { facts } = state
    const priceOrLine = facts?.cost
      ? `${n(facts.cost)} RP`
      : facts?.sets.find((set) => set !== 'Legacy')
    const detail = [priceOrLine, facts?.release?.slice(0, 4)].filter(Boolean).join(' · ')
    return {
      mode: 'empty',
      label: 'NO BATTLES YET',
      headline: state.isBase ? `Base ${championName} Skin`
        : `${championTotal === 1 ? 'Only' : article} ${championName} Skin`,
      detail: detail || 'Put this skin in the ring',
      battles, voters, proof: '',
      hook: 'Where does it rank?',
      cta: 'Cast first vote →',
    } as const
  }

  const badge = `#${n(globalRank)}`
  const headline = `of ${n(ratedTotal)} overall`
  const sample = { battles, voters, proof: battleProof(battles, voters), cta: 'Vote now →' }
  if (state.isBase || championTotal === 1) {
    // Base looks aren't in ratedTotal. A base below the entire field has
    // an Elo but no valid place to print (including when the field is empty).
    const hasRank = globalRank >= 1 && globalRank <= ratedTotal
    return {
      ...sample,
      mode: 'single',
      label: state.isBase ? 'BASE SKIN' : 'CHAMPION SKIN',
      detail: state.isBase ? null : `Only ${championName} skin`,
      badge: hasRank ? badge : '',
      headline: hasRank ? headline : 'Community rating',
      hook: 'Rank it against the roster',
    } as const
  }

  const settled = confidence === 'confident'
  const leader = championRank === 1
  return {
    ...sample,
    mode: settled ? 'settled' : 'provisional',
    label: settled ? 'COMMUNITY SETTLED'
      : leader ? 'EARLY LEADER · NEEDS VOTES' : 'LIVE RATING · NEEDS VOTES',
    headline: `of ${n(championTotal)} ${championName} skins`,
    championRank, championTotal, globalLine: `${badge} ${headline}`,
    hook: leader ? 'Think another skin wins?' : 'Deserves higher or lower?',
  } as const
}

type SkinOgMeta = ReturnType<typeof buildSkinOgMeta>

// Keep a short name on one line. For a longer name, measure every word
// boundary and balance the two lines by their rendered Cinzel widths.
async function skinHeading(name: string, meta: SkinOgMeta) {
  const words = name.split(/\s+/)
  const splits = words.slice(1).map((_, i) => [
    words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' '),
  ])
  const headings = [name, ...splits.flat()]
  const widths = await measureOgText(headings, [meta.label, meta.proof].filter(Boolean))
  let lines = [name]
  let widest = widths[0]
  const available = 656 // 4px inside the column for glyph overhang
  if (widest * 44 / 100 > available) {
    splits.forEach((pair, i) => {
      const width = Math.max(widths[1 + 2 * i], widths[2 + 2 * i])
      if (width < widest) {
        lines = pair
        widest = width
      }
    })
  }
  const fontSize = Math.min(62, Math.floor((100 * available) / widest))
  // Reserve the status pill's padding, border, live dot and gap to the proof.
  const statusWidth = widths[headings.length] + (widths[headings.length + 1] ?? 0)
  const statusSize = Math.min(22, Math.floor((100 * (available - 72)) / statusWidth))
  return el(
    'div',
    { flexDirection: 'column', gap: 12 },
    rankingStatus(meta, statusSize),
    el(
      'div',
      { flexDirection: 'column', fontFamily: 'Cinzel', fontWeight: 700, fontSize, color: '#ffffff' },
      ...lines.map((line) => text(line, { lineHeight: 1.08, whiteSpace: 'nowrap' })),
    ),
  )
}

function skinStanding(meta: SkinOgMeta, elo: string): Node {
  const empty = meta.mode === 'empty'
  const single = meta.mode === 'single'
  const rank = empty || single ? 0 : meta.championRank
  const medal = single || rank === 1 ? '#d6b66f' : rank === 2 ? '#eef3fa' : rank === 3 ? '#c98a55' : null
  const badge = empty ? '' : single ? meta.badge : `#${rank}`
  const detail = empty || single ? meta.detail ?? elo : `${meta.globalLine} · ${elo}`
  return el(
    'div',
    {
      flexDirection: 'column', gap: 12, padding: '22px 24px', borderRadius: 12,
      backgroundColor: 'rgba(10,18,32,0.92)',
      border: rank === 1 ? '1.5px solid rgba(214,182,111,0.55)' : '1px solid rgba(255,255,255,0.12)',
    },
    el(
      'div',
      { alignItems: 'center', gap: 18 },
      ...(badge ? [el(
        'div',
        {
          minWidth: 92, height: 64, padding: '0 18px', borderRadius: 999,
          justifyContent: 'center', alignItems: 'center',
          ...(medal ? { backgroundColor: medal } : { border: '2px solid #d6b66f' }),
        },
        text(badge, {
          fontFamily: 'Cinzel', fontWeight: 700, fontSize: 40,
          color: medal ? '#050a12' : '#f0d27a', whiteSpace: 'nowrap',
        }),
      )] : []),
      text(meta.headline, { fontSize: 36, color: '#ffffff' }),
    ),
    text(detail, { fontSize: 28, color: '#d6deec' }),
  )
}

export async function skinOgResponse(skinId: string): Promise<Response> {
  if (!/^\d+$/.test(skinId)) return new Response('Not found', { status: 404 })
  const db = getDb()
  await ensureCatalog(db)
  const { getCatalogSkin, catalogSkinTotal } = await import('./catalog')
  const skin = getCatalogSkin(db, skinId)
  if (!skin) return new Response('Not found', { status: 404 })
  const isBase = skin.num === 0

  try {
    const rating = db
      .prepare(
        'SELECT rating, uncertainty, battles FROM skin_ratings WHERE skin_id = ? AND battles > 0',
      )
      .get(skinId) as
      | { rating: number; uncertainty: number; battles: number }
      | undefined
    // Count the whole wardrobe, including unrated skins. Only rated skins
    // strictly ahead of this one affect its rank, just as in globalRank.
    const { championTotal, ahead } = db.prepare(
      `SELECT COUNT(*) AS championTotal, COUNT(r.skin_id) AS ahead
         FROM catalog_skins c
         LEFT JOIN skin_ratings r ON r.skin_id = c.id AND r.battles > 0 AND r.rating > ?
        WHERE c.champion_id = ? AND c.num != 0`,
    ).get(isBase ? null : rating?.rating ?? null, skin.championId) as { championTotal: number; ahead: number }
    const championRank = rating && !isBase ? ahead + 1 : 0
    const { globalRank, ratedCount, skinVoters } = await import('./ratings')
    const { skinAnswerBlock } = await import('../answer')
    const ratedTotal = ratedCount(db)
    const rank = rating ? globalRank(db, rating.rating) : 0
    const community = rating ? {
      rating: Math.round(rating.rating),
      uncertainty: Math.round(rating.uncertainty),
      battles: rating.battles,
      rank,
      voters: skinVoters(db, skinId),
    } : null
    const { confidence } = skinAnswerBlock({
      name: skin.name, community, rated: ratedTotal, total: catalogSkinTotal(db),
    })
    const meta = buildSkinOgMeta({
      championName: skin.championName, championRank, championTotal, globalRank: rank, ratedTotal,
      isBase, facts: confidence === 'empty' ? factsFor(skinId) : null,
      battles: community?.battles ?? 0, voters: community?.voters ?? { members: 0, guests: 0 }, confidence,
    })
    const { battles, voters } = meta
    const prefix = `og-skin-v7-${skinId}-`
    // A refit can change the displayed Elo or band without a new battle.
    // A different skin can enter the rated field without moving this rank.
    const key = [
      meta.mode, championRank, rank, battles, voters, championTotal,
      community?.rating ?? 0, community?.uncertainty ?? 0, ratedTotal, puzzleDay(),
    ].join('-')
    const filename = `${prefix}${key}.png`
    return await cachedRankingCard(filename, rankingCacheFamily(prefix), async () => {
      const [bg, heading] = await Promise.all([
        fetchAsDataUri(skin.splashUrl), skinHeading(skin.name, meta),
      ])
      const elo = community ? `${n(community.rating)} ± ${community.uncertainty} Elo` : ''
      const node = rankingCard(bg, heading, skinStanding(meta, elo), meta, 'skin')
      return { node, cacheable: bg !== null }
    })
  } catch (err) {
    console.error(`og skin card render failed (${skinId}):`, err)
    return new Response('Card unavailable', { status: 500 })
  }
}

type RankingOgState = Pick<RankingsState, 'slice' | 'totalCount' | 'leaderVoters'> & {
  answer: Pick<RankingsState['answer'], 'confidence'>
  rows: Pick<RankingsState['rows'][number], 'battles'>[]
}

export function buildRankingOgMeta(state: RankingOgState) {
  const isSingleSkin =
    /^champion-/.test(state.slice) && state.totalCount === 1 && state.rows.length > 0
  const battles = state.rows[0]?.battles ?? 0
  const voters = state.leaderVoters.members + state.leaderVoters.guests
  const proof = battleProof(battles, voters)

  const { confidence } = state.answer
  const mode = isSingleSkin ? 'single' : confidence === 'confident' ? 'settled' : confidence
  const label = {
    single: 'CHAMPION SKIN',
    provisional: 'EARLY LEADER · NEEDS VOTES',
    settled: 'COMMUNITY SETTLED',
    empty: 'NO BATTLES YET',
  }[mode]
  const hook = isSingleSkin
    ? 'Rank it against the roster'
    : mode === 'empty' ? 'No votes yet · claim #1' : 'Think they got it wrong?'

  return {
    mode, label, battles, voters, proof, hook,
    cta: mode === 'empty' ? 'Cast first vote →' : 'Vote now →',
  } as const
}

function rankingBrand(): Node {
  // CrownMark from components/Brand.tsx, as plain SVG nodes for satori.
  const crown = {
    type: 'svg',
    props: {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: '0 0 48 44',
      width: 30,
      height: 28,
      fill: '#f0d27a',
      children: [
        {
          type: 'path',
          props: { d: 'M0 4l16 5 6 12L7 14zm8 14 12 6 4 8 4-8 12-6-16 25zM48 4L32 9l-6 12 15-7zM24 0l5 7-5 10-5-10z' },
        },
        { type: 'path', props: { d: 'M0 15l7 3 9 15L4 22zm48 0-7 3-9 15 12-11z' } },
      ],
    },
  }
  return el(
    'div',
    { alignItems: 'center', gap: 10 },
    crown,
    el(
      'div',
      { fontFamily: 'Cinzel', fontWeight: 700, fontSize: 26 },
      text('Skin', { color: '#ffffff' }),
      text('Battle', { color: '#f0d27a' }),
      text('.LOL', { color: '#b5bfd1' }),
    ),
  )
}

type CatalogOgMeta = ReturnType<typeof buildChampionsOgMeta> | ReturnType<typeof buildSkinsOgMeta>
type RankingCardMeta = SkinOgMeta | ReturnType<typeof buildRankingOgMeta> | ReturnType<typeof buildDroughtOgMeta> | CatalogOgMeta

function rankingStatus(meta: RankingCardMeta, fontSize = 22): Node {
  const { mode, label, proof } = meta
  const live = mode === 'provisional' || mode === 'live'
  return el(
    'div',
    { alignItems: 'center', gap: 12, fontSize },
    el(
      'div',
      {
        alignItems: 'center',
        gap: 10,
        padding: '9px 18px',
        borderRadius: 999,
        border: live ? '1.5px solid rgba(10,200,185,0.5)' : '1.5px solid rgba(214,182,111,0.5)',
        backgroundColor: live ? 'rgba(10,200,185,0.12)' : 'rgba(214,182,111,0.12)',
        color: live ? PALETTE.blue1 : '#f0d27a',
        whiteSpace: 'nowrap',
        flexShrink: 0,
      },
      ...(live ? [el('div', { width: 11, height: 11, borderRadius: 999, backgroundColor: C.blue2 })] : []),
      text(label, {}),
    ),
    ...(proof ? [text(proof, { color: '#d6deec', whiteSpace: 'nowrap' })] : []),
  )
}

function rankingRow(name: string, rank: number, fontSize: number, trailing?: Node): Node {
  const first = rank === 1
  return el(
    'div',
    {
      alignItems: 'center',
      gap: 16,
      padding: first ? '14px 20px' : '8px 20px',
      borderRadius: first ? 12 : 10,
      border: first ? '1.5px solid rgba(214,182,111,0.55)' : '1px solid rgba(255,255,255,0.08)',
      backgroundColor: first ? 'rgba(10,18,32,0.92)' : 'rgba(10,18,32,0.68)',
    },
    el(
      'div',
      {
        minWidth: 66,
        justifyContent: 'center',
        alignItems: 'center',
        ...(first && {
          height: 48,
          borderRadius: 999,
          backgroundColor: '#d6b66f',
        }),
      },
      text(`#${rank}`, {
        fontFamily: 'Cinzel',
        fontWeight: 700,
        fontSize: first ? 32 : 34,
        color: first ? '#050a12' : rank === 2 ? '#eef3fa' : '#c98a55',
      }),
    ),
    text(name, {
      fontSize,
      color: first ? '#ffffff' : '#e2e8f2',
      whiteSpace: name.includes('\n') ? 'pre' : 'nowrap',
      ...(name.includes('\n') && { lineHeight: 1.05 }),
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      flexShrink: 1,
    }),
    ...(trailing ? [trailing] : []),
  )
}

// Measure the actual glyphs together in one text-only pass. Character counts
// cannot predict the width of a mixed-case team prefix or a long skin line.
async function measureOgText(headings: string[], names: string[]): Promise<number[]> {
  const widths: number[] = []
  const sample = el(
    'div',
    { flexDirection: 'column', alignItems: 'flex-start' },
    ...[...headings, ...names].map((line, i) =>
      text(line, {
        fontFamily: i < headings.length ? 'Cinzel' : 'Inter',
        fontWeight: i < headings.length ? 700 : 600,
        fontSize: 100,
        whiteSpace: 'nowrap',
      }),
    ),
  )
  await satori(sample as never, {
    width: 8000,
    fonts: fonts() as never,
    embedFont: false,
    onNodeDetected: ({ textContent, width }) => {
      if (typeof textContent === 'string') widths.push(width)
    },
  })
  return widths
}

async function rankingSizes(heading: string, names: string[]): Promise<number[]> {
  const widths = await measureOgText([heading], names)
  const titleSize = Math.max(44, Math.min(64, Math.floor((100 * 660) / widths[0])))
  const nameSizes = widths.slice(1).map((width, i) => {
    // Leave room for 40px padding, 66px rank, 16px gap and the rim.
    const fit = Math.floor((100 * 550) / width)
    return i === 0
      ? Math.max(26, Math.min(40, titleSize - 6, fit))
      : Math.max(24, Math.min(32, fit))
  })
  return [titleSize, ...nameSizes]
}

function rankingCard(
  bg: string | null,
  heading: Node,
  panel: Node,
  meta: RankingCardMeta,
  layout: 'skin' | 'podium' | 'sparse',
): Node {
  const sparse = layout === 'sparse'
  const skin = layout === 'skin'
  return el(
    'div',
    { width: W, height: H, position: 'relative', backgroundColor: '#050a12' },
    ...(bg ? [rankingArt(bg)] : []),
    el('div', {
      position: 'absolute', top: 0, left: 0, right: 0, height: 4,
      backgroundImage:
        'linear-gradient(to right, #d6b66f 0%, rgba(214,182,111,0.4) 55%, rgba(214,182,111,0) 88%)',
    }),
    el(
      'div',
      {
        position: 'absolute',
        top: 42,
        bottom: 42,
        left: 56,
        width: skin ? 660 : 676,
        flexDirection: 'column',
        justifyContent: sparse ? 'flex-start' : 'space-between',
        gap: sparse ? 24 : 0,
        fontFamily: 'Inter',
        fontWeight: 600,
      },
      rankingBrand(),
      heading,
      panel,
      el(
        'div',
        {
          marginTop: sparse ? 'auto' : 0,
          borderTop: '1px solid rgba(255,255,255,0.12)',
          paddingTop: 18,
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 16,
        },
        text(meta.hook, {
          fontSize: meta.mode === 'live' ? 30 : skin && meta.mode !== 'empty' ? 32 : 28,
          color: '#f0f4fa',
        }),
        text(meta.cta, {
          borderRadius: 999,
          backgroundColor: '#d6b66f',
          color: '#050a12',
          padding: skin || 'catalog' in meta ? '14px 20px' : '14px 30px',
          fontSize: skin ? 34 : 28,
          fontWeight: 600,
          whiteSpace: 'nowrap',
        }),
      ),
    ),
  )
}

// A longer skin-line slug can share this prefix. The mode must follow immediately.
function rankingCacheFamily(prefix: string) {
  return (name: string) =>
    name.startsWith(prefix) && /^(single|provisional|settled|empty)-/.test(name.slice(prefix.length))
}

async function cachedRankingCard(
  filename: string,
  sameCard: (name: string) => boolean,
  build: () => Promise<{ node: Node; cacheable: boolean }>,
): Promise<Response> {
  const dir = join(DATA_DIR, 'cache')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, filename)
  let png: Buffer
  if (existsSync(path)) {
    png = readFileSync(path)
  } else {
    const { node, cacheable } = await build()
    const svg = await satori(node as never, { width: W, height: H, fonts: fonts() as never })
    png = Buffer.from(
      new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render().asPng(),
    )
    if (!cacheable) return rankingPng(png, 60)
    writeFileSync(path, png)
    for (const name of readdirSync(dir)) {
      if (name === filename || !name.endsWith('.png') || !sameCard(name)) continue
      try {
        unlinkSync(join(dir, name))
      } catch {
        // Another request may already have removed the old card.
      }
    }
  }
  return rankingPng(png, 3600)
}

function rankingPng(png: Buffer, maxAge: number): Response {
  return new Response(new Uint8Array(png), {
    headers: {
      'content-type': 'image/png',
      'cache-control': `public, max-age=${maxAge}`,
    },
  })
}

// Ranking-slice OG card - the share that has to make a stranger click: the
// #1 skin's splash kept vivid, the title, a podium in the same medal order
// the share text uses (no Elo numbers - they mean nothing to someone who has
// never seen the site), the verdict's state in its own words, and the ask.
// The ordered podium and verdict can change within the same puzzle day.
export async function rankingsOgResponse(slice: string): Promise<Response> {
  const { rankingsState } = await import('./rankings')
  const state = await rankingsState(slice)
  if (!state) return new Response('Not found', { status: 404 })

  try {
    const meta = buildRankingOgMeta(state)
    const { battles, voters } = meta
    const top = state.rows.slice(0, 3)
    const podiumKey = top.map((row) => row.skinId.replace(/[^a-z0-9]/gi, '')).join('-') || 'empty'
    const prefix = `og-rankings-v7-${slice}-`
    // Keep the v7 prefix for pruning, but refresh cards cached before the layout change.
    const filename = `${prefix}${meta.mode}-${podiumKey}-${battles}-${voters}-${state.totalCount}-r2-${puzzleDay()}.png`
    return await cachedRankingCard(filename, rankingCacheFamily(prefix), async () => {
      const title = state.title.replace(/\bskins\b/g, 'Skins')
      const heading = meta.mode === 'single' ? title.replace(/\bSkins$/, 'Skin') : title
      const [bg, [titleSize, ...sizes]] = await Promise.all([
        top[0] ? fetchAsDataUri(top[0].splashUrl) : null,
        rankingSizes(heading, top.map((row) => row.name)),
      ])
      const podium = top.map((row, i) => rankingRow(row.name, i + 1, sizes[i]))
      const sparse = podium.length < 3
      const emptyPrompt = state.totalCount === 1
        ? 'No votes yet. Pit this skin against the roster.'
        : 'Which skin takes #1? Cast the first vote.'
      const node = rankingCard(
        bg,
        el(
          'div',
          { flexDirection: 'column', gap: 12 },
          rankingStatus(meta),
          text(heading, {
            fontFamily: 'Cinzel', fontWeight: 700, fontSize: titleSize,
            maxWidth: 660, lineHeight: 1.08, color: '#ffffff',
          }),
        ),
        podium.length
          ? el('div', { flexDirection: 'column', gap: 8 }, ...podium)
          : text(emptyPrompt, { fontSize: 32, color: '#e2e8f2' }),
        meta,
        sparse ? 'sparse' : 'podium',
      )
      return { node, cacheable: true }
    })
  } catch (err) {
    console.error(`og rankings card render failed (${slice}):`, err)
    return new Response('Card unavailable', { status: 500 })
  }
}

export function buildDroughtOgMeta({ date, rows, stats }: DroughtState) {
  const top = rows.slice(0, 3)
  const leader = top[0]
  const over1000 = rows.filter((row) => row.days >= 1000).length
  const { overTwoYears, champions } = stats
  const proof = over1000 > 0 ? `${n(over1000)} in 1,000-Day Club`
    : overTwoYears > 0 ? `${n(overTwoYears)} waiting 2+ yrs`
    : `${n(champions)} ${champions === 1 ? 'champion' : 'champions'} tracked`

  const podium = top.map(({ championId, days }) => `${encodeURIComponent(championId)}-${days}`).join('-') || 'empty'
  // Catalog corrections can change the printed names or artwork on the same day.
  const catalog = createHash('sha256')
    .update(JSON.stringify([top.map((row) => row.championName), leader?.lastSkinSplashUrl]))
    .digest('hex').slice(0, 16)
  const key = [date, podium, over1000, overTwoYears, champions, catalog].join('-')
  return {
    top, filename: `og-drought-v7-${key}-r2.png`,
    mode: 'live', label: 'DROUGHT INDEX', proof,
    headline: leader
      ? `${n(leader.days)} ${leader.days === 1 ? 'Day' : 'Days'} Without a Skin`
      : 'Longest Skin Waits',
    hook: 'Where is your main?', cta: 'Check the wait →',
  } as const
}

interface PodiumValue {
  id: string
  name: string
  value: number
  unit: 'Elo' | 'skins' | 'd'
}

function measuredRankingRow(
  { value, unit }: PodiumValue, rank: number, name: string, nameWidth: number,
): Node {
  // Keep "1," together for Inter's natural spacing. Only the trailing digits
  // need fixed advances to line up across rows in satori.
  const formatted = n(value)
  const split = formatted.lastIndexOf(',') + 1
  const prefix = formatted.slice(0, split)
  const tail = [...formatted.slice(split)]
  const cellWidth = 24
  const suffixWidth = { d: 24, Elo: 68, skins: 104 }[unit]
  // 676px column less padding, medal, both gaps, rim and glyph overhang.
  const available = 676 - 40 - 66 - 32 - 8 - formatted.length * cellWidth - suffixWidth
  const maxSize = name.includes('\n') ? 22 : rank === 1 ? 40 : 34
  const fontSize = Math.min(maxSize, Math.floor(100 * available / nameWidth))
  const count = el(
    'div',
    {
      marginLeft: 'auto', flexShrink: 0, fontSize: 36,
      color: rank === 1 ? '#f0d27a' : '#eef3fa',
    },
    ...(prefix ? [text(prefix, {})] : []),
    ...tail.map((char) => text(char, { width: cellWidth, textAlign: 'center' })),
    text(unit, unit === 'd' ? { width: cellWidth, textAlign: 'center' } : { marginLeft: 8 }),
  )
  return rankingRow(name, rank, fontSize, count)
}

function catalogFilename(card: string, proof: string, rows: PodiumValue[], splashUrl: string | null) {
  const key = createHash('sha256')
    .update(JSON.stringify(['r2', proof, rows, splashUrl]))
    .digest('hex').slice(0, 16)
  return `og-${card}-v7-${puzzleDay()}-${key}.png`
}

export function buildChampionsOgMeta(
  { champions, totalSkins }: ChampionsCatalogState,
  skinSplash: (id: string) => string | undefined = (id) => getCatalogSkin(getDb(), id)?.splashUrl,
) {
  const rated = champions.filter((champion) => champion.topSkin !== null)
  const top = (rated.length
    ? filterAndSortChampions(rated, { sort: 'top-rated' })
    : filterAndSortChampions(champions, { sort: 'most-skins' })
  ).slice(0, 3)
  const rows = top.map<PodiumValue>(({ championId, championName, topSkin, skinCount }) => ({
    id: championId, name: championName,
    value: topSkin?.rating ?? skinCount, unit: topSkin ? 'Elo' : 'skins',
  }))
  const leader = top[0]
  const splashUrl = (leader?.topSkin && skinSplash(leader.topSkin.id)) ?? leader?.splashUrl ?? null
  const proof = `${n(champions.length)} Champions · ${n(totalSkins)} Skins`
  return {
    catalog: 'champions', top, rows, splashUrl,
    filename: catalogFilename('champions', proof, rows, splashUrl),
    mode: 'live', label: 'CHAMPION CATALOG', proof,
    headline: "Every Champion's Skins",
    hook: "Find your main's #1", cta: 'Browse roster →',
  } as const
}

export function buildSkinsOgMeta({ skins, championCount }: SkinsCatalogState) {
  const rated = skins.filter((skin) => skin.rank !== null && skin.rating !== null)
  const top = filterAndSortSkins(rated, { sort: 'rating' }).slice(0, 3)
  const rows = top.map<PodiumValue>(({ id, name, rating }) => ({ id, name, value: rating!, unit: 'Elo' }))
  const splashUrl = top[0]?.splashUrl ?? null
  const proof = `${n(skins.length)} Skins · ${n(championCount)} Champions`
  return {
    catalog: 'skins', top, rows, splashUrl,
    filename: catalogFilename('skins', proof, rows, splashUrl),
    mode: 'live', label: 'SKIN CATALOG', proof,
    headline: 'Every League Skin, Ranked',
    hook: 'Filter by price, line & rank', cta: 'Explore catalog →',
  } as const
}

// Measure long skin names on both sides of each possible word break so a
// multi-word title can use two readable lines within a single podium row.
async function livePodium(
  meta: CatalogOgMeta | ReturnType<typeof buildDroughtOgMeta>,
  rows: PodiumValue[],
  splashUrl: string | null,
  family: RegExp,
  emptyPrompt: string,
) {
  const { headline, filename } = meta
  return cachedRankingCard(filename, (name) => family.test(name), async () => {
    const names = rows.map((row) => row.name)
    const breaks = rows.map(({ name, unit }) => {
      if (unit !== 'Elo') return []
      const words = name.split(/\s+/)
      return words.slice(1).map((_, i) => {
        const lines = [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]
        const index = names.push(...lines) - 2
        return { index, lines }
      })
    })
    const [bg, [titleWidth, labelWidth, proofWidth, ...widths]] = await Promise.all([
      splashUrl ? fetchAsDataUri(splashUrl) : null,
      measureOgText([headline], [meta.label, meta.proof, ...names]),
    ])
    // Keep both totals inside the text column, away from the leader's face.
    // Reserve 72px for the live dot, pill padding, border and gaps.
    const statusSize = 'catalog' in meta
      ? Math.min(26, Math.floor((100 * (656 - 72)) / (labelWidth + proofWidth)))
      : 30
    const heading = el(
      'div',
      { flexDirection: 'column', gap: 12 },
      rankingStatus(meta, statusSize),
      text(headline, {
        fontFamily: 'Cinzel', fontWeight: 700, fontSize: Math.min(64, Math.floor(65600 / titleWidth)),
        maxWidth: 660, whiteSpace: 'nowrap', lineHeight: 1.08, color: '#ffffff',
      }),
    )
    const podium = rows.map((row, i) => {
      let name = row.name
      let width = widths[i]
      // Four-digit Elo leaves 342px for the name at a minimum of 24px.
      if (row.unit === 'Elo' && width * 0.24 > 342) {
        for (const { index, lines } of breaks[i]) {
          const widest = Math.max(widths[index], widths[index + 1])
          if (widest < width) {
            name = lines.join('\n')
            width = widest
          }
        }
      }
      return measuredRankingRow(row, i + 1, name, width)
    })
    const panel = podium.length
      ? el('div', { flexDirection: 'column', gap: 8 }, ...podium)
      : text(emptyPrompt, { fontSize: 30, color: '#e2e8f2' })
    const node = rankingCard(bg, heading, panel, meta, rows.length < 3 ? 'sparse' : 'podium')
    return { node, cacheable: !rows.length || bg !== null }
  })
}

async function droughtOgResponse(): Promise<Response> {
  const { droughtIndex } = await import('./insights')
  const meta = buildDroughtOgMeta(await droughtIndex())
  const rows = meta.top.map<PodiumValue>((row) => ({
    id: row.championId, name: row.championName, value: row.days, unit: 'd',
  }))
  return livePodium(meta, rows, meta.top[0]?.lastSkinSplashUrl ?? null,
    /^og-drought-v(4|7)-/, 'Release dates loading · Check the full index')
}

async function championsOgResponse(): Promise<Response> {
  const meta = buildChampionsOgMeta(await championsCatalogState())
  return livePodium(meta, meta.rows, meta.splashUrl,
    /^og-champions-v(4|7)-/, 'Explore the full champion roster')
}

async function skinsOgResponse(): Promise<Response> {
  const meta = buildSkinsOgMeta(await skinsCatalogState())
  return livePodium(meta, meta.rows, meta.splashUrl,
    /^og-skins-v(4|7)-/, 'Filter by price, line & rating · Explore the full catalog')
}

// The downloadable share image: the sharer's tiers, thumbnails and all, with
// their name and a SKINBATTLE.LOL watermark.
function buildTierShareCard(
  name: string | undefined,
  champ: string,
  rows: { tier: string; skins: { uri: string }[] }[],
): Node {
  return el(
    'div',
    {
      width: SHARE_W,
      height: SHARE_H,
      backgroundColor: C.black,
      flexDirection: 'column',
      fontFamily: 'Inter',
      padding: 44,
    },
    el(
      'div',
      {
        flexDirection: 'column',
        flexGrow: 1,
        border: `2px solid ${C.gold5}`,
        padding: 40,
        gap: 16,
      },
      el(
        'div',
        { flexDirection: 'column', gap: 4 },
        text(name ? `${name}'s tier list` : 'My tier list', {
          fontFamily: 'Cinzel',
          fontWeight: 700,
          fontSize: 64,
          color: C.gold1,
        }),
        text(champ.toUpperCase(), {
          fontFamily: 'Inter',
          fontWeight: 700,
          fontSize: 30,
          letterSpacing: 5,
          color: C.gold2,
        }),
      ),
      el(
        'div',
        { flexDirection: 'column', gap: 10, flexGrow: 1 },
        ...rows.map((r) =>
          el(
            'div',
            { gap: 10, flexGrow: 1, alignItems: 'stretch' },
            el(
              'div',
              {
                width: 84,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: TIER_HEX[r.tier][0],
              },
              text(r.tier, {
                fontFamily: 'Cinzel',
                fontWeight: 700,
                fontSize: 52,
                color: TIER_HEX[r.tier][1],
              }),
            ),
            el(
              'div',
              {
                flexGrow: 1,
                flexWrap: 'wrap',
                gap: 8,
                alignContent: 'center',
                backgroundColor: 'rgba(255,255,255,0.04)',
                padding: 8,
              },
              ...r.skins.map((s) => ({
                type: 'img',
                props: {
                  src: s.uri,
                  width: 88,
                  height: 88,
                  style: { width: 88, height: 88, objectFit: 'cover' },
                },
              })),
            ),
          ),
        ),
      ),
      // Same footer as the share cards: the wordmark and the ask.
      el(
        'div',
        { justifyContent: 'space-between', alignItems: 'baseline' },
        text('SKINBATTLE.LOL', {
          fontFamily: 'Cinzel',
          fontWeight: 700,
          fontSize: 32,
          letterSpacing: 6,
          color: C.gold2,
        }),
        text('Rank it yourself · free · no account needed', {
          fontFamily: 'Inter',
          fontWeight: 600,
          fontSize: 32,
          color: C.gold1,
        }),
      ),
    ),
  )
}

// Per-share tier-list image (the sharer's ranking). The encoded payload carries
// the tiers + name; thumbnails are resolved from the catalog. Cached per payload
// per UTC day.
export async function tierShareImageResponse(id: string): Promise<Response> {
  const db = getDb()
  await ensureCatalog(db)
  const { getTierShare } = await import('./tierlist')
  const { getCatalogSkin } = await import('./catalog')
  const payload = getTierShare(db, id)
  if (!payload || !payload.tiers) return new Response('Not found', { status: 404 })
  const data = id

  try {
    const dir = join(DATA_DIR, 'cache')
    mkdirSync(dir, { recursive: true })
    const key = createHash('sha1').update(data).digest('hex').slice(0, 16)
    const path = join(dir, `og-tier-v2-${key}-${puzzleDay()}.png`)
    let png: Buffer
    if (existsSync(path)) {
      png = readFileSync(path)
    } else {
      const order = ['S', 'A', 'B', 'C', 'D'] as const
      let champ = ''
      const rows = await Promise.all(
        order.map(async (t) => {
          const ids = payload.tiers![t] ?? []
          const skins = (
            await Promise.all(
              ids.map(async (id) => {
                const s = getCatalogSkin(db, id)
                if (!s) return null
                if (!champ) champ = s.championName
                const uri = await fetchAsDataUri(s.tileUrl || s.splashUrl)
                return uri ? { uri } : null
              }),
            )
          ).filter((x): x is { uri: string } => x !== null)
          return { tier: t, skins }
        }),
      )
      const node = buildTierShareCard(payload.name, champ, rows)
      const svg = await satori(node as never, {
        width: SHARE_W,
        height: SHARE_H,
        fonts: fonts() as never,
      })
      png = Buffer.from(
        new Resvg(svg, { fitTo: { mode: 'width', value: SHARE_W } }).render().asPng(),
      )
      writeFileSync(path, png)
    }
    return new Response(new Uint8Array(png), {
      headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600' },
    })
  } catch (err) {
    console.error('og tier-share render failed:', err)
    return new Response('Card unavailable', { status: 500 })
  }
}

export async function ogCardResponse(card: string): Promise<Response> {
  if (!(OG_CARDS as readonly string[]).includes(card)) {
    return new Response('Not found', { status: 404 })
  }
  try {
    const id = card as OgCard
    if (id === 'drought') return await droughtOgResponse()
    if (id === 'champions') return await championsOgResponse()
    if (id === 'skins') return await skinsOgResponse()
    const png = await renderCard(id)
    return new Response(new Uint8Array(png), {
      headers: {
        'content-type': 'image/png',
        'cache-control': 'public, max-age=3600',
      },
    })
  } catch (err) {
    console.error(`og card render failed (${card}):`, err)
    return new Response('Card unavailable', { status: 500 })
  }
}
