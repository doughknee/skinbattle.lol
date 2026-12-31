// Shared page records for navigation, search, the 404 page and /sitemap.xml.
// PRIMARY_NAV groups the same pages by task for the header and thumb bar.
// SITE_SECTIONS keeps the three landing pages used by search and the 404 page.

import {
  faChartLine,
  faCoins,
  faFileContract,
  faGamepad,
  faHourglassHalf,
  faHouse,
  faImage,
  faLayerGroup,
  faListOl,
  faPalette,
  faRankingStar,
  faRoad,
  faRocket,
  faShieldHalved,
  faShuffle,
  faTrophy,
  faUser,
  faUsers,
} from '@fortawesome/free-solid-svg-icons'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'

export interface SitePage {
  to: string
  // Search params for links that target a tab of a page (/profile?tab=account).
  linkSearch?: Record<string, string>
  label: string
  // One-line description - shown in nav dropdowns and the command palette.
  blurb: string
  icon: IconDefinition
  // Extra match terms for the command palette ("wordle" finds Splashdle).
  search?: string
  // Dropdown presentation: the hero renders as the menu's featured tile;
  // group labels render as eyebrow headings over consecutive runs.
  hero?: boolean
  group?: string
}

export interface SiteSection extends SitePage {
  // Dropdown/footer items. The section entry itself is the landing page.
  children?: SitePage[]
  // The navbar renders this section as the highlighted brand action.
  accent?: boolean
  // Pathname prefix that marks the section active, when its landing page
  // lives deeper than the subtree it owns (Rankings lands on /rankings/all
  // but owns every /rankings/* leaf).
  match?: string
}

export const HOME: SitePage = {
  to: '/',
  label: 'Home',
  blurb: 'The front page.',
  icon: faHouse,
  search: 'start front page',
}

// ─── Individual pages, defined once and reused across nav + footer ──────────

// Battle
const HEAD_TO_HEAD: SitePage = {
  to: '/battle',
  label: 'Head-to-Head',
  blurb: 'Two skins, pick one. Endless. Jump straight in.',
  icon: faShuffle,
  search: 'versus quick battle head to head 1v1 swipe endless vs',
  hero: true,
}
const TIER_DROP: SitePage = {
  to: '/battle/tier-drop',
  label: 'Tier Drop',
  blurb: "Rank a champion's skins S to D - dozens of verdicts in one go.",
  icon: faLayerGroup,
  search: 'tier drop tier list rank s a b c d champion skins drag tierlist',
  group: 'Battles',
}
const SPLASHDLE: SitePage = {
  to: '/battle/splashdle',
  label: 'Splashdle',
  blurb: 'Name the skin from a sliver of its splash.',
  icon: faImage,
  search: 'wordle guess splash daily',
  group: 'Puzzles',
}
const PRICE_POINT: SitePage = {
  to: '/battle/price-point',
  label: 'Price Point',
  blurb: 'Guess what each skin cost in RP.',
  icon: faCoins,
  search: 'rp cost price point check guess daily',
  group: 'Puzzles',
}
const CHROMA_VISION: SitePage = {
  to: '/battle/chroma-vision',
  label: 'Chroma Vision',
  blurb: 'Name the skin from its colors alone.',
  icon: faPalette,
  search: 'colors mosaic hard mode daily',
  group: 'Puzzles',
}

// Rankings
// Labelled "Full ranking", not "All skins": the catalog door now owns the
// phrase "All Skins" (/skins), and two entries reading "All skins" in the same
// footer and palette is exactly the kind of collision that sends people to the
// wrong lens. Different verb, different name - this one is a verdict, not a
// catalog.
const FULL_RANKING: SitePage = {
  to: '/rankings/all',
  label: 'Full ranking',
  blurb:
    'Every rated skin, one list - slice it by price, line, champion, year.',
  icon: faListOl,
  search: 'best skins overall top list full ranking all',
}
const DROUGHT: SitePage = {
  to: '/rankings/drought',
  label: 'Drought Index',
  blurb: "Days since every champion's last skin, ranked.",
  icon: faHourglassHalf,
  search: 'insights days since last skin waiting forgotten',
}
const LEADERBOARDS: SitePage = {
  to: '/battle/leaderboards',
  label: 'Leaderboards',
  blurb: 'Streaks, fastest solves, and battle volume.',
  icon: faTrophy,
  search: 'top players streaks ranks community leaderboards',
}
// Lives at /methodology, not under /rankings: it is the provenance page for
// every number on the site (skin pages and champion pages cite it too), and
// the old /rankings/elo URL 301s here.
const HOW_RANKINGS_WORK: SitePage = {
  to: '/methodology',
  label: 'How Rankings Work',
  blurb: 'The rating system behind the lists, and what each number rests on.',
  icon: faChartLine,
  search:
    'elo rating explainer how it works bradley terry calibrating uncertainty mmr math methodology confidence sample size provenance sources',
}

