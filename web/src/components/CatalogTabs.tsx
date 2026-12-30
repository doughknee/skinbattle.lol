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

export default function CatalogTabs({
  current,
}: {
  current: '/skins' | '/champions'
}) {
  return (
    <nav
      aria-label="Catalog view"
      className="mb-5 flex flex-wrap items-center gap-2"
    >
      {LENSES.map((lens) => {
        const active = lens.to === current
        return (
          <Link
            key={lens.to}
            to={lens.to}
            aria-current={active ? 'page' : undefined}
            className={`flex min-h-11 items-center gap-2 px-3 text-sm font-extrabold motion-safe:transition-colors sm:px-5 ${
              active
                ? 'ab-cut-sm bg-(--ab-gold) text-(--ab-base) shadow-[inset_0_-3px_#b88b34] hover:bg-[#ffe79e] focus-visible:-outline-offset-4!'
                : 'bg-[#0b1524] text-gold1 inset-ring inset-ring-[#c8aa6e]/25 hover:bg-[#c8aa6e]/10 hover:inset-ring-(--ab-gold)'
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
