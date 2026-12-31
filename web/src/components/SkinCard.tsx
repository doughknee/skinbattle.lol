import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faMagnifyingGlassPlus } from '@fortawesome/free-solid-svg-icons'
import { Link } from '@tanstack/react-router'
import { openLightbox } from '~/components/Lightbox'
import { championDisplayName, displaySkinName } from '~/lib/skinName'
import { panelCard } from '~/lib/ui'
import { skinSlug } from '~/lib/games/slug'
import { fallbackToRaw, skinThumb } from '~/lib/img'

// The catalog entry as the games catalog lists it (types.ts CatalogSkinEntry
// is a superset). Only these three fields are read.
interface SkinCardProps {
  skin: { id: string; name: string; splashUrl: string }
  championId: string
  // Show the champion name above the skin name - used on pages that mix
  // skins from many champions (home, rankings).
  showChampion?: boolean
  // Leaderboard position badge overlaid on the splash (#1, #2, ...).
  rank?: number
  // What the rank badge means here, e.g. "by battle rating in this wardrobe".
  rankContext?: string
}

// A rankings tile: splash, optional rank badge, name. The splash leads to the
// skin's page; a hover-revealed button zooms the full art.

// Reveal-on-hover, with a touch fallback (no :hover → show always).
const reveal =
  'opacity-0 pointer-events-none motion-safe:transition-opacity duration-200 group-focus-within:opacity-100 group-focus-within:pointer-events-auto group-hover:opacity-100 group-hover:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(hover:none)]:pointer-events-auto'

export default function SkinCard({
  skin,
  championId,
  showChampion = false,
  rank,
  rankContext,
}: SkinCardProps) {
  const skinName = displaySkinName(skin.name, championId)
  const championName = championDisplayName(championId)
  const slug = skinSlug(skin.name, skin.id)

  return (
    <div className={`${panelCard} ab-catalog-card card-sheen-host group relative w-full overflow-hidden hover:border-(--ab-gold)/55 focus-within:border-(--ab-gold)/55`}>
      {/* Splash is the click target - it leads to the skin's page. */}
      <Link
        to="/skins/$slug"
        params={{ slug }}
        aria-label={`${skinName} details`}
        title={skinName}
        className="block after:absolute after:inset-0"
      >
        <span className="block aspect-[16/9] w-full overflow-hidden">
          <img
            src={skinThumb(skin.splashUrl, 768)}
            data-raw={skin.splashUrl}
            onError={fallbackToRaw}
            alt={`${skinName} splash art`}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover object-[50%_22%] motion-safe:transition motion-safe:duration-500 motion-safe:ease-out motion-safe:group-hover:scale-105 group-hover:brightness-110"
          />
        </span>
      </Link>
      {/* Gold light rake on hover. */}
      <span aria-hidden className="card-sheen" />

      {rank != null && (
        <span
          aria-label={`Ranked #${rank}`}
          title={rankContext ? `#${rank} ${rankContext}` : undefined}
          className={`pointer-events-none absolute left-2 top-2 z-20 rounded-full bg-[#050a12]/90 px-2 py-0.5 font-serif text-sm font-bold outline -outline-offset-1 ${
            rank === 1 ? 'text-(--ab-gold) outline-(--ab-gold)/60' : 'text-white outline-white/20'
          }`}
        >
          #{rank}
        </span>
      )}

      {/* Zoom to the full splash - revealed on hover, not stamped on every card. */}
      <button
        type="button"
        onClick={() =>
          openLightbox({
            url: skin.splashUrl,
            title: skinName,
            subtitle: championName,
          })
        }
        aria-label={`View ${skinName} splash art full screen`}
        title="View full splash art"
        className={`absolute right-2 top-2 z-20 flex h-8 w-8 cursor-zoom-in items-center justify-center rounded-full bg-[#050a12]/90 text-white outline outline-white/20 -outline-offset-1 hover:text-(--ab-gold) hover:outline-(--ab-gold) ${reveal}`}
      >
        <FontAwesomeIcon icon={faMagnifyingGlassPlus} className="h-3.5" />
      </button>

      {/* Bottom plate: champion (optional) + name. */}
      <div className="ab-skin-caption pointer-events-none relative z-20 px-2 py-1">
        {showChampion && (
          <Link
            to="/champions/$id"
            params={{ id: championId.toLowerCase() }}
            className="text-shadow-hero pointer-events-auto block text-xs font-semibold uppercase tracking-widest text-(--ab-gold) transition duration-150 hover:text-white"
          >
            {championName}
          </Link>
        )}
        <p className="line-clamp-2 min-h-[2.5rem] text-sm leading-snug text-white group-hover:text-(--ab-gold) lg:font-serif lg:font-bold">
          {skinName}
        </p>
      </div>
    </div>
  )
}
