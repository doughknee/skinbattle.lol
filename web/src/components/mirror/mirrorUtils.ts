import type { MirrorSkin, MirrorState, TierName } from '~/lib/games/types'

export const TIER_STYLE = {
  S: { color: 'text-[#c8aa6e]', band: '1590+', cards: 2 },
  A: { color: 'text-[#0ac8b9]', band: '1520-1589', cards: 4 },
  B: { color: 'text-[#67bcff]', band: '1480-1519', cards: 5 },
  C: { color: 'text-[#bf9aff]', band: '1410-1479', cards: 3 },
  D: { color: 'text-[#a5b6cc]', band: '<1410', cards: 2 },
} satisfies Record<TierName, { color: string; band: string; cards: number }>

export const TIERS = Object.keys(TIER_STYLE) as TierName[]
export type Skin = MirrorSkin & { tier: TierName }
export type Scope = 'champion' | 'line'
export type Page =
  | { lens: 'highlights' }
  | { lens: 'tier'; tier: TierName }
  | { lens: Scope; id?: string }

export interface Group {
  kind: Scope
  id: string
  name: string
  skins: Skin[]
  total: number
  average: number
  counts: Record<TierName, number>
}

export const fmt = (n: number) => n.toLocaleString('en-US')
export const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n)
export const chip = (active = false) =>
  `inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 border px-3 py-1.5 text-sm font-bold transition-colors hover:border-(--ab-gold)/70 ${
    active
      ? 'border-(--ab-gold)/70 bg-[#c8aa6e]/15 text-(--ab-gold)'
      : 'border-[#c8aa6e]/25 bg-[#0b1524] text-gold1'
  }`

const alphabetical = (a: Group, b: Group) => a.name.localeCompare(b.name, 'en')
const mostRated = (a: Group, b: Group) => b.skins.length - a.skins.length || alphabetical(a, b)
const mostS = (a: Group, b: Group) => b.counts.S - a.counts.S || mostRated(a, b)
export const groupSorts = {
  champion: {
    'Most rated': mostRated,
    'Most S-tier': mostS,
    'Completion %': (a: Group, b: Group) =>
      b.skins.length / b.total - a.skins.length / a.total || mostRated(a, b),
    'A-Z': alphabetical,
  },
  line: {
    'Most rated': mostRated,
    'Highest avg Elo': (a: Group, b: Group) => b.average - a.average || mostRated(a, b),
    'Most S-tier': mostS,
    'A-Z': alphabetical,
  },
}

export function roomGap(s: Skin) {
  return s.communityBattles >= 8 ? s.gap : null
}

// Unknown prices and provisional community scores always sort last.
function byNumber(value: (s: Skin) => number | null, direction = -1) {
  return (a: Skin, b: Skin) => {
    const x = value(a),
      y = value(b)
    if (x === null) return y === null ? 0 : 1
    if (y === null) return -1
    return direction * (x - y)
  }
}

export const skinSorts = {
  'Highest Elo': byNumber((s) => s.rating),
  'Lowest Elo': byNumber((s) => s.rating, 1),
  'Most Battled': byNumber((s) => s.battles),
  'Hotter than Room': byNumber(roomGap),
  'Colder than Room': byNumber(roomGap, 1),
  'RP Price': byNumber((s) => s.cost),
}

// Keep the server's tier assignment (made before rounding) and descending
// Elo order. The first skin in each group is also its cover art.
export function indexMirror(state: MirrorState) {
  const byId = new Map<string, Skin>()
  const tiers: Record<TierName, Skin[]> = { S: [], A: [], B: [], C: [], D: [] }
  const maps = { champion: new Map<string, Group>(), line: new Map<string, Group>() }
  function add(s: Skin, kind: Scope, id: string, name: string) {
    const map = maps[kind]
    let g = map.get(id)
    if (!g) {
      g = {
        kind,
        id,
        name,
        total: kind === 'champion' ? state.championTotals[id] : 0,
        skins: [],
        average: 0,
        counts: { S: 0, A: 0, B: 0, C: 0, D: 0 },
      }
      map.set(id, g)
    }
    g.skins.push(s)
    g.counts[s.tier]++
    g.average += s.rating
  }
  for (const { tier, skins } of state.tiers) {
    for (const skin of skins) {
      const s = { ...skin, tier }
      tiers[tier].push(s)
      byId.set(s.skinId, s)
      add(s, 'champion', s.championId, s.championName)
      for (const line of s.lines) add(s, 'line', line, line)
    }
  }
  function finish(kind: Scope) {
    const list = [...maps[kind].values()]
    for (const g of list) g.average /= g.skins.length
    return list.sort(mostRated)
  }
  const champion = finish('champion')
  const line = finish('line').filter((g) => g.skins.length >= 2)
  return {
    maps,
    byId,
    tiers,
    all: [...byId.values()],
    champion,
    line,
    lineNames: new Set(line.map((g) => g.id)),
  }
}

export type MirrorIndex = ReturnType<typeof indexMirror>

export function redditList(title: string, skins: Skin[]) {
  return [
    `## ${title} Tier List`,
    ...TIERS.map((tier) => {
      const names = skins
        .filter((s) => s.tier === tier)
        .map((s) => s.name.replace(/([\\*_[\]])/g, '\\$1'))
      return `**${tier}**: ${names.join(', ') || 'None'}`
    }),
  ].join('\n\n')
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const input = document.createElement('textarea')
    const previous = document.activeElement
    input.value = text
    input.style.cssText = 'position:fixed;inset:0;opacity:0'
    input.readOnly = true
    document.body.append(input)
    try {
      input.select()
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      input.remove()
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }
}
