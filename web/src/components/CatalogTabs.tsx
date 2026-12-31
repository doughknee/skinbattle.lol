import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faLayerGroup, faUsers } from '@fortawesome/free-solid-svg-icons'
import TabDock, { tabDockPill } from './TabDock'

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
// Match the global !important focus outline while using the dock's gold.
export const catalogSort =
  'min-w-0 [&_button[aria-haspopup]]:min-h-11 [&_button[aria-haspopup]]:rounded-full [&_button[aria-haspopup]]:border [&_button[aria-haspopup]]:border-white/12 [&_button[aria-haspopup]]:bg-[#0a1220]! [&_button[aria-haspopup]:not(:focus-visible)]:outline-none [&_button[aria-haspopup]]:focus-visible:outline-2 [&_button[aria-haspopup]]:focus-visible:outline-(--ab-gold)! [&_button[aria-haspopup]]:focus-visible:outline-offset-2 [&_button[aria-haspopup]_svg]:text-(--ab-gold) [&_button[aria-haspopup]+div]:rounded-lg [&_button[aria-haspopup]+div]:bg-[#0b1322] [&_button[aria-haspopup]+div]:outline-white/12 [&_button[aria-haspopup]+div]:backdrop-filter-none'

export default function CatalogTabs({
  current,
}: {
  current: '/skins' | '/champions'
}) {
  return (
    <TabDock ariaLabel="Catalog view" className="mb-5">
      {LENSES.map((lens) => {
        const active = lens.to === current
        return (
          <Link
            key={lens.to}
            to={lens.to}
            aria-current={active ? 'page' : undefined}
            className={tabDockPill(active)}
          >
            <FontAwesomeIcon icon={lens.icon} className="h-3.5" />
            {lens.label}
          </Link>
        )
      })}
    </TabDock>
  )
}
