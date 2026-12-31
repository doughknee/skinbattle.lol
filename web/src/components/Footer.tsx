import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRight, faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons'
import { CrownMark, Wordmark } from './Brand'
import { openCommandPalette } from './CommandPalette'
import { FOOTER_COLUMNS, HOME, type SitePage } from '~/lib/siteMap'
import { chromeContainer } from '~/lib/ui'
import { SUPPORT_URL } from '~/lib/support'

// The honeyfruit: League's healing fruit, standing in for "buy me a coffee"
// - the site is free, so the support ask is one quiet line in the basement.
function HoneyfruitIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden="true">
      <circle cx="8" cy="9.5" r="5.5" fill="#e87da0" />
      <path d="M8 4.5C8 2.5 9.5 1.2 11.2 1.2 11.2 3.4 9.8 4.6 8 4.5Z" fill="#7ac74f" />
      <circle cx="6.2" cy="8.2" r="1.1" fill="#f6b8cd" />
    </svg>
  )
}

// The footer is the full sitemap, curated into intent columns (siteMap.ts).
// Everything the lean three-door navbar leaves out lives here.

// Every footer link keeps a real tap target: 44px on phones, 40px on
// tablets, and 28px on desktop (WCAG 2.5.8 asks for 24px minimum).
// The Battle door's first stop, same target as the navbar's Battle link.
const BATTLE_START = '/battle'

const footerAction =
  'inline-flex min-h-11 min-w-11 items-center text-(--ab-dim) transition-colors duration-150 hover:text-white md:min-h-10 md:min-w-0 lg:min-h-7'

function Column({ title, pages }: { title: string; pages: SitePage[] }) {
  return (
    <nav aria-label={`Footer: ${title}`}>
      <p className="mb-3 text-xs font-bold uppercase tracking-[0.22em] text-(--ab-gold)">
        {title}
      </p>
      <ul className="space-y-0 text-sm lg:space-y-0.5">
        {pages.map((p) => (
          // Tab links share a pathname (/profile), so the key needs the label.
          <li key={`${p.to}-${p.label}`}>
            <Link
              to={p.to}
              search={p.linkSearch}
              className={footerAction}
            >
              {p.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export default function Footer() {
  return (
    <footer className="relative mt-16 bg-[#060b14] before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-linear-to-r before:from-transparent before:via-[#d6b66f]/45 before:to-transparent sm:mt-20">
      <div
        className={`${chromeContainer} grid gap-x-8 gap-y-10 py-12 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-[1.6fr_1fr_1fr_1fr_1fr_1fr] lg:py-14`}
      >
        <div className="sm:col-span-2 md:col-span-3 lg:col-span-1">
          <Link
            to={HOME.to}
            aria-label="SkinBattle home"
            className="inline-flex min-h-11 items-center gap-2.5"
          >
            <CrownMark className="h-9 w-9" />
            <Wordmark className="text-lg" />
          </Link>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-(--ab-dim)">
            Vote, rank, and find your taste in League of Legends skins.
          </p>
          {/* Search is a Ctrl K action, not a page, so it lives here rather
              than in a sitemap column. */}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              onClick={openCommandPalette}
              aria-label="Search skins and champions (Ctrl+K)"
              className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full border border-white/12 bg-[#0a1220] px-4 text-sm md:pr-2 font-semibold text-[#e2e7f0] transition-colors duration-150 hover:border-(--ab-gold)/50 hover:bg-[#101c30] hover:text-white"
            >
              <FontAwesomeIcon
                icon={faMagnifyingGlass}
                className="h-3.5 text-(--ab-gold)"
              />
              Search skins &amp; champions
              <kbd className="hidden rounded-full border border-white/10 bg-[#050a12] px-2 py-0.5 font-sans text-[10px] font-bold text-(--ab-dim) md:inline">
                Ctrl K
              </kbd>
            </button>
            <Link
              to={BATTLE_START}
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-(--ab-gold) transition-colors duration-150 hover:text-[#f0d27a]"
            >
              Start a Battle
              <FontAwesomeIcon icon={faArrowRight} className="h-3" />
            </Link>
          </div>
        </div>

        {FOOTER_COLUMNS.map((col) => (
          <Column key={col.title} title={col.title} pages={col.pages} />
        ))}
      </div>

      <div className={`${chromeContainer} pb-8`}>
        <p className="max-w-3xl text-xs leading-relaxed text-(--ab-dim)">
          skinbattle.lol isn&apos;t endorsed by Riot Games and doesn&apos;t
          reflect the views or opinions of Riot Games or anyone officially
          involved in producing or managing Riot Games properties. Riot Games
          and all associated properties are trademarks or registered
          trademarks of Riot Games, Inc. Splash art is the property of Riot
          Games.
        </p>
      </div>
      <div className="border-t border-white/[0.08] py-4 text-xs text-(--ab-dim)">
        <p
          className={`${chromeContainer} flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center md:justify-between md:text-left`}
        >
          <span>
            © {new Date().getFullYear()} skinbattle.lol
            <span aria-hidden> · </span>
            not affiliated with or endorsed by Riot Games
          </span>
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`${footerAction} group gap-1.5`}
          >
            <HoneyfruitIcon className="h-3.5 w-3.5 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:scale-125" />
            runs on honeyfruit, toss one
          </a>
        </p>
      </div>
    </footer>
  )
}
