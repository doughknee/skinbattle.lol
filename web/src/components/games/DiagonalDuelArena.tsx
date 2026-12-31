import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { toast } from '~/components/Toaster'
import { initAudio, playPick, playWhoosh, playWin, setMuted } from '~/lib/games/battleSound'
import { guestRestoreToken, rememberGuestToken } from '~/lib/games/client'
import { fetchQuickBattle, submitBattleUndo, submitBattleVote } from '~/lib/games/serverFns'
import { bumpSessionBattles } from '~/lib/games/settle'
import { rarityGem } from './rarityGem'
import {
  nextReign,
  pickRefill,
  reignLabel,
  reignTier,
  resolveUndoTransition,
  restoreOrder,
  seatChampion,
  type Reign,
} from './kingOfTheHill'
import type {
  BattleMode,
  BattlePair,
  BattleScope,
  BattleSkin,
  BattleStats,
  BattleUndoResult,
  BattleVoteResult,
  QuickBattleState,
} from '~/lib/games/types'

export interface DiagonalDuelArenaProps {
  variant: 'embedded' | 'cinema'
  initialPair: BattlePair
  initialNext: BattlePair | null
  initialStats: BattleStats
  initialScope?: BattleScope | null
  initialGuestToken?: string
  poolChampion?: string | null
  pinnedSkinId?: string | null
  poolRequestKey?: number
  warmPools?: Array<{ champion: string; skin?: string }>
  soundEnabled?: boolean
  // 'champion' = King of the Hill: the winner stays on and defends.
  mode?: BattleMode
  onReignChange?: (reign: { skinId: string | null; count: number }) => void
  // True while a deal, vote (including its result hold) or undo is in flight.
  onBusyChange?: (busy: boolean) => void
  onVoteComplete?: (payload: {
    result: BattleVoteResult
    winner: BattleSkin
    loser: BattleSkin
    agreedWithConsensus: boolean | null
    streak: number
    // King of the Hill reign after this vote (0 in shuffle mode).
    reign: number
    mode: BattleMode
  }) => void
  onUndoComplete?: (result: BattleUndoResult) => void
  onPoolError?: () => void
  onPairChange?: (pair: BattlePair) => void
  onCanUndoChange?: (canUndo: boolean) => void
  onStatsChange?: (stats: BattleStats, scope: BattleScope | null) => void
}

export interface DiagonalDuelHandle {
  shuffle: () => void
  undo: () => Promise<void>
  isBusy: () => boolean
}

type Side = 0 | 1
type Phase = 'idle' | 'dealing' | 'voting' | 'undoing'
type Pool = { champion?: string; skin?: string }
const HOLD_MS = 380
const ELO_REVEAL_MS = 220

function poolKey({ champion, skin }: Pool) {
  return `${champion}:${skin ?? ''}`
}

function shortTitle(skin: BattleSkin) {
  const suffix = ` ${skin.championName}`
  return skin.name.toLowerCase().endsWith(suffix.toLowerCase())
    ? skin.name.slice(0, -suffix.length).trim() || skin.name
    : skin.name
}

// Render outside the clipped arena so the light can reach the surrounding
// stage. A tiny thumbnail carries the color without a full-size decode.
export function DuelAura({ pair }: { pair: BattlePair }) {
  return (
    <div aria-hidden className="ab-aura absolute inset-0 -z-10 flex">
      {[pair.a, pair.b].map((skin) => (
        <img
          key={skin.skinId}
          alt=""
          src={skinThumb(skin.splashUrl, 96, 65)}
          data-raw={skin.splashUrl}
          onError={fallbackToRaw}
          loading="lazy"
          decoding="async"
          className="h-full w-1/2 object-cover"
        />
      ))}
    </div>
  )
}

