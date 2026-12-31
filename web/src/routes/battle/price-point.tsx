import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCoins,
  faFire,
  faShareNodes,
  faShuffle,
} from '@fortawesome/free-solid-svg-icons'
import { usePostHog } from '~/lib/posthog'
import { Link } from '@tanstack/react-router'
import ErrorState from '~/components/ErrorState'
import { toast } from '~/components/Toaster'
import { btnPrimarySm, btnSecondarySm } from '~/lib/ui'
import {
  fetchDailyHub,
  fetchPriceCheck,
  submitPriceGuess,
} from '~/lib/games/serverFns'
import { guestRestoreToken, rememberGuestToken } from '~/lib/games/client'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { shareOrCopy } from '~/lib/games/settle'
import TodayStrip from '~/components/games/TodayStrip'
import {
  completedDailyIds,
  DailySweepBanner,
  notifyDailyCompleted,
  useDailySweep,
} from '~/components/games/DailySweepBanner'
import GameBreadcrumb from '~/components/games/GameBreadcrumb'
import { ConsensusStat, DailyPips, DailyStage } from '~/components/games/GuessKit'
import type { PriceCheckState, PriceRoundResult } from '~/lib/games/types'

export const Route = createFileRoute('/battle/price-point')({
  // Data loads BEFORE the route renders (SSR on first visit, prefetched on
  // navigation) - the page arrives complete, no loading states. The modes
  // strip loads alongside so it's part of the same first paint.
  loader: async () => {
    const restoreToken = guestRestoreToken()
    const [state, hub] = await Promise.all([
      fetchPriceCheck({ data: { restoreToken } }),
      fetchDailyHub({ data: { restoreToken } }),
    ])
    return { state, hub }
  },
  head: () => ({
    meta: [
      { title: 'Price Point | SkinBattle' },
      {
        name: 'description',
        content:
          'Five League skins a day. Guess what each one cost in RP. Legacy relics included.',
      },
      ...ogMeta({
        title: 'Price Point | SkinBattle',
        description:
          'Five League skins a day. Guess what each one cost in RP. Legacy relics included.',
        card: 'price-check',
        path: '/battle/price-point',
      }),
    ],
    links: [canonicalLink('/battle/price-point')],
  }),
  errorComponent: ({ error }) => (
    <ErrorState
      title="Couldn't load today's Price Point"
      message={error.message}
      back={{ to: '/battle', label: 'Back to the battle' }}
    />
  ),
  component: PriceCheckPage,
})

const rp = (v: number) => `${v.toLocaleString('en-US')} RP`

// ─── results board ──────────────────────────────────────────────────────────

// Fixed five-slot board (same contract as Splashdle's six-slot board): the
// page's height never changes as rounds fill in.
function ResultsBoard({
  results,
  totalRounds,
}: {
  results: PriceRoundResult[]
  totalRounds: number
}) {
  return (
    <ol className="flex flex-col gap-1.5">
      {Array.from({ length: totalRounds }, (_, i) => {
        const r = results[i]
        if (!r) {
          return (
            <li
              key={i}
              className="ab-cut-sm flex min-h-14 items-center border border-white/10 bg-[#0a1322] px-3 text-sm text-(--ab-dim)"
            >
              Round {i + 1}
            </li>
          )
        }
        return (
          <li
            key={i}
            className={`ab-cut-sm flex min-h-14 items-center gap-3 border border-white/10 bg-[#0a1322] px-3 py-1 text-sm ${
              i === results.length - 1 ? 'animate-history-in' : ''
            }`}
          >
            <span className={`w-10 shrink-0 text-xs font-bold ${verdictColor(r)}`}>
              {verdict(r)}
            </span>
            <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
              <span className="truncate font-bold text-gold1 sm:flex-1" title={r.name}>{r.name}</span>
              <span className="text-xs text-grey1 sm:text-sm">
                {!r.correct && <span>You chose {rp(r.guess)} · </span>}
                <b className="text-gold1">{rp(r.actual)}</b>
              </span>
            </span>
            <ConsensusStat
              others={r.guessedBy - 1}
              what={`said ${rp(r.guess)} for ${r.name}`}
            />
          </li>
        )
      })}
    </ol>
  )
}

// ─── feedback line ──────────────────────────────────────────────────────────

const verdict = (r: PriceRoundResult) => r.correct ? 'Exact' : r.oneOff ? 'Close' : 'Miss'
const verdictColor = (r: PriceRoundResult) =>
  r.correct ? 'text-(--ab-gold)' : r.oneOff ? 'text-blue2' : 'text-danger'

