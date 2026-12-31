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
  { to: '/skins', label: 'All Skins', icon: faLayerGroup, countKey: 'skinCount', noun: 'skins' },
  { to: '/champions', label: 'By Champion', icon: faUsers, countKey: 'championCount', noun: 'champions' },
] as const

// Scope the shared Dropdown's trigger and menu to the two catalog views.
// Match the global !important focus outline while using the dock's gold.
export const catalogSort =
  'min-w-0 [&_button[aria-haspopup]]:min-h-11 [&_button[aria-haspopup]]:rounded-full [&_button[aria-haspopup]]:border [&_button[aria-haspopup]]:border-white/12 [&_button[aria-haspopup]]:bg-[#0a1220]! [&_button[aria-haspopup]:not(:focus-visible)]:outline-none [&_button[aria-haspopup]]:focus-visible:outline-2 [&_button[aria-haspopup]]:focus-visible:outline-(--ab-gold)! [&_button[aria-haspopup]]:focus-visible:outline-offset-2 [&_button[aria-haspopup]_svg]:text-(--ab-gold) [&_button[aria-haspopup]+div]:rounded-lg [&_button[aria-haspopup]+div]:bg-[#0b1322] [&_button[aria-haspopup]+div]:outline-white/12 [&_button[aria-haspopup]+div]:backdrop-filter-none'

export default function CatalogTabs({
  current,
  skinCount,
  championCount,
}: {
  current: '/skins' | '/champions'
  skinCount?: number
  championCount?: number
}) {
  const counts = { skinCount, championCount }
  return (
    <TabDock ariaLabel="Catalog view" className="mb-5">
      {LENSES.map((lens) => {
        const active = lens.to === current
        const count = counts[lens.countKey]
        return (
          <Link
            key={lens.to}
            to={lens.to}
            aria-current={active ? 'page' : undefined}
            className={tabDockPill(active)}
          >
            <FontAwesomeIcon icon={lens.icon} className="h-3.5" />
            {lens.label}
            {count != null && (
              <span
                className={`rounded-full px-1.5 py-px text-[11px] font-semibold leading-4 tabular-nums ${
                  active ? 'bg-(--ab-gold)/14 text-(--ab-gold)' : 'bg-white/[0.06] text-[#aeb8c9]'
                }`}
              >
                <span aria-hidden>{count.toLocaleString('en-US')}</span>
                <span className="sr-only">
                  , {count.toLocaleString('en-US')} {lens.noun}
                </span>
              </span>
            )}
          </Link>
        )
      })}
    </TabDock>
  )
}
