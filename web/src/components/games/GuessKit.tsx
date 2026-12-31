// Shared machinery for the guess-the-skin dailies (Splashdle, Chroma
// Vision): the autocomplete combobox, the fixed Wordle-style board, the
// guess squares, the image viewport, and the result panel. Both games keep
// their own engines and copy - this is the presentation they have in common.

import { Link } from '@tanstack/react-router'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCircleNotch,
  faFire,
  faMagnifyingGlass,
  faShareNodes,
  faShuffle,
  faUsers,
} from '@fortawesome/free-solid-svg-icons'
import { DailySweepBanner } from './DailySweepBanner'
import { dailyCta, dailySecondary } from './GameBreadcrumb'
import { toast } from '~/components/Toaster'
import { msToNextReset } from '~/lib/games/dailyTz'
import { shareOrCopy } from '~/lib/games/settle'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { skinSlug } from '~/lib/games/slug'
import { createSearcher, norm } from '~/lib/search'
import type {
  DailySweepState,
  GuessOption,
  SplashdleAnswer,
  SplashdleGuess,
  SplashdleState,
  StreakInfo,
} from '~/lib/games/types'

// ─── image viewport ─────────────────────────────────────────────────────────

// Only bleed the current clue into the background, never the full answer.
export function DailyStage({
  image,
  children,
}: {
  image: string
  children: ReactNode
}) {
  // Inline clues are already local. Don't send their data URLs to the proxy
  // or repeat them in a data-raw attribute in the SSR response.
  const splash = image.startsWith('https://') ? image : undefined
  return (
    <div className="relative isolate w-full">
      <img
        key={splash}
        src={splash ? skinThumb(splash, 96, 65) : image}
        data-raw={splash}
        onError={fallbackToRaw}
        loading="lazy"
        decoding="async"
        alt=""
        aria-hidden
        className="ab-aura absolute inset-0 -z-10 size-full object-cover"
      />
      <figure className="relative aspect-video overflow-hidden rounded-md border border-white/12 bg-[#0a1220] after:pointer-events-none after:absolute after:inset-0 after:shadow-[inset_0_0_20px_var(--color-hextech-black)]">
        {children}
      </figure>
    </div>
  )
}

// An image that stays invisible until it has actually decoded, then plays
// its entrance. Without the gate, the animation runs against an empty box
// (worst on the final reveal, which is a network fetch) and reads as flash.
function LoadedSplash({
  src,
  anim,
  alt,
}: {
  src: string
  anim: string
  alt: string
}) {
  // Data-URL images are already in memory - render immediately (this also
  // keeps the server-rendered first paint visible before hydration). Only
  // network images (the final reveal) wait for decode.
  const [loaded, setLoaded] = useState(() => src.startsWith('data:'))
  return (
    <img
      src={src}
      alt={alt}
      ref={(el) => {
        if (el?.complete) setLoaded(true)
      }}
      onLoad={() => setLoaded(true)}
      className={`relative h-full w-full object-cover ${loaded ? anim : 'opacity-0'}`}
    />
  )
}