function chipStyle(tier: number, result: PriceRoundResult | null) {
  if (!result) {
    return 'border-gold2/40 from-grey3 to-hextech-black text-gold1 enabled:hover:border-(--ab-gold) enabled:hover:text-(--ab-gold) enabled:hover:shadow-glow motion-safe:enabled:hover:-translate-y-1 enabled:active:translate-y-0 disabled:opacity-60'
  }
  if (tier === result.actual) return 'border-(--ab-gold) from-gold1 to-(--ab-accent) text-(--ab-base) shadow-glow'
  if (tier !== result.guess) return 'border-icon/20 from-grey3 to-hextech-black text-grey1 opacity-50'
  return result.oneOff
    ? 'border-blue2 from-blue5 to-hextech-black text-blue2'
    : 'border-danger-border from-danger-surface to-hextech-black text-danger'
}

function FeedbackBar({ result }: { result: PriceRoundResult | null }) {
  return (
    <div role="status" className="flex min-h-16 items-center justify-center text-center text-sm text-grey1">
      {result ? (
        <p key={result.skinId} className="animate-feedback-pop">
          <b className={verdictColor(result)}>{verdict(result)}</b>
          {result.oneOff && ' (one tier off)'}
          {!result.correct && ` · You chose ${rp(result.guess)}`}
          {' · '}<b className="text-gold1">{rp(result.actual)}</b>
          {result.legacy && ' · Legacy vault'}
        </p>
      ) : (
        <p>How much did this skin cost on release day?</p>
      )}
    </div>
  )
}

// ─── page ───────────────────────────────────────────────────────────────────