// The catalog door's two lenses. Same shelf, two ways of facing it: the flat
// list of every skin, and the same skins grouped by who wears them.
export const SKIN_CATALOG: SitePage = {
  to: '/skins',
  label: 'All Skins',
  blurb: 'Every skin in the game, one flat catalog you can search.',
  icon: faLayerGroup,
  search:
    'catalog browse all skins every skin list collection wardrobe library index',
  hero: true,
  group: 'Browse by',
}
// Keeps the plain name "Champions" everywhere it appears on its own (footer,
// palette, mobile nav); "By Champion" is its role in the on-page lens pair,
// which CatalogTabs supplies where the two sit side by side.
export const CHAMPIONS: SitePage = {
  to: '/champions',
  label: 'Champions',
  blurb: 'The same catalog, grouped by champion and their wardrobe.',
  icon: faUsers,
  search:
    'catalog browse champions roster splash art collection wardrobe skins by champion',
  group: 'Browse by',
}

// Personal pages.
const YOUR_TIER_LIST: SitePage = {
  to: '/profile',
  label: 'Your tier list',
  blurb: 'The ranking your battles build, plus your contrarian takes.',
  icon: faLayerGroup,
  search: 'mirror tier list taste my ranking stats profile you',
}
export const ACCOUNT: SitePage = {
  to: '/profile',
  linkSearch: { tab: 'account' },
  label: 'Account',
  blurb: 'Username, avatar, and sign-in settings.',
  icon: faUser,
  search: 'account settings username avatar sign in out profile',
}

// Landing pages for search and 404 suggestions.

export const SITE_SECTIONS: SiteSection[] = [
  {
    to: '/battle',
    // "Battle", not "Play": the brand is skinbattle.lol and the door should
    // say the brand verb (ROUTES.md, "three doors, three verbs").
    label: 'Battle',
    blurb: 'Battles and daily puzzles. Jump in.',
    icon: faShuffle,
    // Carries the head-to-head terms too: the palette dedupes the child that
    // points at this same path, so its keywords must live here.
    search:
      'play games quick battle versus head to head 1v1 swipe endless vote tier list puzzles daily',
    accent: true,
    children: [HEAD_TO_HEAD, TIER_DROP, SPLASHDLE, PRICE_POINT, CHROMA_VISION],
  },
  {
    // Search groups both catalog views under the original Skins label.
    to: '/skins',
    match: '/skins',
    label: 'Skins',
    blurb: 'The whole catalog - every skin, every champion wardrobe.',
    icon: faLayerGroup,
    // Carries the All Skins terms too: the palette dedupes the child pointing
    // at this same path, so its keywords have to live here.
    search:
      'skins catalog browse all every skin champions roster wardrobe collection library find lookup',
    children: [SKIN_CATALOG, CHAMPIONS],
  },
  {
    // Rankings lands on the full list and owns the slice routes.
    to: '/rankings/all',
    match: '/rankings',
    label: 'Rankings',
    blurb: 'The community verdict, sliced every way an argument needs.',
    icon: faRankingStar,
    search:
      'best worst top tier list insights skins overall price tier skin line year champion slice rankings',
  },
]

// ─── Footer columns - the full sitemap, curated by intent ───────────────────
// Rendered by Footer.tsx. Search (a Ctrl K action, not a page) rides in the
// footer's brand column instead of a sitemap column.

export const FOOTER_COLUMNS: { title: string; pages: SitePage[] }[] = [
  {
    title: 'Battle',
    pages: [HEAD_TO_HEAD, TIER_DROP, SPLASHDLE, PRICE_POINT, CHROMA_VISION],
  },
  {
    title: 'Rankings',
    pages: [FULL_RANKING, DROUGHT, LEADERBOARDS, HOW_RANKINGS_WORK],
  },
  { title: 'Skins', pages: [SKIN_CATALOG, CHAMPIONS] },
  // The Mirror is not a nav door (it lives behind the account button), so the
  // footer is where a signed-out visitor still finds it.
  { title: 'Mirror', pages: [YOUR_TIER_LIST, ACCOUNT] },
  // Filled from SECONDARY_PAGES below so the palette and footer never drift.
  { title: 'More', pages: [] },
]

