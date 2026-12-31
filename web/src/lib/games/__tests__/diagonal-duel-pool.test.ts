import { act, createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import DiagonalDuelArena, {
  duelPreloads,
  warmSplashUrls,
} from '~/components/games/DiagonalDuelArena'
import arenaSource from '~/components/games/DiagonalDuelArena.tsx?raw'
import { skinThumb } from '~/lib/img'
import homeSource from '~/routes/index.tsx?raw'
import { fetchQuickBattle, submitBattleVote } from '../serverFns'
import type { BattleStats, QuickBattleState } from '../types'

vi.mock('../serverFns', () => ({ fetchQuickBattle: vi.fn(), submitBattleVote: vi.fn() }))
vi.mock('~/components/Toaster', () => ({ toast: vi.fn() }))

// Vitest runs in Node. Give React DOM inert host nodes so React itself runs
// the layout and passive effects across updates to the same mounted arena.
function arenaRoot() {
  const doc = Object.assign(new EventTarget(), {
    querySelector: () => null,
    createTextNode: () => ({ nodeType: 3 }),
    createElement(tag: string) {
      return Object.assign(new EventTarget(), {
        nodeType: 1,
        tagName: tag.toUpperCase(),
        nodeName: tag.toUpperCase(),
        ownerDocument: document,
        contains(node: unknown) { return node === this },
        closest: () => null,
        appendChild() {},
        insertBefore() {},
        removeChild() {},
        setAttribute() {},
        removeAttribute() {},
      })
    },
  })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    document: doc,
    HTMLIFrameElement: class {},
  }))
  vi.stubGlobal('Image', class {})
  vi.stubGlobal('Element', class {})
  return createRoot(document.createElement('div'))
}

afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('deals the requested pool once per change, consuming the failed key on rollback', async () => {
  const root = arenaRoot()
  const onPoolError = vi.fn()
  const stats: BattleStats = { total: 0, today: 0, community: 0, tier: 'guest' }
  const champion = { championName: 'Akali', championId: 'Akali' }
  const pair = {
    token: 'initial',
    a: { ...champion, skinId: '1', name: 'K/DA Akali', splashUrl: '/1.jpg' },
    b: { ...champion, skinId: '2', name: 'Infernal Akali', splashUrl: '/2.jpg' },
  }
  const fetch = vi.mocked(fetchQuickBattle)
  fetch.mockResolvedValue({
    pair: { ...pair, token: 'filtered' },
    next: pair,
    stats,
    guestToken: '',
    scope: { ...champion, slug: 'akali', total: 2, rated: 0, state: 'empty' },
  })

  async function render(
    poolChampion: string | null,
    pinnedSkinId: string | null,
    poolRequestKey: number,
  ) {
    await act(async () => {
      root.render(createElement(DiagonalDuelArena, {
        variant: 'embedded',
        initialPair: pair,
        initialNext: null,
        initialStats: stats,
        poolChampion,
        pinnedSkinId,
        poolRequestKey,
        onPoolError,
      }))
    })
  }

  try {
    await render(null, null, 0)
    expect(fetch).not.toHaveBeenCalled()

    await render('akali', '1', 1)
    expect(fetch).toHaveBeenCalledExactlyOnceWith({
      data: { restoreToken: null, champion: 'akali', skin: '1' },
    })
    await render('akali', '2', 1)
    expect(fetch).toHaveBeenLastCalledWith({
      data: { restoreToken: null, champion: 'akali', skin: '2' },
    })
    await render('akali', '2', 2)
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(fetch).toHaveBeenLastCalledWith({
      data: { restoreToken: null, champion: 'akali', skin: '2' },
    })
    expect(onPoolError).not.toHaveBeenCalled()

    fetch.mockRejectedValueOnce(new Error('Unavailable'))
    await render('ezreal', '3', 3)
    expect(fetch).toHaveBeenLastCalledWith({
      data: { restoreToken: null, champion: 'ezreal', skin: '3' },
    })
    expect(onPoolError).toHaveBeenCalledTimes(1)
    await render('akali', '2', 3)
    expect(fetch).toHaveBeenCalledTimes(4)

    // The listener installed on mount must vote on the filtered pair.
    vi.mocked(submitBattleVote).mockRejectedValueOnce(new Error('Slow down'))
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('keydown'), { key: '2' }))
    })
    expect(submitBattleVote).toHaveBeenCalledWith({
      data: expect.objectContaining({ pairToken: 'filtered', champion: 'akali', winnerId: '2' }),
    })
  } finally {
    await act(async () => root.unmount())
  }
})

