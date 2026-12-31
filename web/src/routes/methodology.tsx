import { createFileRoute, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowRight,
  faFlaskVial,
  faShuffle,
} from '@fortawesome/free-solid-svg-icons'
import ErrorState from '~/components/ErrorState'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { fetchMethodology } from '~/lib/games/serverFns'
import {
  answerBlock,
  MAX_CONFIDENT_UNCERTAINTY,
  MIN_CONFIDENT_BATTLES,
  MIN_CONFIDENT_VOTERS,
  VOTER_SKIN_CAP,
  weightedBattlesFor,
} from '~/lib/games/answer'
import { MIN_INDEXABLE_BATTLES, MIN_INDEXABLE_RATED } from '~/lib/games/seo'
import { btnPrimarySm, btnSecondarySm } from '~/lib/ui'

// The provenance page: what the ratings are built from, how they are computed,
// and how much confidence each number has earned. Two audiences share it - a
// player asking "how does this work" and an answer engine deciding whether the
// site is quotable - so it is plain language first, with the constants named.
//
// Every number in this copy mirrors a constant in lib/games/server/ratings.ts,
// lib/games/seo.ts or lib/games/answer.ts. If a constant moves, this copy moves
// with it. The live figures come from the loader, never from memory.

const DESCRIPTION =
  'How SkinBattle ranks League of Legends skins: community votes from head-to-head battles and Tier Drop boards, a Bradley-Terry refit over the full match log, and a published uncertainty band on every rating.'

export const Route = createFileRoute('/methodology')({
  loader: () => fetchMethodology(),
  head: () => ({
    meta: [
      { title: 'Methodology | SkinBattle' },
      { name: 'description', content: DESCRIPTION },
      ...ogMeta({
        title: 'Methodology | SkinBattle',
        description: DESCRIPTION,
        card: 'games',
        path: '/methodology',
      }),
    ],
    links: [canonicalLink('/methodology')],
  }),
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load the methodology" message={error.message} />
  ),
  component: MethodologyPage,
})

// ─── building blocks ────────────────────────────────────────────────────────

const n = (v: number): string => Math.round(v).toLocaleString('en-US')

// ISO day, not a locale string: this renders on the server and hydrates on the
// client, and it is also the form a crawler can parse without guessing. Null
// on a database that has never been synced or refit - callers drop the clause
// rather than printing a placeholder into a sentence.
const day = (iso: string | null): string | null =>
  iso && !Number.isNaN(Date.parse(iso))
    ? new Date(iso).toISOString().slice(0, 10)
    : null

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="animate-fade-up mt-12">
      <h2 className="mb-3 font-serif text-2xl font-bold text-(--ab-gold)">
        {title}
      </h2>
      <div className="space-y-4 leading-relaxed text-(--ab-dim) [&_b]:text-gold1 [&_b]:font-semibold">
        {children}
      </div>
    </section>
  )
}

function ExampleRow({
  name,
  before,
  delta,
  after,
  note,
}: {
  name: string
  before: string
  delta: string
  after: string
  note: string
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 ab-cut-sm border border-white/10 bg-[#0a1322] p-4 tabular-nums">
      <p className="w-full font-serif font-bold text-gold1 sm:w-44">{name}</p>
      <p className="text-sm text-(--ab-dim)">
        {before} <FontAwesomeIcon icon={faArrowRight} className="mx-1 h-3" />{' '}
        <b className="font-semibold text-gold1">{after}</b>{' '}
        <span className="font-bold text-(--ab-live)">({delta})</span>
      </p>
      <p className="w-full text-xs text-(--ab-dim)">{note}</p>
    </div>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] flex flex-col justify-center px-2 py-4 text-center sm:p-5">
      <p className="text-xl font-extrabold tabular-nums text-(--ab-gold) [text-shadow:0_0_14px_#ffbd4a55] sm:text-2xl">
        {value}
      </p>
      <p className="mt-1 text-xs font-bold uppercase tracking-wider text-(--ab-dim)">
        {label}
      </p>
    </div>
  )
}