// Site information and policies.
export const SECONDARY_PAGES: SitePage[] = [
  {
    to: '/roadmap',
    label: 'Roadmap',
    blurb: 'What is live, what is next, and the milestones that unlock it.',
    icon: faRoad,
    search:
      'roadmap upcoming future plans skin cup hot takes milestones progress eras wardrobe gauntlet',
  },
  {
    to: '/releases',
    label: 'Releases',
    blurb: 'What just shipped, in plain language.',
    icon: faRocket,
    search: 'releases changelog updates news whats new patch notes shipped',
  },
  {
    to: '/privacy',
    label: 'Privacy',
    blurb: 'What the site collects (very little), why, and how to delete it.',
    icon: faShieldHalved,
    search: 'privacy policy data gdpr cookies delete legal',
  },
  {
    to: '/terms',
    label: 'Terms',
    blurb: 'The ground rules for a free fan project.',
    icon: faFileContract,
    search: 'terms of use service legal rules riot disclaimer',
  },
]
FOOTER_COLUMNS[FOOTER_COLUMNS.length - 1].pages = SECONDARY_PAGES

// The arcade has no landing page. Its picker and in-game strip share this
// order. Leaderboards is a shortcut here but belongs to Rankings.
const DAILY_GAMES = [TIER_DROP, SPLASHDLE, CHROMA_VISION, PRICE_POINT]
export const DAILY_ARCADE = [...DAILY_GAMES, LEADERBOARDS]
const RANKING_LINKS = [
  { ...FULL_RANKING, label: 'Top Skins' },
  DROUGHT,
  LEADERBOARDS,
  HOW_RANKINGS_WORK,
]

export const PRIMARY_NAV = [
  {
    id: 'battle',
    label: 'Battle',
    icon: HEAD_TO_HEAD.icon,
    to: HEAD_TO_HEAD.to,
    items: [],
  },
  {
    id: 'daily',
    label: 'Daily Games',
    icon: faGamepad,
    to: null,
    items: DAILY_ARCADE,
  },
  {
    id: 'rankings',
    label: 'Rankings',
    icon: faRankingStar,
    to: FULL_RANKING.to,
    items: RANKING_LINKS,
  },
  {
    id: 'champions',
    label: CHAMPIONS.label,
    icon: CHAMPIONS.icon,
    to: CHAMPIONS.to,
    items: [
      { ...CHAMPIONS, label: 'By Champion', blurb: '173 wardrobes' },
      { ...SKIN_CATALOG, blurb: 'Flat catalog' },
    ],
  },
] as const

export type NavDoor = (typeof PRIMARY_NAV)[number]

export function activeDoor(path: string): NavDoor['id'] | undefined {
  const pathname = path.replace(/\/+$/, '') || '/'
  const within = (root: string) =>
    pathname === root || pathname.startsWith(root + '/')
  if (pathname === HEAD_TO_HEAD.to) return 'battle'
  if (within(TIER_DROP.to) || DAILY_GAMES.some((game) => game.to === pathname))
    return 'daily'
  if (
    within('/rankings') ||
    pathname === HOW_RANKINGS_WORK.to ||
    pathname === LEADERBOARDS.to
  )
    return 'rankings'
  if (within(CHAMPIONS.to) || within(SKIN_CATALOG.to)) return 'champions'
}

export const MOBILE_GROUPS = [
  {
    title: 'Play',
    pages: [
      { ...HEAD_TO_HEAD, label: 'Battle' },
      { ...YOUR_TIER_LIST, label: 'Your Tier List' },
      ...DAILY_GAMES,
    ],
  },
  { title: 'Browse', pages: [CHAMPIONS, SKIN_CATALOG, ...RANKING_LINKS] },
  { title: 'More', pages: SECONDARY_PAGES },
]

// Flat, deduped list of every navigable page - powers the command palette and
// the sitemap, including pages beyond the landing pages.
export function allSitePages(): SitePage[] {
  const seen = new Set<string>()
  const out: SitePage[] = []
  const push = (p: SitePage) => {
    if (seen.has(p.to)) return
    seen.add(p.to)
    out.push(p)
  }
  push(HOME)
  for (const s of SITE_SECTIONS) {
    push(s)
    for (const c of s.children ?? []) push(c)
  }
  for (const p of [FULL_RANKING, DROUGHT, LEADERBOARDS, HOW_RANKINGS_WORK]) {
    push(p)
  }
  // The Mirror is reachable from the account button and the footer but is no
  // longer a nav door - without this it would fall out of the command palette
  // entirely, which is how you lose a page nobody meant to hide.
  push(YOUR_TIER_LIST)
  for (const p of SECONDARY_PAGES) push(p)
  return out
}

// The curated short list shown before the user types anything: home plus the
// three doors. Both catalog lenses ride along as children of the Skins door.
export function quickNavPages(): SitePage[] {
  return [HOME, ...SITE_SECTIONS, CHAMPIONS]
}

// Public, crawlable paths for /sitemap.xml (profile is personal - excluded).
export function indexablePaths(): string[] {
  return allSitePages()
    .map((p) => p.to)
    .filter((to) => to !== '/profile')
}