// Pin the tier by viewport so high-DPR phones don't request desktop art.
export const MOBILE_FIGHTER_MEDIA = '(max-width: 760px)'
export const DESKTOP_FIGHTER_MEDIA = '(min-width: 761px)'
export function fighterSrcForTier(url: string, tier: 480 | 960) {
  return skinThumb(url, tier, tier === 480 ? 80 : 82)
}

export function duelPreloads(qb?: QuickBattleState | null) {
  if (!qb) return []
  function links(pair: BattlePair, priority: 'high' | 'low') {
    return [pair.a, pair.b].flatMap(({ splashUrl }) =>
      ([480, 960] as const).map((tier) => ({
        rel: 'preload',
        as: 'image',
        media: tier === 480 ? MOBILE_FIGHTER_MEDIA : DESKTOP_FIGHTER_MEDIA,
        href: fighterSrcForTier(splashUrl, tier),
        fetchPriority: priority,
      })),
    )
  }
  return [...links(qb.pair, 'high'), ...(qb.next ? links(qb.next, 'low') : [])]
}

// Hold decoded images across picks, including the gap between touch and click.
const warmedSplashes = new Map<string, HTMLImageElement>()
const WARM_LIMIT = 24

export function warmSplashUrls(urls: string[]) {
  const tier =
    typeof window !== 'undefined' && window.matchMedia?.(MOBILE_FIGHTER_MEDIA).matches
      ? 480
      : 960
  for (const url of urls) {
    const src = fighterSrcForTier(url, tier)
    if (!src || warmedSplashes.has(src)) continue
    const image = new Image()
    image.fetchPriority = 'auto'
    image.decoding = 'async'
    image.src = src
    void image.decode?.().catch(() => {})
    warmedSplashes.set(src, image)
    if (warmedSplashes.size > WARM_LIMIT) {
      warmedSplashes.delete(warmedSplashes.keys().next().value!)
    }
  }
}

function warm(pair: BattlePair) {
  warmSplashUrls([pair.a.splashUrl, pair.b.splashUrl])
}