// The previous image stays mounted beneath the incoming one, so each level
// step is a crossfade - never a blink through the dark figure background.
export function GuessViewport({
  image,
  levelKey,
  playing,
  shake,
  soft,
  caption,
  playingAlt,
  answerName,
}: {
  image: string
  // Changes per reveal step so the incoming layer remounts and animates.
  levelKey: string
  playing: boolean
  shake: boolean
  // True while showing the image that was already current at page load:
  // it's part of the page's first paint, so it gets a plain fade instead
  // of a zoom/reveal entrance.
  soft: boolean
  caption: string | null
  playingAlt: string
  answerName?: string
}) {
  const [pair, setPair] = useState({
    current: image,
    prev: null as string | null,
  })
  // Derived-state pattern: track image changes during render so the old
  // layer is already in place the moment the new one mounts.
  if (image !== pair.current) {
    setPair({ current: image, prev: pair.current })
  }
  const anim = soft
    ? 'animate-fade-in'
    : playing
      ? 'animate-zoom-step'
      : 'animate-reveal-splash'
  return (
    <div className={shake ? 'animate-shake' : undefined}>
      <DailyStage image={pair.current}>
        {pair.prev && (
          <img
            src={pair.prev}
            alt=""
            aria-hidden
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <LoadedSplash
          key={levelKey}
          src={pair.current}
          anim={anim}
          alt={playing ? playingAlt : `${answerName} splash art`}
        />
        {playing && caption && (
          <figcaption className="absolute right-3 bottom-3 rounded-full border border-white/12 bg-[#060b14]/85 px-3 py-1 text-xs font-bold uppercase tracking-widest text-[#f3e6c8]">
            {caption}
          </figcaption>
        )}
      </DailyStage>
    </div>
  )
}

const pipTone = {
  exact: 'bg-(--ab-gold) shadow-glow-sm',
  champion: 'bg-gold2',
  line: 'bg-blue2',
  close: 'bg-blue2',
  miss: 'bg-danger-border',
  current: 'border border-(--ab-gold) bg-gold2/30 shadow-glow-sm motion-safe:animate-pulse',
  unused: 'border border-icon/30 bg-hextech-black/60',
}

export function DailyPips({
  results,
  total,
  playing,
}: {
  results: (keyof typeof pipTone)[]
  total: number
  playing: boolean
}) {
  const pips = Array.from({ length: total }, (_, i) =>
    results[i] ?? (playing && i === results.length ? 'current' : 'unused'),
  )
  return (
    <span role="img" aria-label={pips.join(', ')} className="inline-flex gap-1">
      {pips.map((tone, i) => (
        <span key={i} className={`h-2 w-4 skew-x-[-18deg] transition-colors sm:w-5 ${pipTone[tone]}`} />
      ))}
    </span>
  )
}

function guessTone(g: SplashdleGuess): keyof typeof pipTone {
  if (g.correct) return 'exact'
  if (g.championMatch) return 'champion'
  if (g.lineMatch) return 'line'
  return 'miss'
}

export function GuessHeader({
  title,
  eyebrow,
  state,
}: {
  title: string
  eyebrow: string
  state: SplashdleState
}) {
  const playing = state.status === 'in_progress'
  return (
    <header className="animate-fade-up mb-5">
      <p className="mb-2 text-sm font-semibold uppercase tracking-[0.25em] text-gold2">
        {eyebrow}
      </p>
      <h1 className="ab-page-title">{title}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="font-bold text-gold1">Puzzle #{state.puzzleNumber}</span>
        <DailyPips results={state.guesses.map(guessTone)} total={state.maxGuesses} playing={playing} />
        {playing && (
          <span className="text-grey1">Guess {state.guesses.length + 1} of {state.maxGuesses}</span>
        )}
        {state.streak.current > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-(--ab-gold)/40 bg-(--ab-gold)/10 px-3 py-1 font-bold text-(--ab-gold)">
            <FontAwesomeIcon icon={faFire} className="h-3.5" />
            {state.streak.current}-day streak
          </span>
        )}
      </div>
    </header>
  )
}

// ─── autocomplete guess input ───────────────────────────────────────────────

// Gold-tint the words of a suggestion that the query matched, so the list
// shows WHY each result is there.
function HighlightedName({ name, query }: { name: string; query: string }) {
  const tokens = norm(query).split(' ').filter(Boolean)
  if (tokens.length === 0) return <>{name}</>
  return (
    <>
      {name.split(/(\s+)/).map((part, i) => {
        const collapsed = norm(part).replace(/\s+/g, '')
        const hit = collapsed && tokens.some((t) => collapsed.startsWith(t))
        return hit ? (
          <span key={i} className="text-gold2">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      })}
    </>
  )
}

const finePointer = () =>
  typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches

export function GuessInput({
  options,
  disabled,
  submitting,
  guessed,
  onSubmit,
}: {
  options: GuessOption[]
  disabled: boolean
  submitting: boolean
  guessed: Set<string>
  onSubmit: (opt: GuessOption) => void
}) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<GuessOption | null>(null)
  const [highlight, setHighlight] = useState(0)
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listboxId = useId()
  const optionId = (index: number) => `${listboxId}-option-${index}`

  const searcher = useMemo(
    () =>
      createSearcher(options, {
        keys: [
          { name: 'name', weight: 0.7 },
          { name: 'championName', weight: 0.3 },
          // Index skin lines so you can find a skin by its theme ("Bewitching").
          { name: 'sets', weight: 0.3 },
        ],
        prefixFirst: true,
        // The dropdown scrolls, so the cap is about findability, not screen
        // space: it must clear the largest champion roster (23) and skin line
        // (36) or a guessable skin gets cut from the list. 50 covers both.
        limit: 50,
        minLength: 2,
      }),
    [options],
  )
  const matches = useMemo(() => searcher.search(query), [searcher, query])
  const expanded = open && matches.length > 0
  // The options list loads in the background after first paint; until it
  // arrives, typing shows a loading row - never a false "no skins match".
  const listLoading = options.length === 0
  const typed = open && !selected && norm(query).length >= 2
  const noMatch = typed && !listLoading && matches.length === 0

  // Keep the keyboard flow unbroken: focus on mount and re-focus the moment
  // a submission settles (mouse-only on touch devices - popping the soft
  // keyboard over the splash would hide the new image).
  useEffect(() => {
    if (finePointer()) inputRef.current?.focus({ preventScroll: true })
  }, [])
  const wasDisabled = useRef(disabled)
  useEffect(() => {
    if (wasDisabled.current && !disabled && finePointer()) {
      inputRef.current?.focus()
    }
    wasDisabled.current = disabled
  }, [disabled])

  const pick = (o: GuessOption) => {
    setSelected(o)
    setHighlight(0)
    setQuery(o.name)
    setOpen(false)
  }

  const submit = () => {
    if (disabled) return
    if (!query.trim()) return
    // An exact typed name can go straight through. Never spend an attempt
    // on an ambiguous search without confirming a skin first.
    const exact = matches.filter((o) => o.name.toLowerCase() === query.trim().toLowerCase())
    const choice = selected ?? (exact.length === 1 ? exact[0] : null)
    if (!choice) {
      inputRef.current?.focus({ preventScroll: true })
      setOpen(true)
      if (matches[highlight]) pick(matches[highlight])
      else if (!listLoading) toast('Choose a skin from the list.', 'error')
      return
    }
    if (guessed.has(choice.skinId)) {
      toast('You already guessed that skin.', 'error')
      return
    }
    onSubmit(choice)
    setQuery('')
    setSelected(null)
    setOpen(false)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (expanded) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        const next = (highlight + step + matches.length) % matches.length
        setHighlight(next)
        document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' })
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        pick(matches[highlight])
        return
      }
      if (e.key === 'Escape') {
        setOpen(false)
        return
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      submit()
    }
  }

  return (
    <div className="relative z-10 flex flex-col gap-3 sm:flex-row">
      <div className="relative min-w-0 flex-1">
        <FontAwesomeIcon
          icon={faMagnifyingGlass}
          className="pointer-events-none absolute left-4 top-1/2 h-4 -translate-y-1/2 text-gold2"
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={listboxId}
          aria-activedescendant={open && matches[highlight] ? optionId(highlight) : undefined}
          aria-autocomplete="list"
          aria-label="Guess the skin"
          placeholder="Start typing a skin name…"
          disabled={disabled}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setSelected(null)
            setHighlight(0)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className="h-12 min-h-11 w-full rounded-md border border-white/15 bg-[#0b1322] pl-11 pr-4 text-base text-white placeholder:text-(--ab-dim) transition-colors hover:border-white/25 focus:border-[#d6b66f]/70 focus-visible:ring-2 focus-visible:ring-[#d6b66f]/20 focus-visible:outline-none! disabled:cursor-not-allowed disabled:opacity-40"
        />
        <ul
          id={listboxId}
          hidden={!expanded}
          role="listbox"
          className="animate-pop absolute z-20 mt-1.5 max-h-96 w-full overflow-y-auto overscroll-contain rounded-md border border-white/12 bg-[#0b1322] shadow-2xl"
        >
          {expanded &&
            matches.map((o, i) => {
              const used = guessed.has(o.skinId)
              return (
                <li
                  key={o.skinId}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === highlight}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    if (!used) pick(o)
                  }}
                  onMouseEnter={() => setHighlight(i)}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 border-l-2 py-2 pr-3 pl-2.5 transition-colors duration-75 ${
                    i === highlight ? 'border-(--ab-gold) bg-(--ab-gold)/15' : 'border-transparent'
                  } ${used ? 'cursor-not-allowed *:opacity-40' : ''}`}
                >
                  <img
                    src={o.tileUrl}
                    loading="lazy"
                    alt=""
                    className="size-10 shrink-0 rounded border border-white/10 object-cover object-center"
                  />
                  <span className="min-w-0 truncate font-bold text-gold1">
                    <HighlightedName name={o.name} query={query} />
                  </span>
                  <span className="ml-auto shrink-0 text-sm text-grey1">
                    {used ? 'guessed' : o.championName}
                  </span>
                </li>
              )
            })}
          <li
            aria-hidden
            className="hidden border-t border-icon/20 px-3 py-1.5 text-[11px] uppercase tracking-widest text-grey1 sm:block"
          >
            ↑↓ navigate · Enter select · Enter again to guess
          </li>
        </ul>
        {typed && listLoading && (
          <div className="animate-pop absolute z-20 mt-1.5 w-full rounded-md border border-white/12 bg-[#0b1322] px-4 py-3 text-sm text-(--ab-dim) shadow-2xl [overflow-wrap:anywhere]">
            Loading the skin list…
          </div>
        )}
        {noMatch && (
          <div className="animate-pop absolute z-20 mt-1.5 w-full rounded-md border border-white/12 bg-[#0b1322] px-4 py-3 text-sm text-(--ab-dim) shadow-2xl [overflow-wrap:anywhere]">
            No skins match "{query.trim()}". Try the champion's name.
          </div>
        )}
      </div>
      <button
        onClick={submit}
        disabled={disabled || !query.trim()}
        className="inline-flex h-12 min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md bg-(--ab-gold) px-5 text-sm font-extrabold uppercase tracking-wider text-(--ab-base) transition-colors enabled:hover:bg-[#e4c784] disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/40 sm:w-32"
      >
        {submitting && (
          <FontAwesomeIcon icon={faCircleNotch} className="h-4 animate-spin" />
        )}
        Guess
      </button>
    </div>
  )
}

// ─── guess board ────────────────────────────────────────────────────────────

// All slots are always rendered (Wordle-style), chronological top-down.
// Fixed board = fixed page height: the footer never moves during a game.
// Each slot's CONTENT is keyed, so empty → pending → verdict transitions
// animate while the rows themselves stay perfectly still.
// A neutral bonus-stat chip: how many OTHER players made the same guess
// (`others` excludes you). Deliberately understated - it's a popularity stat,
// not a reward, so a wrong-but-lonely guess gets a plain "just you", never a
// gold star. `what` is the verb phrase for the tooltip ("guessed X"). Shared by
// the puzzle boards (Splashdle/Chroma/Price Point).
export function ConsensusStat({
  others,
  what,
}: {
  others: number
  what: string
}) {
  const title =
    others <= 0
      ? `Only you ${what} today`
      : `${others.toLocaleString('en-US')} other ${
          others === 1 ? 'player' : 'players'
        } ${what} today`
  return (
    <span
      title={title}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-xs font-semibold text-(--ab-dim)"
    >
      <FontAwesomeIcon icon={faUsers} className="h-2.5 text-grey1/70" />
      {others <= 0 ? 'just you' : others.toLocaleString('en-US')}
    </span>
  )
}

export function GuessBoard({
  guesses,
  pending,
  maxGuesses,
  animateFrom = 0,
  counts,
}: {
  guesses: SplashdleGuess[]
  pending?: GuessOption | null
  maxGuesses: number
  // Slots below this index were already filled when the page loaded - they
  // replace a skeleton, so they render settled instead of replaying their
  // entrance over the loading state.
  animateFrom?: number
  // skinId -> total players (incl. you) who guessed it today; drives the
  // "N others also guessed this" caption.
  counts?: Record<string, number>
}) {
  const solved = guesses.some((guess) => guess.correct)
  return (
    <ol className="flex flex-col gap-2">
      {Array.from({ length: maxGuesses }, (_, i) => {
        const g = guesses[i]
        const isPending = !g && pending && i === guesses.length
        const animate = i >= animateFrom
        return (
          <li
            key={i}
            className={`flex h-14 items-center gap-3 rounded-md border bg-[#0a1220] px-3 transition-colors duration-300 ${
              i === guesses.length && !solved ? 'border-[#d6b66f]/45' : 'border-white/10'
            }`}
          >
            {g ? (
              <div
                key={`guess-${g.skinId}`}
                className={`flex min-w-0 flex-1 items-center gap-3 ${animate ? 'animate-fade-in' : ''}`}
              >
                <span
                  className={`size-2.5 shrink-0 rotate-45 ${pipTone[guessTone(g)]} ${animate && i === guesses.length - 1 ? 'animate-tile-pop' : ''}`}
                />
                <span className="flex min-w-0 flex-1 flex-col items-start sm:flex-row sm:items-center sm:gap-3">
                  <span className="max-w-full min-w-0 truncate font-bold text-gold1 sm:flex-1" title={g.name}>
                    {g.name}
                  </span>
                  {g.correct || g.championMatch || g.lineMatch ? (
                    <span className={`max-w-full truncate rounded-full border px-2 text-xs font-bold sm:max-w-[50%] sm:py-1 ${
                      g.correct || g.championMatch
                        ? 'border-(--ab-gold)/30 bg-(--ab-gold)/10 text-(--ab-gold)'
                        : 'border-blue2/40 bg-blue5/50 text-blue2'
                    }`}>
                      {g.correct ? 'Correct' : g.championMatch ? 'Right champion' : `Same skin line${g.lineName ? ': ' + g.lineName : ''}`}
                    </span>
                  ) : (
                    <span className="hidden text-sm text-grey1 sm:inline">{g.championName}</span>
                  )}
                </span>
                <span className="ml-auto flex shrink-0 items-center">
                  {counts && counts[g.skinId] != null && (
                    <ConsensusStat
                      others={counts[g.skinId] - 1}
                      what={`guessed ${g.name}`}
                    />
                  )}
                </span>
              </div>
            ) : isPending ? (
              <div
                key="pending"
                className="animate-fade-in flex min-w-0 flex-1 items-center gap-3"
              >
                <span className="skeleton h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 truncate font-bold text-grey1">
                  {pending.name}
                </span>
                <span className="ml-auto shrink-0 text-sm text-grey1">
                  {pending.championName}
                </span>
              </div>
            ) : (
              <>
                <span className="size-2.5 shrink-0 rotate-45 border border-(--ab-gold)/50 bg-[#0a1322]" />
                <span className="text-sm font-bold text-grey1">
                  Guess {i + 1}
                </span>
              </>
            )}
          </li>
        )
      })}
    </ol>
  )
}

// ─── result panel ───────────────────────────────────────────────────────────

function nextPuzzleCountdown(): string {
  const mins = Math.max(0, Math.floor(msToNextReset(Date.now()) / 60_000))
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

export function ResultPanel({
  status,
  guesses,
  maxGuesses,
  streak,
  answer,
  shareText,
  animate,
  gameName,
  sweep,
  currentId,
  sharePath,
}: {
  status: 'won' | 'lost'
  guesses: SplashdleGuess[]
  maxGuesses: number
  streak: StreakInfo
  answer: SplashdleAnswer
  shareText?: string
  // False when the page loaded already-finished: the panel replaces a
  // skeleton, so the celebratory cascade only plays for a live win.
  animate: boolean
  gameName: string // "Splashdle" | "Chroma Vision" - used in the countdown
  sweep: DailySweepState | null
  currentId: 'splashdle' | 'chroma-vision'
  // The puzzle's own page, which the share links to (with attribution) so
  // the pasted link unfurls as that puzzle's card.
  sharePath: string
}) {
  const posthog = usePostHog()
  const [countdown, setCountdown] = useState(nextPuzzleCountdown)

  useEffect(() => {
    const t = setInterval(() => setCountdown(nextPuzzleCountdown()), 30_000)
    return () => clearInterval(t)
  }, [])

  const share = async () => {
    if (!shareText) return
    try {
      const medium = await shareOrCopy({
        title: `${gameName} · SkinBattle`,
        text: shareText,
        path: sharePath,
      })
      if (!medium) return
      if (medium === 'copy') toast('Result copied. Go flex it!')
      posthog?.capture('game_result_shared', {
        game_name: gameName,
        outcome: status,
        guesses_used: guesses.length,
        max_guesses: maxGuesses,
        streak: streak.current,
        method: medium,
      })
    } catch {
      toast("Couldn't share the result.", 'error')
    }
  }

  const won = status === 'won'

  return (
    <div className={`flex flex-col gap-4 rounded-md border border-white/10 bg-[#0a1220] p-4 sm:p-6 ${animate ? 'stagger' : ''}`}>
      <div>
        <p className="mb-1 text-sm font-semibold uppercase tracking-[0.3em] text-gold2">
          {won ? `Solved in ${guesses.length}/${maxGuesses}` : 'Out of guesses'}
        </p>
        <h2 className="font-sans text-2xl font-bold text-white md:text-3xl">
          <Link
            to="/skins/$slug"
            params={{ slug: skinSlug(answer.name, answer.skinId) }}
            className="inline-flex min-h-11 min-w-11 max-w-full items-center [overflow-wrap:anywhere] transition duration-150 hover:text-gold2"
            title="View this skin's page"
          >
            {answer.name}
          </Link>
        </h2>
        <p className="text-grey1">{answer.championName}</p>
      </div>

      {streak.best > 1 && (
        <span className="text-sm text-grey1">Best streak: {streak.best} days</span>
      )}
      <DailySweepBanner sweep={sweep} variant="full" currentId={currentId} />
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={share} className={dailyCta}>
          <FontAwesomeIcon icon={faShareNodes} className="h-4" />
          Share result
        </button>
        {/* The daily → battle handoff: the player just named one of this
            champion's skins, so the battle it leads to is that champion's
            wardrobe, not two skins from anywhere. */}
        <Link
          to="/battle"
          search={{ champion: answer.championId.toLowerCase() }}
          onClick={() =>
            posthog?.capture('settle_cta_clicked', {
              page_type: 'daily-puzzle',
              champion: answer.championId.toLowerCase(),
              ranking_state: null,
              cta: 'battle',
            })
          }
          className={dailySecondary}
        >
          <FontAwesomeIcon icon={faShuffle} className="h-4" />
          Battle {answer.championName} skins
        </Link>
        {/* Time-derived, so the server-rendered text can lag the client's
            by a minute - not worth a hydration warning. */}
        {!sweep?.allDone && (
          <span className="text-sm text-grey1" suppressHydrationWarning>
            Next {gameName} in {countdown}
          </span>
        )}
      </div>
    </div>
  )
}