// One worked answer block, rendered by the real helper so this page cannot
// drift from what the rest of the site actually says.
function AnswerSample({
  caption,
  scope,
  leader,
  rated,
  total,
}: {
  caption: string
  scope: string
  leader: {
    name: string
    rating: number
    uncertainty: number
    battles: number
    voters: { members: number; guests: number }
  } | null
  rated: number
  total: number
}) {
  const block = answerBlock({ scope, leader, rated, total })
  const tone =
    block.confidence === 'confident'
      ? 'text-gold1'
      : block.confidence === 'provisional'
        ? 'text-(--ab-live)'
        : 'text-(--ab-dim)'
  return (
    <div className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-4 tabular-nums">
      <p className="text-xs font-bold uppercase tracking-wide text-(--ab-dim)">
        {caption} · <span className={tone}>{block.confidence}</span>
      </p>
      <p className="mt-2 text-slate-100">{block.answer}</p>
      <p className="mt-1 text-sm text-(--ab-dim)">{block.basis}</p>
    </div>
  )
}

// ─── page ───────────────────────────────────────────────────────────────────

function MethodologyPage() {
  const s = Route.useLoaderData()
  const confidentWeighted = weightedBattlesFor(MAX_CONFIDENT_UNCERTAINTY)
  // A fresh database (local dev, a new staging box) has no votes at all. The
  // page still has to read like prose, so the figures drop out rather than
  // rendering "0 of the 0 rated skins".
  const rebuilt = day(s.refitAt)
  const hasRatings = s.ratedSkins > 0

  return (
    <div className="container mx-auto max-w-3xl px-4 pt-24 pb-16 sm:px-6 md:pt-28">
      <header className="animate-fade-up mb-8 max-w-3xl">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-(--ab-gold) sm:text-sm sm:tracking-[0.28em]">
          Methodology
        </p>
        <h1 className="ab-page-title">How the rankings work</h1>
        <p className="mt-3 text-(--ab-dim) sm:text-lg">
          Every skin starts at 1500. Every battle moves two numbers. This page
          is the full accounting: where the data comes from, how it is computed,
          and how much confidence it has earned.
        </p>
      </header>

      <section className="animate-fade-up mt-8 ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] border-l-2 border-l-(--ab-live) p-5 leading-relaxed tabular-nums sm:p-6">
        <p className="text-(--ab-dim)">
          SkinBattle ranks League of Legends skins from{' '}
          <b className="font-semibold text-gold1">votes cast by its visitors</b>
          . There is no editorial list, no critic score, and no paid placement.
          {rebuilt ? ` As of the last rating rebuild (${rebuilt}), the` : ' The'}{' '}
          rankings rest on{' '}
          <b className="font-semibold text-gold1">
            {n(s.battleEvents)} recorded votes
          </b>{' '}
          covering {n(s.ratedSkins)} of the {n(s.catalogSkins)} skins in the
          catalog.
        </p>
        {hasRatings && (
          <p className="mt-3 text-sm text-(--ab-dim)">
            That is a median of{' '}
            <b className="font-semibold text-gold1">
              {n(s.medianBattles)} battles per rated skin
            </b>
            . It is not a lot, and the rest of this page is mostly about being
            straight with you about what that does and does not support.
          </p>
        )}
      </section>

      <div className="animate-fade-up mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Figure label="Skins in catalog" value={n(s.catalogSkins)} />
        <Figure label="With battle data" value={n(s.ratedSkins)} />
        <Figure label="Votes recorded" value={n(s.battleEvents)} />
        <Figure
          label={`Inside the ± ${MAX_CONFIDENT_UNCERTAINTY} band`}
          value={n(s.confidentSkins)}
        />
      </div>

      <Section title="Where the data comes from">
        <p>
          <b>The catalog</b> — every skin, its splash art, champion, release
          date, price and skin line — comes from Riot's own public data, synced
          automatically{day(s.catalogSyncedAt) ? ` (last sync ${day(s.catalogSyncedAt)})` : ''}{' '}
          and topped up from a committed facts snapshot
          {day(s.factsSnapshotAt) ? ` dated ${day(s.factsSnapshotAt)}` : ''}.
          SkinBattle does not hand-edit skin facts.
        </p>
        <p>
          <b>The opinions</b> come from exactly two places, and nothing else:
        </p>
        <p>
          <b>Head-to-Head.</b> Two skins, you pick one. One pick is one
          comparison between those two skins.
        </p>
        <p>
          <b>Tier Drop.</b> You sort a champion's skins into S through D. Every
          skin in a higher tier is read as beating every skin in a lower one;
          same-tier skins are a tie and contribute nothing. Because all of those
          comparisons come from one person in one sitting they are correlated,
          not independent, so a whole board is capped at about{' '}
          <b>8 effective comparisons</b> and any single skin on it at{' '}
          <b>3</b>. Ranking twelve skins does not count as sixty-six opinions.
        </p>
        <p>
          <b>Battle counts.</b> On a skin or ranking page we count each
          head-to-head appearance and each placement on a submitted Tier Drop
          board for that skin. The arena’s “battles cast” counter counts
          head-to-head picks across the entire catalog.
        </p>
        <p>
          There are no star ratings and no bans. If you see a number on this
          site, it came from someone choosing one skin over another.
        </p>
      </Section>

      <Section title="Placements, basically">
        <p>
          Every skin starts at <b>1500</b>, with a wide uncertainty band of{' '}
          <b>± 350</b>. Think of a fresh account in ranked: the system has no
          idea how good it is yet, so placement games swing hard. A skin's first
          battles work exactly like that.
        </p>
        <p>
          As evidence piles up the band tightens, down to a floor of{' '}
          <b>± 60</b>. That ± is printed next to ratings across the site and it
          means what it says: a skin at 1480 ± 90 could plausibly sit anywhere
          in that range.
        </p>
      </Section>

      <Section title="Every battle moves both skins">
        <p>
          When you pick a winner, the winner takes rating points and the loser
          pays them. How many depends on two things:
        </p>
        <p>
          <b>How surprising the result is.</b> A favorite beating an underdog
          tells us almost nothing, so the numbers barely move. An upset is real
          information, and the system pays for it accordingly.
        </p>
        <p>
          <b>How narrow the uncertainty band is.</b> A brand-new skin can swing by up to{' '}
          <b>64 points</b> in a single battle. A heavily-battled one barely
          twitches, around <b>16</b>. Fresh skins find their level fast;
          established ones do not get knocked around by one weird Tuesday. (Your
          own private ratings, the ones behind your Mirror, use a flat{' '}
          <b>K of 48</b> instead — you see each skin a handful of times, so they
          need to converge faster.)
        </p>
      </Section>

      <section className="animate-fade-up mt-12 ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] border-l-2 border-l-(--ab-live) p-5 leading-relaxed tabular-nums sm:p-6">
        <h2 className="font-serif text-2xl font-bold text-(--ab-live)">
          A worked example: the upset
        </h2>
        <p className="mt-2 text-(--ab-dim)">
          Elementalist Lux sits at 1620, with a narrow band
          (± 70). Pool Party Graves just hit the arena at 1430, still wobbly (±
          300). The math expects Lux to win about 3 times in 4. You pick Graves.
        </p>
        <div className="mt-4 space-y-2">
          <ExampleRow
            name="Pool Party Graves"
            before="1430"
            delta="+42"
            after="1472"
            note="New skin, surprising win: maximum learning, big jump."
          />
          <ExampleRow
            name="Elementalist Lux"
            before="1620"
            delta="−13"
            after="1607"
            note="A narrow band keeps the loss small."
          />
        </div>
        <p className="mt-4 text-sm text-(--ab-dim)">
          If Lux had won instead she would have gained about 4 points and Graves
          would have dropped about 14. Expected results barely move the needle.
          Upsets are where rankings are made.
        </p>
      </section>

      <Section title="Your vote has weight. Literally.">
        <p>
          Battles you fight as a guest count at <b>half weight</b>. Sign in and
          every pick lands at <b>full strength</b>.
        </p>
        <p>
          Here is the part we are proud of: when a guest creates an account,
          their old votes are not stuck at half weight forever. The system keeps
          every battle ever fought and periodically re-reads the whole history,
          so past picks are upgraded retroactively. A week of anonymous swiping
          was not wasted.
        </p>
        <p>
          During a recount, each voter has at most{' '}
          <b>{VOTER_SKIN_CAP} weighted head-to-head battles</b> of influence
          on any one skin. Additional picks still count toward the raw total.
        </p>
      </Section>

      <Section title="The recount">
        <p>
          The instant +42s and −13s after each pick are a live scoreboard, tuned
          to answer you back immediately. Periodically the system does something
          slower and more serious: it replays <b>every vote ever recorded</b>{' '}
          and rebuilds the entire ranking from the full history.
        </p>
        <p>
          That recount is the official result. It irons out streaks, lucky
          matchups and ordering quirks the live updates drift on. It is also why
          a rating can shift on a day nobody battled that skin: the room got
          smarter about everyone.
        </p>
        <p className="text-sm text-(--ab-dim)">
          For the stats-minded: live updates are Elo-style with a
          confidence-scaled K; the recount is a Bradley-Terry model fit by
          minorization-maximization over the raw match log, with one virtual win
          and one virtual loss per skin so undefeated skins stay finite, anchored
          so the field's geometric mean sits at 1500. Elo experience,
          Bradley-Terry truth.{rebuilt ? ` Last run ${rebuilt}.` : ''}
        </p>
      </Section>

      <Section title="What the ± actually is">
        <p className="ab-cut-sm border border-white/10 bg-[#0a1322] p-4 tabular-nums">
          After a recount, a skin's band is set directly by how much evidence it
          has: <strong className="text-(--ab-live)">± 350 ÷ √(weighted battles)</strong>,
          floored at ± 60. It is a sample
          size wearing different clothes, and it is the single most useful number
          on this site.
        </p>
        <div className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] px-3 sm:px-5">
          <table className="w-full text-left text-sm leading-snug tabular-nums">
            <thead className="text-xs font-bold uppercase tracking-wide text-(--ab-dim)">
              <tr>
                <th className="py-3 pr-2 sm:pr-5">Weighted battles</th>
                <th className="py-3 pr-2 sm:pr-5">Band</th>
                <th className="py-3">What it supports</th>
              </tr>
            </thead>
            <tbody className="text-(--ab-dim)">
              {[
                ['1', '± 350', 'Nothing. This is the starting band.'],
                ['3', '± 202', 'A page worth showing. Not an order.'],
                [
                  `${confidentWeighted}`,
                  `≤ ±${MAX_CONFIDENT_UNCERTAINTY}`,
                  'The band qualifies. Battle and voter counts still matter.',
                ],
                ['34', '± 60', 'The narrowest possible band.'],
              ].map(([votes, band, means]) => (
                <tr key={band} className="border-t border-(--ab-line)">
                  <td className="py-3 pr-2 font-bold text-slate-100 sm:pr-5">
                    {votes}
                  </td>
                  <td className="py-3 pr-2 font-bold whitespace-nowrap text-(--ab-gold) sm:pr-5">
                    {band}
                  </td>
                  <td className="py-2">{means}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Bands also widen again on their own. A skin nobody has battled in
          months drifts back toward ± 350 over about six months of silence, which
          is both honest — taste moves — and practical, because it puts that skin
          back in front of voters.
        </p>
        {s.tightestBand !== null && s.widestBand !== null && (
          <p className="text-sm text-(--ab-dim)">
            Today the site's bands run from ± {n(s.tightestBand)} at the
            tightest to ± {n(s.widestBand)} at the widest.
          </p>
        )}
      </Section>

      <Section title="When is a ranking settled?">
        <p>
          An early leader becomes a settled pick only when the same skin meets
          all three conditions. A skin page applies the same checks to that
          skin’s own record.
        </p>
        <ul className="space-y-3 [&_b]:block [&_b]:mb-1">
          <li className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-4 tabular-nums">
            <b>Uncertainty of ±{MAX_CONFIDENT_UNCERTAINTY} Elo or less.</b>{' '}
            About {confidentWeighted} weighted battles can bring a skin inside
            that band. Its position can still change as votes come in.
          </li>
          <li className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-4 tabular-nums">
            <b>At least {MIN_CONFIDENT_BATTLES} battles.</b> Each head-to-head
            appearance or placement on a submitted Tier Drop board counts once
            toward this total, regardless of its weight in the rating.
          </li>
          <li className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-4 tabular-nums">
            <b>At least {MIN_CONFIDENT_VOTERS} separate voters after weighting.</b>{' '}
            A member counts once and a signed-out visitor counts as half,
            however often they vote on that skin. So {MIN_CONFIDENT_VOTERS} members
            or {MIN_CONFIDENT_VOTERS * 2} signed-out visitors qualify. Guest
            counts rely on browser cookies, which can be shared or reset.
          </li>
        </ul>
        <p>
          Search visibility has a lower bar. A skin page needs{' '}
          {MIN_INDEXABLE_BATTLES} battles and a ranking slice needs{' '}
          {MIN_INDEXABLE_RATED} rated skins to appear in search. Either page
          can still show a provisional verdict.
        </p>
      </Section>

      <Section title="How to read a verdict">
        <p>
          The examples below use fictional ratings and the same calculation
          as every live ranking.
        </p>
        {/* Illustrative inputs only. These used to be rendered for a real
            skin of a real champion over that champion's real wardrobe size,
            and a crawler quoted the empty case ("The catalog lists N skins
            in this group, none with battle data so far") as a statement
            about the site. Nothing here may look like a real skin, a real
            champion or a live count - seo.routes.test.ts checks. */}
        <div className="mt-4 space-y-3">
          <AnswerSample
            caption="All three checks passed (illustrative figures)"
            scope="example skins"
            leader={{
              name: 'Example Skin',
              rating: 1642,
              uncertainty: 62,
              battles: MIN_CONFIDENT_BATTLES,
              voters: { members: MIN_CONFIDENT_VOTERS, guests: 0 },
            }}
            rated={12}
            total={12}
          />
          <AnswerSample
            caption="Wide uncertainty band (illustrative figures)"
            scope="example skins"
            leader={{
              name: 'Example Skin',
              rating: 1642,
              uncertainty: 210,
              battles: 4,
              voters: { members: 0, guests: 3 },
            }}
            rated={9}
            total={12}
          />
          <AnswerSample
            caption="Narrow band, too few battles and voters (illustrative figures)"
            scope="example skins"
            leader={{
              name: 'Example Skin',
              rating: 1642,
              uncertainty: 62,
              battles: 41,
              voters: { members: 1, guests: 1 },
            }}
            rated={12}
            total={12}
          />
        </div>
        <p className="mt-4 text-sm text-(--ab-dim)">
          If no skin has battle data, the page names no leader.
        </p>
      </Section>

      <Section title="Where the data is thin right now">
        <p>
          {hasRatings ? (
            <>
              <b>{n(s.confidentSkins)}</b> of {n(s.ratedSkins)} rated skins
              sit within ±{MAX_CONFIDENT_UNCERTAINTY} Elo. The median rated
              skin has <b>{n(s.medianBattles)} battles</b>. The band count
              alone tells us how many ratings are precise enough. A settled
              verdict also requires {MIN_CONFIDENT_BATTLES} battles and{' '}
              {MIN_CONFIDENT_VOTERS} weighted voters on the same skin.
            </>
          ) : (
            'No skins have battle data yet.'
          )}
        </p>
      </Section>

      <Section title="Corrections">
        <p>
          Skin facts (prices, release dates, lines) come from Riot's public data
          and can be wrong or go stale. Ratings cannot be "corrected" — they are
          whatever the votes say — but if a skin's facts are wrong, or a page
          states something this methodology does not support, say so on the{' '}
          <Link to="/roadmap" className="text-(--ab-gold) underline underline-offset-2 hover:text-gold1">
            roadmap
          </Link>{' '}
          and it gets fixed.
        </p>
        <p className="text-sm text-(--ab-dim)">
          SkinBattle is an independent fan project. It is not endorsed by Riot
          Games and does not sell skins.
        </p>
      </Section>

      <div className="animate-fade-up mt-14 flex flex-wrap items-center gap-3 border-t border-(--ab-line) pt-8">
        <p className="w-full text-(--ab-dim) sm:w-auto sm:flex-1">
          The model is hungry. Feed it.
        </p>
        <Link to="/battle" className={`${btnPrimarySm} min-h-11 w-full sm:w-auto`}>
          <FontAwesomeIcon icon={faShuffle} className="h-4" />
          Battle now
        </Link>
        <Link
          to="/rankings/$slice"
          params={{ slice: 'all' }}
          className={`${btnSecondarySm} min-h-11 w-full sm:w-auto`}
        >
          <FontAwesomeIcon icon={faFlaskVial} className="h-4" />
          See the rankings
        </Link>
      </div>
    </div>
  )
}