export const DiagonalDuelArena = forwardRef<DiagonalDuelHandle, DiagonalDuelArenaProps>(
  function DiagonalDuelArena(props, ref) {
    const {
      variant,
      initialPair,
      initialNext,
      initialStats,
      initialScope = null,
      initialGuestToken,
      poolChampion,
      pinnedSkinId,
      poolRequestKey,
      warmPools,
      soundEnabled,
      mode = 'shuffle',
    } = props
    const [view, setView] = useState({
      pair: initialPair,
      next: initialNext,
      stats: initialStats,
      scope: initialScope,
    })
    const { pair, stats, scope } = view
    const arenaRoot = useRef<HTMLDivElement>(null)
    const champion = scope?.slug ?? poolChampion ?? undefined
    const [decision, setDecision] = useState<{ side: Side; delta: number | null } | null>(
      null,
    )
    // Undo returns global stats only. Keep the pre-vote wardrobe snapshot
    // so a vote that settled a champion is reversible in the HUD too.
    const [beforeVote, setBeforeVote] = useState<{
      scope: BattleScope | null
      scopeBattles?: number
      pairSkinIds: [string, string]
      reign: Reign | null
      recent: string[]
      mode: BattleMode
      reignGen: number
    } | null>(null)
    const [reign, setReign] = useState<Reign | null>(null)
    const [phase, setPhase] = useState<Phase>('idle')
    const canUndo = beforeVote !== null && phase === 'idle'
    const lock = useRef<Phase>('idle')
    const sequence = useRef(0)
    const queuedPool = useRef<Pool | null>(null)
    const skipHoldRef = useRef<(() => void) | null>(null)
    const prefetchedPools = useRef(new Map<string, QuickBattleState>())
    const poolVersion = useRef(0)
    const recent = useRef<string[]>([])
    const streak = useRef(0)
    const recoveries = useRef(0)
    const [announcement, setAnnouncement] = useState('')
    const callbacks = useRef(props)
    // The live mode, for async paths that outlive the render that started them.
    const modeRef = useRef(mode)
    // Bumped each time King of the Hill is switched off, so Undo never
    // revives a reign the player explicitly ended.
    const reignGenRef = useRef(0)
    const refilling = useRef(false)
    // Set when King of the Hill left Random without a queued pair; cleared
    // once a refill or a fresh deal lands one. Other null-queue states (a
    // first deal with no next) keep their existing behaviour.
    const [needsRefill, setNeedsRefill] = useState(false)
    useLayoutEffect(() => {
      callbacks.current = props
      if (modeRef.current === 'champion' && mode === 'shuffle') {
        reignGenRef.current++
        setNeedsRefill(true)
      }
      modeRef.current = mode
    })

    useEffect(() => {
      if (initialGuestToken) rememberGuestToken(initialGuestToken)
    }, [initialGuestToken])

    useEffect(() => {
      if (soundEnabled !== undefined) {
        setMuted(!soundEnabled)
      } else {
        try {
          const preference = localStorage.getItem('sb_battle_muted')
          if (preference !== null) setMuted(preference === '1')
        } catch {
          // Leave the in-memory setting intact when storage is restricted.
        }
      }
    }, [soundEnabled])

    useEffect(() => {
      if (initialNext) warm(initialNext)
    }, [initialNext])

    useEffect(() => {
      if (!warmPools?.length) return
      const cache = prefetchedPools.current
      let cancelled = false
      const prefetch = () => {
        const version = poolVersion.current
        for (const pool of warmPools) {
          void fetchQuickBattle({ data: { restoreToken: guestRestoreToken(), ...pool } })
            .then((data) => {
              if (
                cancelled ||
                version !== poolVersion.current ||
                data.scope?.slug !== pool.champion
              )
                return
              cache.set(poolKey(pool), data)
              warm(data.pair)
            })
            .catch(() => {})
        }
      }
      const idle = typeof window.requestIdleCallback === 'function'
      const id = idle
        ? window.requestIdleCallback(prefetch, { timeout: 1800 })
        : window.setTimeout(prefetch, 1200)
      return () => {
        cancelled = true
        cache.clear()
        if (idle) window.cancelIdleCallback(id)
        else window.clearTimeout(id)
      }
    }, [warmPools])

    useEffect(() => {
      callbacks.current.onPairChange?.(pair)
    }, [pair])
    useLayoutEffect(() => {
      callbacks.current.onStatsChange?.(stats, scope)
    }, [stats, scope])
    useEffect(() => {
      callbacks.current.onCanUndoChange?.(canUndo)
    }, [canUndo])
    useEffect(() => {
      callbacks.current.onReignChange?.({
        skinId: reign?.skinId ?? null,
        count: reign?.count ?? 0,
      })
    }, [reign])
    useEffect(() => {
      callbacks.current.onBusyChange?.(phase !== 'idle')
    }, [phase])
    // Leaving King of the Hill ends the reign; the pair stays on screen.
    useEffect(() => {
      if (mode === 'shuffle') setReign(null)
    }, [mode])

    // King of the Hill queues nothing (the next pair depends on the winner).
    // Back in Random, quietly refill the queued pair so picks stay instant.
    useEffect(() => {
      if (!needsRefill) return
      if (mode !== 'shuffle' || view.next !== null) {
        if (view.next !== null) setNeedsRefill(false)
        return
      }
      if (phase !== 'idle' || refilling.current) return
      refilling.current = true
      const request = sequence.current
      const version = poolVersion.current
      const onScreen = view.pair
      void fetchQuickBattle({ data: { restoreToken: guestRestoreToken(), champion } })
        .then((data) => {
          if (
            request !== sequence.current ||
            version !== poolVersion.current ||
            modeRef.current !== 'shuffle' ||
            (champion && data.scope?.slug !== champion)
          )
            return
          const refill = pickRefill(onScreen, [data.pair, data.next])
          if (!refill) return
          warm(refill)
          setView((v) => (v.next || v.pair !== onScreen ? v : { ...v, next: refill }))
        })
        .catch(() => {})
        .finally(() => {
          refilling.current = false
        })
    }, [needsRefill, mode, view.next, view.pair, phase, champion])

    // Lock synchronously so a key and a click in one frame can't both vote.
    function enter(next: Phase) {
      lock.current = next
      setPhase(next)
    }

    useLayoutEffect(
      () => () => {
        sequence.current++
        skipHoldRef.current?.()
      },
      [],
    )

    const previousPool = useRef({ poolChampion, pinnedSkinId, poolRequestKey })
    const confirmedPool = useRef(previousPool.current)

    async function deal(pool: Pool, switching = false) {
      const request = ++sequence.current
      const key = poolKey(pool)
      const cached = switching && pool.champion ? prefetchedPools.current.get(key) : null
      if (cached) prefetchedPools.current.delete(key)
      else enter('dealing')
      try {
        const data =
          cached ??
          (await fetchQuickBattle({ data: { restoreToken: guestRestoreToken(), ...pool } }))
        if (request !== sequence.current) return
        rememberGuestToken(data.guestToken)
        if (switching) {
          if (pool.champion && data.scope?.slug !== pool.champion) {
            throw new Error('The requested pool is unavailable.')
          }
          confirmedPool.current = previousPool.current
          recent.current = []
          setBeforeVote(null)
        }
        warm(data.next)
        // Shuffle, a pool switch and a recovery re-deal all crown no one.
        setReign(null)
        setView({ pair: data.pair, next: data.next, stats: data.stats, scope: data.scope })
        playWhoosh()
      } catch {
        if (request !== sequence.current) return
        if (switching) {
          // Consume the failed request key so the parent's rollback doesn't
          // trigger an extra deal or replace the pair still on screen.
          previousPool.current = {
            ...confirmedPool.current,
            poolRequestKey: previousPool.current.poolRequestKey,
          }
          callbacks.current.onPoolError?.()
        }
        toast("Couldn't load a new matchup. Try again.", 'error')
      } finally {
        if (request === sequence.current) enter('idle')
      }
    }

    const dealRef = useRef(deal)
    useLayoutEffect(() => {
      dealRef.current = deal
    })

    // Reads can supersede one another. Let a write settle first, so even a
    // first-time guest's new token and stats reach the next pool request.
    // A cached deal and its stats must both reach Home before the next paint.
    useLayoutEffect(() => {
      const prev = previousPool.current
      if (
        prev.poolChampion === poolChampion &&
        prev.pinnedSkinId === pinnedSkinId &&
        prev.poolRequestKey === poolRequestKey
      )
        return
      previousPool.current = { poolChampion, pinnedSkinId, poolRequestKey }
      const pool = { champion: poolChampion ?? undefined, skin: pinnedSkinId ?? undefined }
      recoveries.current = 0
      if (lock.current === 'voting' || lock.current === 'undoing') {
        queuedPool.current = pool
        skipHoldRef.current?.()
      } else void dealRef.current(pool, true)
    }, [poolChampion, pinnedSkinId, poolRequestKey])

    function finishWrite(resync = false) {
      // Also invalidate reads still in flight when the write settled.
      poolVersion.current++
      prefetchedPools.current.clear()
      setDecision(null)
      const pool = queuedPool.current
      queuedPool.current = null
      if (pool) void deal(pool, true)
      else if (resync) void deal({ champion })
      else enter('idle')
    }

    async function vote(side: Side) {
      if (decision?.delta != null && skipHoldRef.current) {
        skipHoldRef.current()
        return
      }
      if (lock.current !== 'idle') return
      const request = ++sequence.current
      enter('voting')
      recoveries.current = 0
      const started = performance.now()
      const [winner, loser] = side === 0 ? [pair.a, pair.b] : [pair.b, pair.a]
      setDecision({ side, delta: null })
      initAudio()
      playPick()

      // The next pair is already signed. Exclude it too when asking the
      // matchmaker for the one that will follow it.
      // In King of the Hill the queued shuffle pair is never shown.
      const kingMode = mode === 'champion'
      const seen = [...recent.current, pair.a.skinId, pair.b.skinId]
      if (view.next && !kingMode) seen.push(view.next.a.skinId, view.next.b.skinId)
      let result: BattleVoteResult
      try {
        result = await submitBattleVote({
          data: {
            restoreToken: guestRestoreToken(),
            pairToken: pair.token,
            winnerId: winner.skinId,
            mode,
            champion,
            recent: seen.slice(-16),
          },
        })
      } catch (error) {
        if (request !== sequence.current) return
        const message = error instanceof Error ? error.message : ''
        const limited = /slow down|limit/i.test(message)
        toast(
          limited ? message : "Couldn't confirm that pick. Try again.",
          limited ? 'info' : 'error',
        )
        finishWrite(!limited)
        return
      }
      if (request !== sequence.current) return

      rememberGuestToken(result.guestToken)
      bumpSessionBattles()
      playWin()
      streak.current++
      const recentBefore = recent.current
      // A defending champion would otherwise fill half the exclusion window.
      recent.current = [
        ...recent.current.filter((id) => id !== pair.a.skinId && id !== pair.b.skinId),
        pair.a.skinId,
        pair.b.skinId,
      ].slice(-16)
      const { delta, agreementPct } = result.feedback
      setDecision({ side, delta })
      setAnnouncement(
        delta > 0 ? `${winner.name} wins, plus ${delta} Elo.` : `${winner.name} wins.`,
      )
      warm(result.nextPair)
      const remaining = HOLD_MS - (performance.now() - started)
      // Leave time for the confirmed Elo pop even on a slow connection.
      if (!queuedPool.current) {
        await new Promise<void>((resolve) => {
          function finishHold() {
            clearTimeout(timer)
            skipHoldRef.current = null
            resolve()
          }
          const timer = setTimeout(finishHold, Math.max(ELO_REVEAL_MS, remaining))
          skipHoldRef.current = finishHold
        })
      }
      if (request !== sequence.current) return
      // The toggle is disabled mid-vote; if the mode still moved, commit no
      // reign from the stale mode.
      const modeChanged = modeRef.current !== mode

      // King of the Hill: the next pair depends on who wins, so nothing is
      // queued. The champion keeps the side it just won from.
      let nextReignState: Reign | null = null
      if (kingMode) {
        const seated = seatChampion(result.nextPair, side, winner.skinId)
        nextReignState =
          seated.seated && !modeChanged ? nextReign(reign, winner.skinId) : null
        setView({
          pair: seated.pair,
          next: null,
          stats: result.stats,
          scope: result.scope,
        })
      } else {
        setView({
          pair: view.next ?? result.nextPair,
          next: view.next ? result.nextPair : null,
          stats: result.stats,
          scope: result.scope,
        })
      }
      setReign(nextReignState)
      setBeforeVote({
        scope,
        scopeBattles: stats.scopeBattles,
        pairSkinIds: [pair.a.skinId, pair.b.skinId],
        reign,
        recent: recentBefore,
        mode,
        reignGen: reignGenRef.current,
      })
      if (!queuedPool.current) playWhoosh()
      finishWrite()
      callbacks.current.onVoteComplete?.({
        result,
        winner,
        loser,
        agreedWithConsensus:
          agreementPct == null || agreementPct === 50 ? null : agreementPct > 50,
        streak: streak.current,
        reign: nextReignState?.count ?? 0,
        mode,
      })
    }

    async function undo() {
      if (!beforeVote || lock.current !== 'idle') return
      const request = ++sequence.current
      enter('undoing')
      let result: BattleUndoResult | null
      try {
        // The pool rides along so the reply carries its Top 3 standings.
        result = await submitBattleUndo({
          data: { restoreToken: guestRestoreToken(), champion },
        })
      } catch {
        if (request !== sequence.current) return
        toast("Couldn't undo that pick. Try again.", 'error')
        finishWrite()
        return
      }
      if (request !== sequence.current) return
      setBeforeVote(null)
      if (result) {
        // The server undoes the account's latest pick across tabs, and may
        // deal its two sides in reverse order. Only restore a matching snapshot.
        const [a, b] = beforeVote.pairSkinIds
        const { a: left, b: right } = result.pair
        const samePair =
          (a === left.skinId && b === right.skinId) ||
          (a === right.skinId && b === left.skinId)
        if (!samePair) {
          toast('Undid a pick from another tab. Refreshing this matchup.', 'info')
          finishWrite(true)
          return
        }
        streak.current = Math.max(0, streak.current - 1)
        recent.current = beforeVote.recent
        const restored = resolveUndoTransition({
          voteMode: beforeVote.mode,
          currentMode: modeRef.current,
          snapshotReign: beforeVote.reign,
          snapshotGen: beforeVote.reignGen,
          currentGen: reignGenRef.current,
          currentPair: pair,
        })
        const restoredStats =
          beforeVote.scopeBattles === undefined
            ? result.stats
            : { ...result.stats, scopeBattles: beforeVote.scopeBattles }
        setView({
          pair: restoreOrder(result.pair, beforeVote.pairSkinIds),
          // A King of the Hill pair is dealt per winner, so none is queued.
          next: restored.next,
          stats: restoredStats,
          scope: beforeVote.scope,
        })
        setReign(restored.reign)
        setAnnouncement('Pick undone.')
      } else {
        toast('Nothing to undo.', 'info')
      }
      finishWrite()
      if (result) callbacks.current.onUndoComplete?.(result)
    }

    useImperativeHandle(ref, () => ({
      shuffle() {
        if (lock.current !== 'idle') return
        initAudio()
        recoveries.current = 0
        void deal({ champion })
      },
      undo,
      isBusy: () => lock.current !== 'idle',
    }))

    function onKey(event: KeyboardEvent) {
      const canSkip = decision?.delta != null && skipHoldRef.current !== null
      const active = document.activeElement
      if (
        event.repeat ||
        (event.key === ' ' &&
          active &&
          active !== document.body &&
          active !== document.documentElement &&
          !arenaRoot.current?.contains(active)) ||
        (!canSkip &&
          variant === 'embedded' &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
          !arenaRoot.current?.contains(active)) ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.defaultPrevented
      )
        return
      const side =
        event.key === '1' || event.key === 'ArrowLeft'
          ? 0
          : event.key === '2' || event.key === 'ArrowRight'
            ? 1
            : null
      const editable = 'input, textarea, select, [contenteditable]'
      if (
        (side === null && !(canSkip && event.key === ' ')) ||
        active?.closest(editable) ||
        (event.target instanceof Element && event.target.closest(editable)) ||
        document.querySelector('[role="dialog"], dialog[open]')
      )
        return
      event.preventDefault()
      if (side === null) skipHoldRef.current?.()
      else void vote(side)
    }

    const onKeyRef = useRef(onKey)
    useLayoutEffect(() => {
      onKeyRef.current = onKey
    })
    useEffect(() => {
      const handleKey = (event: KeyboardEvent) => onKeyRef.current(event)
      window.addEventListener('keydown', handleKey)
      return () => window.removeEventListener('keydown', handleKey)
    }, [])

    function brokenSplash() {
      if (lock.current !== 'idle') return
      // Stop an unavailable CDN from triggering an endless stream of deals.
      if (++recoveries.current > 3) {
        toast('Splash art unavailable. Try refreshing.', 'error')
        return
      }
      void deal({ champion })
    }

    return (
      <div
        ref={arenaRoot}
        role="group"
        aria-label="Skin duel"
        aria-busy={phase !== 'idle'}
        className={`ab-duel ${variant === 'embedded' ? 'ab-embedded ab-cut-top h-full' : 'ab-cinema'}${decision ? ' ab-decided' : ''}`}
      >
        {([0, 1] as const).map((side) => {
          const skin = side === 0 ? pair.a : pair.b
          const won = decision?.side === side
          const gem = rarityGem(skin.rarity)
          const reigning =
            mode === 'champion' && reign !== null && reign.skinId === skin.skinId
              ? reign
              : null
          const label = [
            `Pick ${skin.name}`,
            gem && `${gem.label} skin`,
            reigning && `defending king, ${reigning.count} ${reigning.count === 1 ? 'win' : 'wins'}`,
          ]
            .filter(Boolean)
            .join(', ')
          return (
            <button
              key={side}
              type="button"
              className={`ab-fighter ab-side${side}${decision ? (won ? ' ab-won' : ' ab-lost') : ''}${reigning ? ' ab-reigning' : ''}`}
              data-reign-tier={reigning ? reignTier(reigning.count) : undefined}
              aria-label={label}
              aria-keyshortcuts={side === 0 ? '1 ArrowLeft' : '2 ArrowRight'}
              aria-disabled={phase !== 'idle'}
              onClick={() => void vote(side)}
            >
              {/* Keyed per side and skin: a defending champion's splash stays
                  put while only the fresh challenger deals in. */}
              <picture key={`${side}:${skin.skinId}`} className="ab-picture">
                <source
                  media={MOBILE_FIGHTER_MEDIA}
                  srcSet={fighterSrcForTier(skin.splashUrl, 480)}
                />
                <img
                  className="ab-art"
                  src={fighterSrcForTier(skin.splashUrl, 960)}
                  data-raw={skin.splashUrl}
                  decoding="async"
                  alt=""
                  loading="eager"
                  fetchPriority="high"
                  draggable={false}
                  onError={(event) => {
                    const image = event.currentTarget
                    if (!image.dataset.fellBack && image.dataset.raw) {
                      image.parentElement?.querySelectorAll('source').forEach((source) => {
                        source.removeAttribute('srcset')
                      })
                      fallbackToRaw(event)
                    } else if (image.dataset.fellBack) {
                      brokenSplash()
                    }
                  }}
                />
              </picture>
              <span className="ab-brackets" />
              {reigning && (
                <span className="ab-reign-badge" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="ab-reign-crown" focusable="false">
                    <path
                      fill="currentColor"
                      d="M3 7.5l4.6 3.7L12 4l4.4 7.2L21 7.5 19.3 18H4.7L3 7.5zM5 19.5h14V21H5z"
                    />
                  </svg>
                  {reignLabel(reigning.count)}
                </span>
              )}
              <span key={skin.skinId} className="ab-fighter-label">
                <span className="ab-champ">
                  <span className="ab-champ-inner">
                    {gem && (
                      <img
                        className="ab-rarity-gem"
                        src={gem.src}
                        alt=""
                        aria-hidden="true"
                        width={24}
                        height={24}
                        decoding="async"
                        draggable={false}
                      />
                    )}
                    <span className="ab-champ-name">{skin.championName}</span>
                  </span>
                </span>
                <strong>{shortTitle(skin)}</strong>
                <span className="ab-pick">
                  <kbd className="ab-kbd">{side + 1}</kbd>Pick this skin
                </span>
              </span>
              {decision && won && decision.delta !== null && (
                <span className="ab-delta">
                  {decision.delta > 0 ? `+${decision.delta} Elo` : 'Winner'}
                </span>
              )}
            </button>
          )
        })}
        <span className="sr-only" role="status">
          {announcement}
        </span>
        <div className="ab-seam" aria-hidden />
        {decision && <span className="ab-clash" aria-hidden />}
        <span className="ab-versus" aria-hidden>
          <b>VS</b>
        </span>
      </div>
    )
  },
)

export default DiagonalDuelArena