it('keeps effect events out of the duel and Home dock', () => {
  expect(arenaSource).not.toContain('useEffectEvent')
  expect(homeSource).not.toContain('useEffectEvent')
})

it('matches picture, preload and decode URLs by viewport even on a 3x phone', async () => {
  const root = arenaRoot()
  const decode = vi.fn(async () => {})
  vi.stubGlobal('Image', class { decode = decode })
  const mobile = '(max-width: 760px)'
  const desktop = '(min-width: 761px)'
  const matchMedia = vi.fn((query: string) => ({ matches: query === mobile }))
  Object.assign(window, { matchMedia, devicePixelRatio: 3 })
  const base =
    'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets'
  const skin = (id: number) => ({
    championName: 'Akali',
    championId: 'Akali',
    skinId: String(id),
    name: 'Akali',
    splashUrl: `${base}/characters/akali/skins/skin0${id}/images/akali_splash.jpg`,
  })
  const pair = { token: 'current', a: skin(1), b: skin(2) }
  const next = { token: 'next', a: skin(3), b: skin(4) }
  const stats: BattleStats = { total: 0, today: 0, community: 0, tier: 'guest' }
  const url = next.a.splashUrl
  const arena = createElement(DiagonalDuelArena, {
    variant: 'embedded',
    initialPair: pair,
    initialNext: next,
    initialStats: stats,
  })
  try {
    const links = duelPreloads({ pair, next, stats, guestToken: '', scope: null })
    expect(links).toHaveLength(8)
    for (const [media, tier] of [[mobile, 480], [desktop, 960]] as const) {
      expect(links.filter((link) => link.media === media)).toEqual(
        [pair.a, pair.b, next.a, next.b].map(({ splashUrl }, index) => ({
          rel: 'preload',
          as: 'image',
          media,
          href: skinThumb(splashUrl, tier, tier === 480 ? 80 : 82),
          fetchPriority: index < 2 ? 'high' : 'low',
        })),
      )
    }
    const pictures = renderToStaticMarkup(arena).match(/<picture\b.*?<\/picture>/g) ?? []
    expect(pictures).toHaveLength(2)
    for (const [index, fighter] of [pair.a, pair.b].entries()) {
      const picture = pictures[index]!.toLowerCase()
      expect(picture).toContain(`<source media="${mobile}" srcset="${skinThumb(fighter.splashUrl, 480)}"`)
      expect(picture).toContain(`src="${skinThumb(fighter.splashUrl, 960, 82)}"`)
      expect(picture).not.toContain('960w')
    }

    await act(async () => {
      root.render(arena)
    })
    expect(matchMedia).toHaveBeenCalledWith(mobile)
    expect(decode).toHaveBeenCalledTimes(2)
    expect(decode.mock.contexts[0]).toMatchObject({
      src: skinThumb(url, 480),
      fetchPriority: 'auto',
      decoding: 'async',
    })
    warmSplashUrls([url])
    expect(decode).toHaveBeenCalledTimes(2)
    matchMedia.mockReturnValue({ matches: false })
    warmSplashUrls([url, url])
    expect(decode).toHaveBeenCalledTimes(3)
    expect(decode.mock.contexts[2]).toMatchObject({ src: skinThumb(url, 960, 82) })
  } finally {
    await act(async () => root.unmount())
  }
})

function matchup(slug: string, id: string): QuickBattleState {
  const champion = { championName: slug, championId: slug }
  const skin = (skinId: string) => ({
    ...champion,
    skinId,
    name: skinId,
    splashUrl: `/${slug}-${skinId}.jpg`,
  })
  return {
    pair: { token: slug, a: skin(id), b: skin('other') },
    next: { token: `${slug}-next`, a: skin('left'), b: skin('right') },
    stats: { total: 8, today: 0, community: 20, tier: 'guest', scopeBattles: 2 },
    guestToken: '',
    scope: { ...champion, slug, total: 4, rated: 0, state: 'empty' },
  }
}

