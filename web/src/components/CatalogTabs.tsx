import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faLayerGroup, faUsers } from '@fortawesome/free-solid-svg-icons'

// The catalog is ONE door with two lenses (ROUTES.md): every skin flat at
// /skins, the same catalog grouped by champion at /champions. This bar is what
// makes them read as one place rather than two pages that happen to share a
// subject - without it the two routes drift, which is exactly how /skins came
// to be missing while /champions carried the whole catalog alone.
const LENSES = [
  { to: '/skins', label: 'All Skins', icon: faLayerGroup },
  { to: '/champions', label: 'By Champion', icon: faUsers },
] as const

// Scope the shared Dropdown's trigger and menu to the two catalog views.
export const catalogSort =
  'min-w-0 [&_button[aria-haspopup]]:min-h-11 [&_button[aria-haspopup]]:bg-white/[0.04]! [&_button[aria-haspopup]+div]:rounded-md [&_button[aria-haspopup]+div]:bg-[#0b1322] [&_button[aria-haspopup]+div]:outline-white/12 [&_button[aria-haspopup]+div]:backdrop-filter-none'

export default function CatalogTabs({
  current,
}: {
  current: '/skins' | '/champions'
}) {
  return (
    <nav
      aria-label="Catalog view"
      className="mb-5 flex flex-wrap items-center gap-1 border-b border-white/10"
    >
      {LENSES.map((lens) => {
        const active = lens.to === current
        return (
          <Link
            key={lens.to}
            to={lens.to}
            aria-current={active ? 'page' : undefined}
            className={`-mb-px flex min-h-11 items-center gap-2 border-b-2 px-4 font-sans text-sm font-bold motion-safe:transition-colors ${
              active
                ? 'border-(--ab-gold) bg-white/[0.04] text-white'
                : 'border-transparent text-(--ab-dim) hover:bg-white/[0.03] hover:text-white'
            }`}
          >
            <FontAwesomeIcon icon={lens.icon} className="h-3.5" />
            {lens.label}
          </Link>
        )
      })}
    </nav>
  )
}
