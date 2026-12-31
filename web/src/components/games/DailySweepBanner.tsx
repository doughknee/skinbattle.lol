import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRight, faCheck, faCopy, faTrophy } from '@fortawesome/free-solid-svg-icons'
import { toast } from '~/components/Toaster'
import { guestRestoreToken } from '~/lib/games/client'
import { msToNextReset, puzzleDay } from '~/lib/games/dailyTz'
import { fetchDailyHub } from '~/lib/games/serverFns'
import type { DailySweepGameId, DailySweepItem, DailySweepState } from '~/lib/games/types'
import { usePostHog } from '~/lib/posthog'
import { btnPrimarySm, btnSecondarySm, panelCard, panelCardGold } from '~/lib/ui'

export function completedDailyIds(sweep: DailySweepState | null) {
  return sweep?.items.filter((item) => item.done).map((item) => item.id) ?? []
}

export function nextUnplayedDaily(
  sweep: DailySweepState | null | undefined,
  currentId?: DailySweepGameId,
): DailySweepItem | null {
  if (!sweep || sweep.allDone) return null
  const { items } = sweep
  const start = items.findIndex((item) => item.id === currentId) + 1
  for (let offset = 0; offset < items.length; offset++) {
    const item = items[(start + offset) % items.length]
    if (!item.done && item.id !== currentId) return item
  }
  return null
}

export function buildDailySweepShareText(sweep: DailySweepState): string {
  return [
    `SkinBattle Daily Sweep ${sweep.completed}/${sweep.total} (${sweep.date})`,
    sweep.items.map(({ label, summary }) => `${label}: ${summary}`).join(' · '),
    'https://skinbattle.lol/battle/splashdle',
  ].join('\n')
}

const refreshEvent = 'sb:daily-sweep-refresh'

export function notifyDailyCompleted(id: DailySweepGameId) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(refreshEvent, { detail: { id } }))
  }
}

export function rolloverSweepIfStale(
  sweep: DailySweepState | null,
  currentDay: string,
): DailySweepState | null {
  if (!sweep || sweep.date >= currentDay) return sweep
  return {
    date: currentDay,
    completed: 0,
    total: 4,
    allDone: false,
    items: sweep.items.map((item) => ({ ...item, done: false, won: false, summary: 'Open' })),
  }
}

export function useDailySweep(initial?: DailySweepState | null, enabled = true) {
  const [sweep, setSweep] = useState(initial ?? null)
  const wasEnabled = useRef(enabled)
  const initialDay = initial?.date

  // Route data may predate a completion received while this hook was active.
  useEffect(() => {
    if (!initial) return
    const today = puzzleDay()
    if (initial.date < today) return
    setSweep((previous) => {
      if (!previous || initial.date > previous.date) return initial
      if (initial.date === previous.date && initial.completed > previous.completed) return initial
      return previous
    })
  }, [initial])

  useEffect(() => {
    const reactivated = !wasEnabled.current && enabled
    wasEnabled.current = enabled
    if (!enabled) return
    let reset: number
    let retry: number | undefined
    let request = 0
    const sync = async (canRetry: boolean) => {
      const current = ++request
      try {
        const hub = await fetchDailyHub({ data: { restoreToken: guestRestoreToken() } })
        if (current !== request) return
        // Never put yesterday's trophy back while the server clock catches up.
        if (hub.dailySweep.date >= puzzleDay()) {
          setSweep(hub.dailySweep)
          return
        }
      } catch {
        // Keep the current day's local state if the phone is still reconnecting.
      }
      if (canRetry && current === request) {
        retry = window.setTimeout(() => void sync(false), 1500)
      }
    }
    function scheduleReset() {
      window.clearTimeout(reset)
      reset = window.setTimeout(refresh, msToNextReset(Date.now()))
    }
    function refresh() {
      const today = puzzleDay()
      setSweep((previous) => rolloverSweepIfStale(previous, today))
      window.clearTimeout(retry)
      scheduleReset()
      void sync(true)
    }
    // Tab switches can fire both events. Never throttle completions or midnight.
    let lastReturn = -Infinity
    function onReturn() {
      const now = performance.now()
      if (document.visibilityState !== 'visible' || now - lastReturn < 500) return
      lastReturn = now
      refresh()
    }
    // Completions and midnight resets can both be missed while disabled.
    if (reactivated || !initialDay || initialDay < puzzleDay()) refresh()
    else scheduleReset()
    window.addEventListener(refreshEvent, refresh)
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      request++
      window.clearTimeout(reset)
      window.clearTimeout(retry)
      window.removeEventListener(refreshEvent, refresh)
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [initialDay, enabled])
  return sweep
}

export function DailyResetTime() {
  const [time, setTime] = useState('--:--:--')
  useEffect(() => {
    function tick() {
      const seconds = Math.ceil(msToNextReset(Date.now()) / 1000)
      setTime(
        [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
          .map((n) => String(n).padStart(2, '0'))
          .join(':'),
      )
    }
    tick()
    const interval = window.setInterval(tick, 1000)
    return () => window.clearInterval(interval)
  }, [])
  return <time className="tabular-nums text-[#6eeadd]">{time}</time>
}

export function DailySweepPips({ completed }: { completed: number }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 gap-1">
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={`size-1.5 rotate-45 ${i < completed ? 'bg-(--ab-gold)' : 'bg-slate-600'}`}
        />
      ))}
    </span>
  )
}

