import {
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { Link } from '@tanstack/react-router'
import { DailySweepBanner, useDailySweep } from './DailySweepBanner'
import { AnimatedNumber } from './AnimatedNumber'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import {
  faArrowRight,
  faBolt,
  faCheck,
  faCoins,
  faFire,
  faImage,
  faLayerGroup,
  faPalette,
} from '@fortawesome/free-solid-svg-icons'
import { msToNextReset } from '~/lib/games/dailyTz'
import type { DailyHubState, DailySweepItem, DailySweepState, HubGame } from '~/lib/games/types'

// The "more ways to play" strip that lives at the bottom of every game page -
// the old games hub, compacted into a mode switcher. Head-to-Head (endless)
// follows the four daily puzzles. Whatever page the
// strip is on, that mode shows a quiet "You're here" marker instead of a
// link to itself, so the row reads the same everywhere.

// Every mode the strip can show; `current` names the one we're on (if any).
type ModeId = 'head-to-head' | 'tier-list' | HubGame['id']

// Per-game card copy. Win/loss chip labels differ: Splashdle is
// guess-counted, Price Point is score-counted.
const GAME_CARDS: Record<
  HubGame['id'],
  {
    to: string
    name: string
    blurb: string
    icon: IconDefinition
    wonLabel: (g: HubGame) => string
    lostLabel: string
  }
> = {
  splashdle: {
    to: '/battle/splashdle',
    name: 'Splashdle',
    blurb: 'Name the skin from a sliver of its splash. Six guesses.',
    icon: faImage,
    wonLabel: (g) => `Solved ${g.guessesUsed}/${g.maxGuesses}`,
    lostLabel: 'Out of guesses',
  },
  'price-check': {
    to: '/battle/price-point',
    name: 'Price Point',
    blurb: 'Five skins. Guess what each one cost in RP.',
    icon: faCoins,
    wonLabel: (g) => `Scored ${g.score ?? 0}/${g.maxGuesses}`,
    lostLabel: 'Better luck tomorrow',
  },
  'chroma-vision': {
    to: '/battle/chroma-vision',
    name: 'Chroma Vision',
    blurb: 'Name the skin from its colors alone. Hard mode.',
    icon: faPalette,
    wonLabel: (g) => `Solved ${g.guessesUsed}/${g.maxGuesses}`,
    lostLabel: 'Out of guesses',
  },
}

// ── Shared card shell ─────────────────────────────────────────────────────
// One banner for every mode, so an endless card and a daily card line up
// structurally even though their right-hand content differs. `tone` drives
// the loudness; 'current' makes it a muted, non-link "you're here" marker.
type Tone = 'flagship' | 'fresh' | 'active' | 'done' | 'current'

const openCard = 'card-sheen-host border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] hover:-translate-y-0.5'
const cardTone: Record<Tone, string> = {
  flagship: `${openCard} battle-idle border-l-4 border-l-(--ab-gold) hover:border-(--ab-gold)/80`,
  fresh: `${openCard} battle-idle border-l-2 border-l-(--ab-gold)/70 hover:border-(--ab-gold)`,
  active: `${openCard} border-l-2 border-l-(--ab-live) hover:border-(--ab-live)`,
  current: 'border-white/10 bg-[#080f1c]/70',
  done: 'border-white/10 border-l-2 border-l-emerald-400/50 bg-[#070d18]/70 hover:border-emerald-400/50',
}

const pill = 'inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold'
const goldPill = `${pill} border-(--ab-gold)/40 bg-(--ab-gold)/10 text-(--ab-gold)`
const playPill = `${goldPill} min-h-11 transition-colors group-hover:bg-(--ab-gold)/20`

function ModeCard({
  to,
  icon,
  name,
  blurb,
  index,
  tone,
  right,
  badge,
}: {
  to: string
  icon: IconDefinition
  name: string
  blurb: string
  index: number
  tone: Tone
  right: ReactNode
  badge?: ReactNode
}) {
  const lit = tone === 'flagship' || tone === 'fresh' || tone === 'active'
  // Ember bed only on the always-open, untouched cards - the "come play me"
  // energy, kept off in-progress/done/current so the eye lands on what's open.
  const embers = tone === 'flagship' || tone === 'fresh'
  const shell = cardTone[tone]

  const body = (
    <>
      {embers && (
        // Offset the whole ember bed per card so two or three open cards don't
        // rise in lockstep - negative net delays start each mid-cycle.
        <span
          className="battle-embers"
          aria-hidden
          style={
            { '--ember-card-delay': `${0.5 + index * 1.2}s` } as CSSProperties
          }
        >
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      {lit && <span className="card-sheen" aria-hidden />}
      <div
        className={`relative z-10 flex h-12 w-12 min-w-0 shrink-0 sm:h-14 sm:w-14 items-center justify-center rounded-full border bg-(--ab-base)/70 ${
          lit ? 'border-(--ab-gold)/40' : 'border-white/15'
        }`}
      >
        <FontAwesomeIcon
          icon={icon}
          className={`h-6 ${lit ? 'text-(--ab-gold)' : 'text-(--ab-dim)'}`}
        />
        {badge}
      </div>
      <div className="relative z-10 min-w-0 flex-1">
        <h3
          className={`font-serif text-xl font-bold transition duration-150 md:text-2xl ${
            lit ? 'text-gold1 group-hover:text-gold2' : 'text-grey1'
          }`}
        >
          {name}
        </h3>
        <p className="text-sm text-grey1">{blurb}</p>
      </div>
      <div className="relative z-10 flex min-w-0 basis-full flex-wrap items-center justify-between gap-2 sm:max-w-[42%] sm:basis-auto sm:flex-col sm:items-end sm:text-right">
        {right}
      </div>
    </>
  )

  const base =
    'ab-cut-sm group relative flex min-h-11 min-w-0 flex-wrap items-center gap-3 overflow-hidden border p-4 transition duration-200 focus-visible:outline-offset-[-3px]! sm:flex-nowrap sm:gap-4 sm:p-5'

  // "You're here": no link to the page we're already on, just a dim marker.
  if (tone === 'current') {
    return (
      <div className={`${base} ${shell}`} aria-current="page">
        {body}
      </div>
    )
  }
  // exact match so the Head-to-Head card (to="/battle") isn't marked active on
  // the /battle/* daily sub-routes - only the real current card says so.
  return (
    <Link to={to} activeOptions={{ exact: true }} className={`${base} ${shell}`}>
      {body}
    </Link>
  )
}

// The marker shown on whichever card is the page you're currently on.
function HereChip() {
  return (
    <span className={`${pill} border-white/15 bg-white/5 text-(--ab-dim)`}>
      <span className="h-1.5 w-1.5 rounded-full bg-gold2" aria-hidden />
      You're here
    </span>
  )
}

// ── Head-to-Head (endless) ────────────────────────────────────────────────
// Not a daily: no streak, no countdown, never "done". Its right side carries
// social-proof volume + a persistent Play CTA instead.
function HeadToHeadCard({
  quickBattle,
  index,
  current,
}: {
  quickBattle: DailyHubState['quickBattle']
  index: number
  current: boolean
}) {
  return (
    <ModeCard
      to="/battle"
      icon={faBolt}
      name="Head-to-Head"
      blurb="Two skins, one pick. Endless."
      index={index}
      tone={current ? 'current' : 'flagship'}
      right={
        current ? (
          <HereChip />
        ) : (
          <>
            <p className="flex items-center gap-1.5 text-sm font-bold text-gold1">
              <FontAwesomeIcon icon={faBolt} className="h-3.5 text-gold2" />
              {quickBattle.communityBattles > 0
                ? `${quickBattle.communityBattles.toLocaleString('en-US')} battles & counting`
                : 'Quick, endless, no signup'}
            </p>
            <span className={playPill}>
              Play
              <FontAwesomeIcon
                icon={faArrowRight}
                className="h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
              />
            </span>
          </>
        )
      }
    />
  )
}

function TierListCard({ index, current, done }: { index: number; current: boolean; done: boolean }) {
  return (
    <ModeCard
      to="/battle/tier-drop"
      icon={faLayerGroup}
      name="Tier Drop"
      blurb="Sort a set S to D. See how the crowd ranks it."
      index={index}
      tone={current ? 'current' : done ? 'done' : 'fresh'}
      right={
        current ? (
          <HereChip />
        ) : done ? (
          <span className={`${pill} border-emerald-400/30 bg-emerald-400/10 text-emerald-300`}>
            <FontAwesomeIcon icon={faCheck} /> Ranked
          </span>
        ) : (
          <>
            <p className="flex items-center gap-1.5 text-sm font-bold text-gold1">
              <FontAwesomeIcon icon={faLayerGroup} className="h-3.5 text-gold2" />
              Champions, lines, years & more
            </p>
            <span className={playPill}>
              Play
              <FontAwesomeIcon
                icon={faArrowRight}
                className="h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
              />
            </span>
          </>
        )
      }
    />
  )
}

// The streak hook - the honest motivation line. "Keep your N-day streak alive"
// shows ONLY when the streak is truthfully alive and today isn't done yet;
// otherwise it nudges toward starting one, celebrates a secured streak, or
// states a reset plainly. Lit gold flame = something live to keep; dim flame =
// nothing on the line yet. (Freeze tokens are intentionally never mentioned -
// the mechanic isn't wired, so it can't truthfully protect a streak.)
function streakHook(
  game: HubGame,
): { lit: boolean; pulse: boolean; text: string } | null {
  const { current, best } = game.streak
  if (game.status === 'won') {
    if (current <= 0) return null
    return {
      lit: true,
      pulse: false,
      text: current === 1 ? 'Streak started!' : `${current}-day streak secured`,
    }
  }
  if (game.status === 'lost') {
    return best > 0
      ? { lit: false, pulse: false, text: `Streak reset · best was ${best}` }
      : null
  }
  // Today isn't done yet (not_started or in_progress). The at-risk streak is
  // the only state that pulses - earned urgency, never decorative.
  if (game.streakAlive && current > 0) {
    return { lit: true, pulse: true, text: `Keep your ${current}-day streak alive` }
  }
  if (best > 0)
    return { lit: false, pulse: false, text: `Start a new streak · best ${best}` }
  return { lit: false, pulse: false, text: 'Start a streak today' }
}

function StreakHook({ game }: { game: HubGame }) {
  const hook = streakHook(game)
  if (!hook) return null
  return (
    <p
      className={hook.lit ? goldPill : `${pill} border-white/10 bg-white/5 text-(--ab-dim)`}
    >
      <FontAwesomeIcon
        icon={faFire}
        className={`h-3.5 ${hook.lit ? 'text-gold2' : 'text-icon/50'} ${
          hook.pulse ? 'animate-pulse' : ''
        }`}
      />
      {hook.text}
    </p>
  )
}

// The action affordance: a loud, inviting CTA when there's a puzzle to play,
// quiet and satisfied once today is done.
function ActionChip({
  game,
  card,
}: {
  game: HubGame
  card: (typeof GAME_CARDS)[HubGame['id']]
}) {
  switch (game.status) {
    case 'won':
      return (
        <span className={goldPill}>
          <FontAwesomeIcon icon={faCheck} className="h-3" />
          {card.wonLabel(game)}
        </span>
      )
    case 'lost':
      return (
        <span className={`${pill} border-danger-border/30 bg-danger-surface/30 text-danger`}>
          {card.lostLabel} · back tomorrow
        </span>
      )
    case 'in_progress':
      return (
        <span className={`${pill} min-h-11 border-(--ab-live)/40 bg-(--ab-live)/10 text-(--ab-live) transition-colors group-hover:bg-(--ab-live)/20`}>
          Resume ·{' '}
          {game.id === 'price-check'
            ? `${game.score ?? 0} right`
            : `${game.guessesUsed}/${game.maxGuesses}`}
          <FontAwesomeIcon icon={faArrowRight} className="h-3" />
        </span>
      )
    default:
      // not_started - the loud CTA, the brightest thing on the card.
      return (
        <span className={playPill}>
          Play today's
          <FontAwesomeIcon
            icon={faArrowRight}
            className="h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
          />
        </span>
      )
  }
}

function DailyCard({
  game,
  index,
  current,
  sweepOverride,
}: {
  game: HubGame
  index: number
  current: boolean
  sweepOverride?: DailySweepItem
}) {
  const card = GAME_CARDS[game.id]
  const done = sweepOverride?.done ?? (game.status === 'won' || game.status === 'lost')
  const won = sweepOverride?.won ?? (game.status === 'won')
  const tone: Tone = current
    ? 'current'
    : done
      ? 'done'
      : !sweepOverride && game.status === 'in_progress'
        ? 'active'
        : 'fresh'
  // Unmistakable "you finished today's" mark - gold for a win, muted for a
  // loss (still done, just not a win). Hidden on the "you're here" card.
  const badge =
    done && !current ? (
      <span
        className={`absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border bg-(--ab-base) ${
          won ? 'border-(--ab-gold) text-(--ab-gold)' : 'border-white/25 text-(--ab-dim)'
        }`}
      >
        <FontAwesomeIcon icon={faCheck} className="h-3" />
      </span>
    ) : null
  return (
    <ModeCard
      to={card.to}
      icon={card.icon}
      name={card.name}
      blurb={card.blurb}
      index={index}
      tone={tone}
      badge={badge}
      right={
        current ? (
          <HereChip />
        ) : sweepOverride ? (
          <span className={done ? goldPill : playPill}>
            {done ? sweepOverride.summary : "Play today's"}
          </span>
        ) : (
          <>
            <StreakHook game={game} />
            <ActionChip game={game} card={card} />
          </>
        )
      }
    />
  )
}

// Two-digit, zero-padded animated unit (Motion+ AnimateNumber rolls each digit
// on change). format keeps it to "07" rather than "7".
function Unit({ value }: { value: number }) {
  return (
    <AnimatedNumber
      value={value}
      format={{ minimumIntegerDigits: 2 }}
      className="inline-flex h-[1.15em] items-center overflow-hidden leading-none tabular-nums"
    />
  )
}

// Client-only + SSR-safe: a static placeholder until mounted (so the server and
// first client paint match), then ticks every second. AnimateNumber is a
// client-only Motion+ component, so it never renders during SSR. The reset is
// midnight US Central (matches puzzleDay on the server).
function Countdown() {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (now === null) {
    return <span className="tabular-nums text-gold1">--:--:--</span>
  }
  const total = Math.floor(Math.max(0, msToNextReset(now)) / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return (
    <span className="inline-flex h-[1.15em] items-center overflow-hidden leading-none tabular-nums text-gold1">
      <Unit value={h} />
      <span className="text-gold2">:</span>
      <Unit value={m} />
      <span className="text-gold2">:</span>
      <Unit value={s} />
    </span>
  )
}

export default function TodayStrip({
  hub,
  current,
  sweep: parentSweep,
}: {
  hub: DailyHubState
  current?: ModeId
  sweep?: DailySweepState | null
}) {
  const localSweep = useDailySweep(hub.dailySweep, parentSweep === undefined)
  const sweep = (parentSweep === undefined ? localSweep : parentSweep) ?? hub.dailySweep
  const { completed: done, total, items } = sweep
  const tierDone = items.some((item) => item.id === 'tier-drop' && item.done)
  // Preserve the loader's streaks and resume details unless the day or result changed.
  const sweepOverride = (game: HubGame) => {
    const item = items.find((item) => item.id === game.id)
    if (!item || sweep.date < hub.date) return undefined
    const won = game.status === 'won'
    const done = won || game.status === 'lost'
    return sweep.date > hub.date || item.done !== done || item.won !== won ? item : undefined
  }
  // Active dailies first (resume what you started, then fresh ones); finished
  // ones fall to the bottom. Array.sort is stable, so each group keeps order.
  const rank = (game: HubGame) => {
    const item = sweepOverride(game)
    if (item) return item.done ? 2 : 1
    return game.status === 'in_progress' ? 0 : game.status === 'not_started' ? 1 : 2
  }
  const orderedGames = [...hub.games].sort((a, b) => rank(a) - rank(b))

  return (
    <section className="mt-16">
      {sweep.allDone && (
        <div className="mb-6">
          <DailySweepBanner sweep={sweep} variant="compact" />
        </div>
      )}
      <h2 className="mb-6 font-serif text-2xl font-bold text-gold2">
        More ways to play
      </h2>

      {/* Daily puzzles lead — they're time-bound (do them before the reset). */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-xs font-semibold uppercase tracking-[0.25em] text-gold2/80">
          Daily puzzles
        </h3>
        <p className="flex items-center gap-2 text-sm font-bold text-grey1">
          {done > 0 && (
            <>
              <span className={done === total ? 'text-gold1' : undefined}>
                {done === total ? `All ${total} done` : `${done}/${total} done`}
              </span>
              <span aria-hidden className="text-icon/40">
                ·
              </span>
            </>
          )}
          <span>Reset in</span>
          <Countdown />
        </p>
      </div>
      <div className="stagger mb-8 flex flex-col gap-3">
        {orderedGames.map((g, i) => (
          <DailyCard key={g.id} game={g} index={i} current={current === g.id} sweepOverride={sweepOverride(g)} />
        ))}
        <TierListCard index={orderedGames.length} current={current === 'tier-list'} done={tierDone} />
      </div>

      {/* Endless battles below — always open, no clock. */}
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-gold2/80">
        Battles · endless
      </h3>
      <div className="stagger flex flex-col gap-3">
        <HeadToHeadCard
          quickBattle={hub.quickBattle}
          index={0}
          current={current === 'head-to-head'}
        />
      </div>
    </section>
  )
}