it('applies a warm pool before paint and discards cached and pending reads after a vote', async () => {
  const root = arenaRoot()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const requestIdleCallback = vi.fn((_callback: () => void, _options: IdleRequestOptions) => 1)
  const cancelIdleCallback = vi.fn()
  Object.assign(window, { requestIdleCallback, cancelIdleCallback })
  const decode = vi.fn(async () => {})
  vi.stubGlobal('Image', class { decode = decode })

  const akali = matchup('akali', '10')
  const lux = matchup('lux', '20')
  const ahri = matchup('ahri', '30')
  const warmPools = [akali, lux, ahri].map((data) => ({
    champion: data.scope!.slug,
    skin: data.pair.a.skinId,
  }))
  let finishAhri!: (data: QuickBattleState) => void
  const pendingAhri = new Promise<QuickBattleState>((resolve) => { finishAhri = resolve })
  const fetch = vi.mocked(fetchQuickBattle)
    .mockResolvedValueOnce(akali)
    .mockResolvedValueOnce(lux)
    .mockReturnValueOnce(pendingAhri)
  const onStatsChange = vi.fn()
  const onVoteComplete = vi.fn()
  const onPairChange = vi.fn()
  function render(pool?: (typeof warmPools)[number]) {
    root.render(createElement(DiagonalDuelArena, {
      variant: 'embedded',
      initialPair: { ...akali.pair, token: 'all' },
      initialNext: null,
      initialStats: { total: 8, today: 0, community: 20, tier: 'guest' },
      poolChampion: pool?.champion,
      pinnedSkinId: pool?.skin,
      warmPools,
      onStatsChange,
      onVoteComplete,
      onPairChange,
    }))
  }
  function press(key: string) {
    window.dispatchEvent(Object.assign(new Event('keydown'), { key }))
  }

  try {
    await act(async () => render())
    expect(fetch).not.toHaveBeenCalled()
    expect(requestIdleCallback).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { timeout: 1800 })
    await act(async () => requestIdleCallback.mock.calls[0]![0]())
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(fetch).toHaveBeenCalledWith({ data: { restoreToken: null, champion: 'akali', skin: '10' } })
    expect(decode).toHaveBeenCalledTimes(4)

    act(() => {
      flushSync(() => render(warmPools[0]))
      expect(onStatsChange).toHaveBeenLastCalledWith(akali.stats, akali.scope)
    })
    expect(onPairChange).toHaveBeenLastCalledWith(akali.pair)
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(decode).toHaveBeenCalledTimes(6)

    vi.mocked(submitBattleVote).mockResolvedValueOnce({
      guestToken: '',
      nextPair: akali.pair,
      stats: { ...akali.stats, total: 9, scopeBattles: 3 },
      scope: akali.scope,
      feedback: {
        winnerSkinId: '10', winnerName: '10', loserName: 'other', delta: 14,
        rating: 1514, uncertainty: 100, battles: 1, rank: 1, rankBefore: null,
        agreementPct: null, pairVotes: 1, pairWinnerVotes: 1, ratedCount: 2,
        neighborAbove: null, neighborBelow: null, scope: null,
      },
    })
    await act(async () => {
      press('1')
      press('2') // Still waiting for confirmation. This can't skip or submit twice.
    })
    expect(onVoteComplete).not.toHaveBeenCalled()
    Object.assign(document, { activeElement: document.createElement('button') })
    const space = Object.assign(new Event('keydown', { cancelable: true }), { key: ' ' })
    await act(async () => { window.dispatchEvent(space) })
    expect(space.defaultPrevented).toBe(false)
    expect(onVoteComplete).not.toHaveBeenCalled()
    Object.assign(document, { activeElement: null })
    await act(async () => press(' '))
    expect(onVoteComplete).toHaveBeenCalledTimes(1)
    expect(submitBattleVote).toHaveBeenCalledExactlyOnceWith({
      data: expect.objectContaining({ pairToken: 'akali', winnerId: '10' }),
    })
    expect(onPairChange).toHaveBeenLastCalledWith(akali.next)

    await act(async () => finishAhri(ahri))
    for (const [index, stale] of [lux, ahri].entries()) {
      const fresh = { ...stale, stats: { ...stale.stats, total: 9 } }
      fetch.mockResolvedValueOnce(fresh)
      await act(async () => render(warmPools[index + 1]))
      expect(onStatsChange).toHaveBeenLastCalledWith(fresh.stats, fresh.scope)
    }
    expect(fetch).toHaveBeenCalledTimes(5)
    expect(requestIdleCallback).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
  }
  expect(cancelIdleCallback).toHaveBeenCalledWith(1)
})
