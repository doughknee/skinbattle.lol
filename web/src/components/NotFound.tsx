import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faMap } from '@fortawesome/free-solid-svg-icons'
import { btnPrimarySm, btnSecondarySm } from '~/lib/ui'
import { SITE_SECTIONS } from '~/lib/siteMap'

// Designed 404, registered as the router's notFoundComponent so a bad URL
// looks intentional instead of a bare default message. Suggestions come from
// the site-map registry, so they stay current as sections change.
export default function NotFound() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-28 pb-20 sm:px-6 md:pt-36">
      <section className="animate-fade-in flex min-w-0 flex-col items-center rounded-sm border border-white/10 border-t-(--ab-gold)/60 bg-[#0a1220] px-5 py-10 text-center wrap-anywhere sm:px-8 sm:py-14">
        <FontAwesomeIcon icon={faMap} aria-hidden className="mb-5 h-6 text-(--ab-gold)" />
        <p className="mb-2 text-sm font-bold tracking-[0.28em] text-(--ab-gold)">
          404
        </p>
        <h1 className="ab-page-title">Lost in the jungle</h1>
        <p className="mt-3 mb-8 max-w-md leading-relaxed text-(--ab-dim)">
          This page doesn't exist. It may have moved, or the link was mistyped.
          Ward up and head somewhere familiar.
        </p>
        <div className="flex w-full flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
          <Link to="/" className={btnPrimarySm}>
            Back to Home
          </Link>
          {SITE_SECTIONS.map((s) => (
            <Link key={s.to} to={s.to} className={btnSecondarySm}>
              <FontAwesomeIcon icon={s.icon} className="h-4" />
              {s.label}
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
