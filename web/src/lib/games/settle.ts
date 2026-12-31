// The participation loop's shared vocabulary (client-safe): what a ranking's
// verdict state is called on a button, what a share says, where a share link
// points, and which battle counts earn a word of reinforcement. Every surface
// that asks a visitor to help settle a ranking - the champion page, the
// dossier, the ranking slices, the battle page, the /settle hub - reads from
// here, so they all make the same kind of ask in the same voice.
// docs/participation-loop.md is the design record.

import type { AnswerConfidence } from './answer'

export type RankingState = 'settled' | 'provisional' | 'empty'

// answer.ts calls the settled state 'confident'. On a button, in a share and
// in an event property it is 'settled' - the word the Verdict panel prints.
export const rankingStateOf = (c: AnswerConfidence): RankingState =>
  c === 'confident' ? 'settled' : c

// ─── the ask ────────────────────────────────────────────────────────────────

// The CTA on a ranking surface, by the verdict's own state. Never a number of
// votes needed: the model publishes a band and a head count (answer.ts), not a
// countdown, and a settled ranking is invited to be argued with, not sealed.
export function settleCta(
  state: RankingState,
  name: string,
): { label: string; hint: string } {
  switch (state) {
    case 'provisional':
      return {
        label: `Vote on ${name} skins`,
        hint: 'This live ranking needs votes. Pick your favorite in each matchup.',
      }
    case 'settled':
      return {
        label: `Battle ${name} skins`,
        hint: 'Think the community got it wrong? Every battle still counts, and the ranking keeps listening.',
      }
    default:
      return {
        label: `Battle ${name} skins`,
        hint: `No ${name} skin has been through a battle yet. Yours would be the first.`,
      }
  }
}

// ─── the share ──────────────────────────────────────────────────────────────

export type ShareMedium = 'copy' | 'native'

// The ask that follows the verdict sentence in a link unfurl (og:description):
// a settled ranking invites an argument, anything else invites the deciding
// vote. Same register as settleCta, one sentence shorter.
export const unfurlAsk = (c: AnswerConfidence): string =>
  c === 'confident'
    ? 'Think the community got it wrong? Vote, no account needed.'
    : 'Your vote could decide it, no account needed.'

// Share attribution rides on the canonical page URL as ordinary campaign
// parameters, which PostHog reads on arrival without any code. `native` is the
// Web Share API: the sheet never says which app it handed the link to, so the
// medium stays honest at "native" rather than guessing a platform. Two
// parameters, not three: the link is the most visible part of a pasted share,
// and every extra parameter reads as spam.
export const SHARE_SOURCE = 'share'

export function shareUrl(origin: string, path: string, medium: ShareMedium): string {
  const q = new URLSearchParams({ utm_source: SHARE_SOURCE, utm_medium: medium })
  return `${origin}${path}?${q}`
}

// The Web Share sheet where the platform has one (phones), the clipboard
// everywhere else. The text never contains the link: the sheet carries it in
// its own field, and the clipboard copy gets it appended as the last line, so
// no target ever prints it twice. Decided at click time, never at render time
// - the buttons are server-rendered and `navigator` only exists on the client.
// Resolves to the medium used, or null when the sheet was dismissed (which is
// neither a share nor an error); any other failure throws.
export async function shareOrCopy(opts: {
  title: string
  text: string
  path: string // canonical path, e.g. /champions/ahri
}): Promise<ShareMedium | null> {
  const native = typeof navigator.share === 'function'
  const medium: ShareMedium = native ? 'native' : 'copy'
  const url = shareUrl(window.location.origin, opts.path, medium)
  try {
    if (native) await navigator.share({ title: opts.title, text: opts.text, url })
    else await navigator.clipboard.writeText(`${opts.text}\n${url}`)
    return medium
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null
    throw err
  }
}

// The share text: a hook a stranger can read, the podium, and one ask. Built
// from the live rows the page just rendered, so it can never name a winner
// the page does not show, and a provisional ranking says so in the share the
// same way the page does. No link here - shareOrCopy owns the link.
export function rankingShareText(opts: {
  title: string // "Ahri", "975 RP skins", "League of Legends skins"
  champion: boolean // a champion's wardrobe, or a cross-champion slice
  top: string[] // the rows the page shows, best first; sliced to three here
  state: RankingState
  battles: number // the leader's battle count, 0 when there is no leader
}): string {
  const headline = opts.champion
    ? `${opts.title}'s best skin`
    : `The best ${opts.title.replace(/ skins$/, ' skin')}`
  if (opts.state === 'empty' || opts.top.length === 0) {
    const none = opts.champion
      ? `No ${opts.title} skin has been through a battle yet.`
      : `None of the ${opts.title} have been through a battle yet.`
    return `${none} Be the first to vote, no account needed:`
  }
  const medals = ['🥇', '🥈', '🥉']
  const lines = [
    opts.state === 'provisional'
      ? `${headline}? Live ranking`
      : `${headline}, by community vote:`,
  ]
  opts.top.slice(0, 3).forEach((name, i) => {
    const lead = i === 0 && opts.state === 'provisional' ? ' (Early leader)' : ''
    lines.push(`${medals[i]} ${name}${lead}`)
  })
  const after =
    opts.battles > 0
      ? ` after ${opts.battles.toLocaleString('en-US')} ${opts.battles === 1 ? 'battle' : 'battles'}`
      : ''
  lines.push(
    opts.state === 'provisional'
      ? `The top spot needs votes${after}. Pick your favorite, no account needed.`
      : `Settled${after}. Think the community got it wrong? Vote, no account needed:`,
  )
  return lines.join('\n')
}