export function DailySweepBanner({
  sweep,
  variant = 'full',
  currentId,
}: {
  sweep: DailySweepState | null | undefined
  variant?: 'full' | 'compact' | 'ribbon'
  currentId?: DailySweepGameId
}) {
  if (!sweep || !sweep.completed) return null
  if (sweep.allDone) return <ClearedSweep sweep={sweep} variant={variant} />
  if (variant !== 'full') return null
  // Wait for the completion read before offering a stale count or destination.
  if (currentId && !sweep.items.some((item) => item.id === currentId && item.done)) return null
  const next = nextUnplayedDaily(sweep, currentId)
  if (!next) return null
  return (
    <div className={`${panelCard} flex min-w-0 flex-wrap items-center justify-between gap-3 p-3`}>
      <p className="flex grow flex-wrap items-center justify-center gap-3 text-sm font-bold text-(--ab-gold)">
        <DailySweepPips completed={sweep.completed} />
        {sweep.completed} / {sweep.total} Dailies Cleared
      </p>
      <Link to={next.to} className={`${btnPrimarySm} min-w-11 grow px-3! normal-case! tracking-normal!`}>
        Play {next.label} <FontAwesomeIcon icon={faArrowRight} />
      </Link>
    </div>
  )
}

function ClearedSweep({
  sweep,
  variant,
}: {
  sweep: DailySweepState
  variant: 'full' | 'compact' | 'ribbon'
}) {
  const compact = variant === 'compact'
  const posthog = usePostHog()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildDailySweepShareText(sweep))
    } catch {
      toast("Couldn't copy the sweep. Check clipboard access.", 'error')
      return
    }
    setCopied(true)
    toast('Daily Sweep copied!', 'success')
    posthog?.capture('daily_sweep_copied', {
      puzzle_date: sweep.date,
      completed: sweep.completed,
      variant,
    })
  }

  const copyLabel = (
    <>
      <FontAwesomeIcon icon={copied ? faCheck : faCopy} />
      {copied ? 'Copied!' : 'Copy Daily Sweep'}
    </>
  )

  if (variant === 'ribbon') {
    // Stacks below lg; one horizontal bar (header | scores | actions) from xl.
    return (
      <section aria-label="Daily Sweep" className={`${panelCardGold} min-w-0`}>
        <div className="flex flex-col gap-3 p-3 text-center sm:p-4 xl:flex-row xl:items-center xl:gap-5 xl:px-5 xl:text-left">
          <div className="shrink-0">
            <h3 className="font-serif text-lg font-extrabold whitespace-nowrap text-white xl:text-xl">
              <FontAwesomeIcon icon={faTrophy} className="mr-2 text-base text-(--ab-gold)" />
              All 4 Dailies Cleared
            </h3>
            <p className="mt-1 text-xs font-semibold text-(--ab-dim)">
              Next set in <DailyResetTime />
            </p>
          </div>
          <dl className="grid min-w-0 grow grid-cols-2 gap-2 sm:grid-cols-4">
            {sweep.items.map((item) => (
              <div
                key={item.id}
                className="min-w-0 rounded-lg border border-white/10 bg-(--ab-base) px-2 py-1.5 text-center"
              >
                <dt className="truncate text-xs font-semibold text-[#d2d8e4]">{item.label}</dt>
                <dd className="truncate font-bold text-(--ab-gold) tabular-nums">{item.summary}</dd>
              </div>
            ))}
          </dl>
          <div className="flex shrink-0 flex-col items-stretch justify-center gap-3 min-[375px]:flex-row min-[375px]:items-center">
            <button
              type="button"
              onClick={copy}
              className={`${btnPrimarySm} min-w-11 grow px-4! whitespace-nowrap normal-case! tracking-normal! xl:grow-0`}
            >
              {copyLabel}
            </button>
            <Link
              to="/battle/leaderboards"
              className={`${btnSecondarySm} grow whitespace-nowrap xl:grow-0`}
            >
              Leaderboards <FontAwesomeIcon icon={faArrowRight} />
            </Link>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section
      aria-label="Daily Sweep"
      className={`${panelCardGold} min-w-0`}
    >
      <div className={`text-center ${compact ? 'p-3' : 'p-4 sm:p-5'}`}>
        <h3 className={`font-serif font-extrabold text-balance text-white ${compact ? 'text-lg' : 'text-xl sm:text-2xl'}`}>
          <FontAwesomeIcon icon={faTrophy} className="mr-2 text-base text-(--ab-gold)" />
          All 4 Dailies Cleared
        </h3>
        <p className="mt-1 text-xs font-semibold text-(--ab-dim)">
          Next set in <DailyResetTime />
        </p>
        <dl className="my-3 grid grid-cols-2 gap-2">
          {sweep.items.map((item) => (
            <div key={item.id} className="rounded-lg border border-white/10 bg-(--ab-base) px-1 py-2">
              <dt className="text-xs font-semibold text-[#d2d8e4]">{item.label}</dt>
              <dd className="font-bold text-(--ab-gold) tabular-nums">{item.summary}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={copy}
            className={`${btnPrimarySm} min-w-11 grow basis-48 px-2! normal-case! tracking-normal!`}
          >
            {copyLabel}
          </button>
          <Link
            to="/battle/leaderboards"
            className={`${btnSecondarySm} grow`}
          >
            Leaderboards <FontAwesomeIcon icon={faArrowRight} />
          </Link>
        </div>
      </div>
    </section>
  )
}
