import { createFileRoute, Link } from '@tanstack/react-router'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChevronDown,
  faRoad,
  faStar,
  faWrench,
} from '@fortawesome/free-solid-svg-icons'
import PageHeader from '~/components/PageHeader'
import { RELEASES, type ReleaseEntry } from '~/lib/releases'
import { btnSecondarySm } from '~/lib/ui'

export const Route = createFileRoute('/releases')({
  head: () => ({
    meta: [
      { title: 'Releases | SkinBattle' },
      {
        name: 'description',
        content:
          'What just shipped on skinbattle.lol, in plain language: new games, new rankings, and the fixes in between.',
      },
      ...ogMeta({
        title: 'Releases | SkinBattle',
        description:
          'What just shipped on skinbattle.lol, in plain language: new games, new rankings, and the fixes in between.',
        card: 'games',
        path: '/releases',
      }),
    ],
    links: [canonicalLink('/releases')],
  }),
  component: ReleasesPage,
})

// Render the ISO date in UTC so the server and the browser agree on the day.
function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

function Entry({ entry }: { entry: ReleaseEntry }) {
  return (
    <li className="group/entry relative pb-10 pl-5 last:pb-0 sm:pl-10">
      {/* Timeline rail and node */}
      <span
        aria-hidden
        className="absolute top-8 -bottom-8 left-[5px] w-px bg-(--ab-line) group-last/entry:bottom-0"
      />
      <span
        aria-hidden
        className="absolute left-0 top-7 size-[11px] rotate-45 bg-(--ab-gold) shadow-[0_0_12px_#ffbd4a88]"
      />

      <header className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-4 sm:p-5">
        <time
          dateTime={entry.date}
          className="inline-flex rounded-full border border-(--ab-gold)/45 bg-(--ab-gold)/10 px-3 py-1 text-xs font-bold tracking-wider text-(--ab-gold) uppercase tabular-nums shadow-[0_0_12px_#ffbd4a22]"
        >
          {formatDate(entry.date)}
        </time>
        <h2 className="mt-3 font-serif text-xl font-bold text-balance text-gold1 sm:text-2xl md:text-3xl">
          {entry.title}
        </h2>
      </header>

      <ul className="mt-3 space-y-3">
        {entry.highlights.map((h) => (
          <li
            key={h}
            className="ab-cut-sm flex gap-3 border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-4 sm:p-5"
          >
            <FontAwesomeIcon
              icon={faStar}
              className="mt-1.5 h-3.5 shrink-0 text-(--ab-gold)"
            />
            <p className="min-w-0 leading-relaxed wrap-anywhere text-slate-200">{h}</p>
          </li>
        ))}
      </ul>

      {entry.fixes.length > 0 && (
        <details className="group mt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-1 text-sm text-(--ab-dim) transition duration-150 hover:text-gold1 [&::-webkit-details-marker]:hidden">
            <FontAwesomeIcon icon={faWrench} className="h-3 shrink-0" />
            Also fixed ({entry.fixes.length})
            <FontAwesomeIcon
              icon={faChevronDown}
              className="h-2.5 shrink-0 transition duration-150 group-open:rotate-180"
            />
          </summary>
          <ul className="mt-2 space-y-1.5 border-l border-(--ab-line) pl-4">
            {entry.fixes.map((f) => (
              <li key={f} className="text-sm text-(--ab-dim)">
                {f}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  )
}

function ReleasesPage() {
  return (
    <div className="container mx-auto max-w-3xl px-4 pt-24 pb-16 sm:px-6 md:pt-28">
      <PageHeader
        eyebrow="Fresh off the forge"
        title="Releases"
        subtitle="What just shipped, in plain language. New toys up top, quiet fixes tucked below."
        className="mb-8 [&>p:first-child]:text-xs [&>p:first-child]:font-bold [&>p:first-child]:tracking-[0.18em] [&>p:first-child]:text-(--ab-gold) sm:[&>p:first-child]:text-sm sm:[&>p:first-child]:tracking-[0.28em]"
      />

      <ol className="animate-fade-up">
        {RELEASES.map((entry, i) => (
          <Entry key={`${entry.date}-${i}`} entry={entry} />
        ))}
      </ol>

      <div className="animate-fade-up mt-14 flex flex-wrap items-center gap-3 border-t border-(--ab-line) pt-8">
        <p className="w-full text-sm text-(--ab-dim) sm:w-auto sm:flex-1">
          Curious where all this is heading?
        </p>
        <Link to="/roadmap" className={`${btnSecondarySm} min-h-11 w-full sm:w-auto`}>
          <FontAwesomeIcon icon={faRoad} className="h-4" />
          See the roadmap
        </Link>
      </div>
    </div>
  )
}