// One skin's share: where it stands in its own wardrobe and overall, and
// the ask. Built from the dossier's own loader data, so the share can never
// claim a rank the page does not print. No link: shareOrCopy owns it.
export function skinShareText(opts: {
  name: string
  championName: string
  championRank: number | null // null = never battled
  championTotal: number // the champion's ownable skins
  globalRank: number | null
  ratedTotal: number
  battles: number
  state: RankingState
}): string {
  const n = (v: number) => v.toLocaleString('en-US')
  if (opts.championRank === null || opts.globalRank === null || opts.battles <= 0) {
    return `${opts.name} hasn't been through a battle yet. Cast the first vote, no account needed:`
  }
  const overall = `#${n(opts.globalRank)} of ${n(opts.ratedTotal)} overall`
  const standing =
    opts.championTotal <= 1
      ? `${opts.championName}'s only skin, ${overall}`
      : `#${opts.championRank} of ${n(opts.championTotal)} ${opts.championName} skins, ${overall}`
  const fought = `${n(opts.battles)} ${opts.battles === 1 ? 'battle' : 'battles'}`
  const ask =
    opts.state === 'settled'
      ? `Settled after ${fought}. Think the community got it wrong? Vote, no account needed:`
      : `Early ranking after ${fought}. Your vote could move it, no account needed:`
  return `${opts.name}: ${standing}.\n${ask}`
}

// ─── the arrival ────────────────────────────────────────────────────────────

export type PageType =
  | 'home'
  | 'champion'
  | 'skin'
  | 'ranking-slice'
  | 'battle'
  | 'settle'
  | 'other'

// The coarse landing-page bucket the funnel breaks down by. Same buckets the
// voter-funnel queries use, minus the 404 heuristic (a 404 lands on the
// notFoundComponent, which fires nothing).
export function pageTypeOf(pathname: string): PageType {
  if (pathname === '/') return 'home'
  if (pathname.startsWith('/champions/')) return 'champion'
  if (pathname.startsWith('/skins/')) return 'skin'
  if (pathname.startsWith('/rankings/')) return 'ranking-slice'
  if (pathname === '/settle') return 'settle'
  if (pathname === '/battle' || pathname.startsWith('/battle/')) return 'battle'
  return 'other'
}

// The champion a path is about, lowercased: /champions/ahri and
// /rankings/champion-ahri both name Ahri; anything else names nobody.
export function championOfPath(pathname: string): string | null {
  const m =
    /^\/champions\/([a-z0-9]+)\/?$/i.exec(pathname) ??
    /^\/rankings\/champion-([a-z0-9]+)\/?$/i.exec(pathname)
  return m ? m[1].toLowerCase() : null
}

export interface ShareReferral {
  medium: string
}

// A visit that arrived through one of our own share links, or null. Only
// utm_source=share counts - a ChatGPT or newsletter utm is a different
// channel and is left to PostHog's own attribution.
export function parseShareReferral(search: string): ShareReferral | null {
  const q = new URLSearchParams(search)
  if (q.get('utm_source') !== SHARE_SOURCE) return null
  return { medium: q.get('utm_medium') ?? 'unknown' }
}

// The same query string with every utm_* parameter removed, '' when nothing
// is left. Applied to the address bar after the referral is recorded, so the
// parameters never ride into a later navigation or a re-share.
export function stripUtm(search: string): string {
  const q = new URLSearchParams(search)
  for (const key of [...q.keys()]) if (key.startsWith('utm_')) q.delete(key)
  const s = q.toString()
  return s ? `?${s}` : ''
}

// ─── the payoff cadence ─────────────────────────────────────────────────────

// Which battle counts in one visit earn a line of reinforcement: the first
// (it landed), the third and fifth (it is adding up), then every fifth so the
// strip refreshes on the round numbers and never nags in between.
export const isMilestone = (n: number): boolean =>
  n === 1 || n === 3 || (n >= 5 && n % 5 === 0)

// Battles fought in this browser session, across pages - so a ranking view
// after a battle can say so on its event. sessionStorage: it ends with the
// tab, which is what "this session" means to a visitor. Never load-bearing:
// storage that is disabled just reads as zero.
const SESSION_KEY = 'sb:session-battles'

export function readSessionBattles(): number {
  try {
    const n = Number(sessionStorage.getItem(SESSION_KEY))
    return Number.isFinite(n) && n > 0 ? n : 0
  } catch {
    return 0
  }
}

export function bumpSessionBattles(): number {
  const next = readSessionBattles() + 1
  try {
    sessionStorage.setItem(SESSION_KEY, String(next))
  } catch {
    /* storage disabled: the count just doesn't persist */
  }
  return next
}
