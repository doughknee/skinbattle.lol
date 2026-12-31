import { useLayoutEffect, useRef } from 'react'
import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faXmark } from '@fortawesome/free-solid-svg-icons'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { btnGoldChamferSm } from '~/lib/ui'
import { chip, fmt, roomGap, signed, TIER_STYLE, type Page, type Skin } from './mirrorUtils'

export default function MirrorSkinModal({
  skin,
  lineNames,
  navigate,
  dismiss,
}: {
  skin: Skin
  lineNames: ReadonlySet<string>
  navigate: (page: Page) => void
  dismiss: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const previous = document.body.style.overflow
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      // Close while still mounted so the browser restores the opener's focus.
      dialog.close()
      document.body.style.overflow = previous
    }
  }, [])

  const ranked = skin.communityRating !== null && skin.communityBattles > 0
  const gap = roomGap(skin)
  const firstLine = skin.lines.find((line) => lineNames.has(line))
  const champion = skin.championId.toLowerCase()
  return (
    <dialog
      ref={ref}
      aria-labelledby="inspector-title"
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[min(40rem,calc(100vw-2rem))] max-w-none overflow-y-auto overscroll-contain rounded-sm border border-[#c8aa6e]/35 bg-[#0a1220] p-0 text-gold1 shadow-2xl backdrop:bg-black/80"
    >
      <div className="[&_button:not(.ab-btn-gold)]:rounded-sm [&_a]:rounded-sm">
        <div className="relative">
          <img
            src={skinThumb(skin.splashUrl, 720)}
            data-raw={skin.splashUrl}
            onError={fallbackToRaw}
            alt=""
            className="aspect-video w-full object-cover"
          />
          <button
            aria-label="Close inspector"
            onClick={dismiss}
            className={`${chip()} absolute top-3 right-3 w-11`}
          >
            <FontAwesomeIcon icon={faXmark} />
          </button>
          <span
            className={`ab-tier-badge absolute bottom-3 left-4 rounded-full px-3 py-1 text-sm font-bold ${TIER_STYLE[skin.tier].color}`}
          >
            {skin.tier} Tier
          </span>
        </div>
        <div className="p-4 wrap-anywhere sm:p-6">
          <p className="text-xs font-bold tracking-widest text-(--ab-gold) uppercase">
            {skin.championName}
          </p>
          <h2 id="inspector-title" className="mt-1 font-sans text-xl font-bold tracking-tight text-white sm:text-2xl">
            {skin.name}
          </h2>
          <dl className="my-4 grid grid-cols-3 gap-1.5 text-center text-xs font-semibold text-grey1 tabular-nums sm:gap-3 [&>div]:rounded-sm [&>div]:bg-[#060e1c] [&>div]:px-1 [&>div]:py-3 [&>div]:inset-ring [&>div]:inset-ring-white/10 [&_b]:block [&_b]:text-lg sm:[&_b]:text-2xl">
            <div>
              <dt>Personal Elo</dt>
              <dd>
                <b className="text-gold1">{fmt(skin.rating)}</b>
                {fmt(skin.battles)} {skin.battles === 1 ? 'battle' : 'battles'}
              </dd>
            </div>
            <div>
              <dt>Community Elo</dt>
              <dd>
                {ranked && skin.communityRating !== null ? (
                  <>
                    <b className="text-gold1">{fmt(skin.communityRating)}</b>
                    {fmt(skin.communityBattles)}{' '}
                    {skin.communityBattles === 1 ? 'battle' : 'battles'}
                  </>
                ) : (
                  'Unranked'
                )}
              </dd>
            </div>
            <div>
              <dt>vs Room</dt>
              <dd>
                {gap !== null ? (
                  <>
                    <b
                      className={
                        gap > 0 ? 'text-(--ab-live)' : gap < 0 ? 'text-danger' : 'text-gold1'
                      }
                    >
                      {signed(gap)}
                    </b>
                    {gap > 0 ? 'Hotter' : gap < 0 ? 'Colder' : 'Even'}
                  </>
                ) : ranked ? (
                  <>
                    <strong className="block text-gold1">Provisional</strong>
                    Needs 8+ room battles
                  </>
                ) : (
                  'Unranked'
                )}
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {skin.cost !== null && (
              <strong className="mr-2 text-(--ab-gold)">{fmt(skin.cost)} RP</strong>
            )}
            {skin.lines.map((line) =>
              lineNames.has(line) ? (
                <button
                  key={line}
                  onClick={() => navigate({ lens: 'line', id: line })}
                  className={chip()}
                >
                  {line}
                </button>
              ) : (
                <span key={line} className="rounded-full bg-white/5 px-3 py-1 text-grey1">
                  {line}
                </span>
              ),
            )}
          </div>
          <div className="mt-4 grid gap-2 text-center sm:grid-cols-2">
            <button
              className={`${btnGoldChamferSm} cta-sheen py-2`}
              onClick={() => navigate({ lens: 'champion', id: skin.championId })}
            >
              View {skin.championName} Tier Board
            </button>
            {firstLine && (
              <button className={chip()} onClick={() => navigate({ lens: 'line', id: firstLine })}>
                View {firstLine} Tier Board
              </button>
            )}
            <Link to="/skins/$slug" params={{ slug: skin.slug }} className={chip()}>
              Full Skin Dossier
            </Link>
            <Link to="/battle" search={{ champion, skin: Number(skin.skinId) }} className={chip()}>
              Battle this skin
            </Link>
          </div>
        </div>
      </div>
    </dialog>
  )
}