function PriceCheckPage() {
  const { state: initial, hub } = Route.useLoaderData()
  const sweep = useDailySweep(hub.dailySweep)
  const posthog = usePostHog()
  const [state, setState] = useState<PriceCheckState>(initial)
  const busyRef = useRef(false)
  const [pending, setPending] = useState(false)
  const [revealing, setRevealing] = useState(false)
  const finished = state.status !== 'in_progress'
  const active = !finished && !!state.current && !revealing && !pending
  const last = state.results[state.results.length - 1] ?? null
  const result = finished || revealing ? last : null
  const shown = result ?? state.current

  // Hold the answered splash and its chips together before advancing.
  useEffect(() => {
    if (!revealing) return
    const timer = window.setTimeout(() => setRevealing(false), 1100)
    return () => window.clearTimeout(timer)
  }, [revealing])

  // One-time entrance: content cascades up on mount, then we drop the
  // `stagger` class so the cascade only ever fires once per visit. Replays on
  // every navigation since the page remounts, so swapping games feels
  // deliberate.
  const [entering, setEntering] = useState(true)
  useEffect(() => {
    const t = window.setTimeout(() => setEntering(false), 800)
    return () => window.clearTimeout(t)
  }, [])

  useEffect(() => {
    rememberGuestToken(state.guestToken)
  }, [state.guestToken])

  const guess = useCallback(async (tier: number) => {
    if (!active || busyRef.current) return
    busyRef.current = true
    setPending(true)
    try {
      const next = await submitPriceGuess({
        data: { tier, restoreToken: guestRestoreToken() },
      })
      const last = next.results[next.results.length - 1]
      posthog?.capture('price_check_guess_submitted', {
        puzzle_number: next.puzzleNumber,
        round: state.current?.round ?? next.results.length,
        guessed_tier: tier,
        correct: last?.correct ?? false,
        one_off: last?.oneOff ?? false,
        actual_price: last?.actual,
      })
      if (next.status !== 'in_progress') {
        rememberGuestToken(next.guestToken)
        notifyDailyCompleted('price-check')
        posthog?.capture('price_check_completed', {
          puzzle_number: next.puzzleNumber,
          score: next.score,
          total_rounds: next.totalRounds,
        })
      }
      setState(next)
      setRevealing(next.status === 'in_progress')
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "That guess didn't count. Try again.",
        'error',
      )
    } finally {
      busyRef.current = false
      setPending(false)
    }
  }, [active, posthog, state.current?.round])

  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      const editable = 'input, textarea, select, [contenteditable], [role="textbox"]'
      if (
        !/^[1-6]$/.test(event.key) || event.defaultPrevented || event.repeat ||
        event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        document.activeElement?.closest(editable) ||
        (event.target instanceof Element && event.target.closest(editable)) ||
        document.querySelector('[role="dialog"], dialog[open]')
      ) return
      const tier = state.tiers[Number(event.key) - 1]
      if (tier == null) return
      event.preventDefault()
      void guess(tier)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, guess, state.tiers])

  const share = async () => {
    if (!state.shareText) return
    try {
      const medium = await shareOrCopy({
        title: `Price Point #${state.puzzleNumber} · SkinBattle`,
        text: state.shareText,
        path: '/battle/price-point',
      })
      if (!medium) return
      if (medium === 'copy') toast('Result copied. Go flex it!')
      posthog?.capture('price_check_result_shared', {
        puzzle_number: state.puzzleNumber,
        score: state.score,
        total_rounds: state.totalRounds,
        method: medium,
      })
    } catch {
      toast("Couldn't share the result.", 'error')
    }
  }

  return (
    // Content cascades up on mount (see `entering`); the class drops once the
    // cascade finishes so it only plays once per visit, not on every re-render.
    <div
      className={`${entering ? 'stagger ' : ''}container mx-auto max-w-3xl px-6 pt-28 pb-16`}
    >
      <GameBreadcrumb label="Price Point" completedIds={completedDailyIds(sweep)} />
      <header className="mb-6">
        <p className="mb-2 text-sm font-semibold uppercase tracking-[0.3em] text-gold2">
          Daily · what did it cost?
        </p>
        <h1 className="ab-page-title">Price Point</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-grey1 sm:gap-x-4 sm:gap-y-2">
          <b className="text-gold1">Puzzle #{state.puzzleNumber}</b>
          <DailyPips
            results={state.results.map((r) => r.correct ? 'exact' : r.oneOff ? 'close' : 'miss')}
            total={state.totalRounds}
            playing={!finished && !revealing}
          />
          <span className="whitespace-nowrap">
            Round <b className="text-gold1">{result ? state.results.length : state.current?.round}</b> of {state.totalRounds}
            {' · '}{state.score} exact
          </span>
        </div>
      </header>

      {/* Splash viewport - fixed aspect so nothing below it ever moves.
          Keyed per skin so each round's art plays one entrance. */}
      {shown && (
        <DailyStage image={shown.splashUrl}>
          <img
            key={shown.skinId}
            src={shown.splashUrl}
            alt={`${shown.name} splash art`}
            loading="eager"
            decoding="async"
            className="animate-fade-in h-full w-full object-cover"
          />
          <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col bg-linear-to-t from-hextech-black/95 via-hextech-black/60 to-transparent px-4 pb-3 pt-10">
            <span className="text-shadow-hero font-serif text-lg font-extrabold leading-tight text-gold1 md:text-2xl">
              {shown.name}
            </span>
            <span className="text-sm text-grey1">{shown.championName}</span>
          </figcaption>
        </DailyStage>
      )}

      <FeedbackBar result={result} />

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-busy={pending}>
        {state.tiers.map((t, i) => (
          <button
            key={t}
            onClick={() => void guess(t)}
            disabled={!active}
            aria-keyshortcuts={String(i + 1)}
            aria-label={rp(t)}
            className={`ab-cut-sm flex h-16 min-h-11 cursor-pointer flex-col items-center justify-center gap-1 border bg-linear-to-b font-bold tabular-nums shadow-[inset_0_1px_0_var(--ab-line)] transition duration-150 focus-visible:outline-offset-[-3px]! disabled:cursor-default ${chipStyle(t, result)}`}
          >
            <span className="flex items-center gap-2">
              <span aria-hidden className={`size-2 rotate-45 border ${t === result?.actual ? 'border-gold5 bg-gold4' : 'border-(--ab-gold) bg-gold2/50'}`} />
              {t.toLocaleString('en-US')}
            </span>
            <span className="flex h-4 items-center gap-1.5 text-xs">
              {result && t === result.actual ? 'Answer' : result && t === result.guess ? 'Your pick' : 'RP'}
              {!result && <kbd aria-hidden className="hidden rounded-sm border border-icon/40 px-1 text-[11px] leading-4 text-grey1 md:block">{i + 1}</kbd>}
            </span>
          </button>
        ))}
      </div>
      {finished && (
        <div className="mt-5">
          <DailySweepBanner sweep={sweep} variant="full" currentId="price-check" />
        </div>
      )}

      <section className="mt-8">
        <ResultsBoard results={state.results} totalRounds={state.totalRounds} />
      </section>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        {finished && (
          <button onClick={share} className={btnPrimarySm}>
            <FontAwesomeIcon icon={faShareNodes} className="h-4" />
            Share result
          </button>
        )}
        {/* The daily → battle handoff: the last skin priced leads into its
            champion's scoped battle, so the next pick is evidence for a
            ranking the player just looked at. */}
        {finished && last?.championId && (
          <Link
            to="/battle"
            search={{ champion: last.championId.toLowerCase() }}
            onClick={() =>
              posthog?.capture('settle_cta_clicked', {
                page_type: 'daily-puzzle',
                champion: last.championId.toLowerCase(),
                ranking_state: null,
                cta: 'battle',
              })
            }
            className={btnSecondarySm}
          >
            <FontAwesomeIcon icon={faShuffle} className="h-4" />
            Battle {last.championName} skins
          </Link>
        )}
        {state.streak.current > 0 && (
          <span className="flex items-center gap-1.5 text-sm font-bold text-gold2">
            <FontAwesomeIcon icon={faFire} className="h-3.5" />
            {state.streak.current}-day streak
            {state.streak.best > state.streak.current && (
              <span className="font-normal text-grey1"> · best {state.streak.best}</span>
            )}
          </span>
        )}
        {finished && state.status === 'won' && (
          <span className="flex items-center gap-1.5 text-sm text-grey1">
            <FontAwesomeIcon icon={faCoins} className="h-3.5 text-gold2" />
            Sharp eye for the shop.
          </span>
        )}
      </div>

      <TodayStrip hub={hub} sweep={sweep} current="price-check" />
    </div>
  )
}
