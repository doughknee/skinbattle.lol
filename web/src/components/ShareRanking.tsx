import { useState } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck, faShareNodes } from '@fortawesome/free-solid-svg-icons'
import { toast } from '~/components/Toaster'
import {
  rankingShareText,
  shareOrCopy,
  type PageType,
  type RankingState,
} from '~/lib/games/settle'

// Both ranking pages render the same PodiumCard markup. Keep the frame and
// row overrides local to those pages, including the empty podium state.
export const rankingSurface = [
  'mx-auto max-w-[1360px] overflow-x-clip px-4 pt-[calc(var(--ab-nav-height)+24px)] pb-16 md:px-8',
  '[&_.ab-cut]:[clip-path:none]! [&_div.ab-cut]:overflow-hidden [&_div.ab-cut]:rounded-md [&_img.ab-cut]:rounded-md',
  '[&_.ab-art-card]:after:hidden [&_.ab-art-card_span.font-serif]:rounded-full',
  '[&_a.font-serif]:font-sans [&_a.font-serif]:font-bold [&_a.font-serif]:text-white [&_a.font-serif:hover]:text-(--ab-gold)',
  '[&_ol[aria-label=Leaderboard]_span.font-serif]:font-sans',
  'max-[1100px]:[&_a.ab-cut_svg]:hidden [&_details_a[href="/methodology"]]:inline-flex [&_details_a[href="/methodology"]]:min-h-11 [&_details_a[href="/methodology"]]:items-center',
  '[&_a.ab-cut]:rounded-full [&_a.ab-cut]:border [&_a.ab-cut]:border-[#d6b66f]/40 [&_a.ab-cut]:bg-[#d6b66f]/12 [&_a.ab-cut]:text-[#f3e6c8]',
  '[&_a.ab-cut:is(:hover,:focus-visible)]:bg-(--ab-gold) [&_a.ab-cut:is(:hover,:focus-visible)]:text-(--ab-base)',
].join(' ')

// One share control for every ranking surface. The payload is the live top
// three the page just rendered plus the verdict's own state, so a share can
// never name a winner the page does not show or call a provisional ranking
// settled. The link is the canonical page carrying share attribution
// (settle.ts shareOrCopy) - never a session URL.
export default function ShareRanking({
  title,
  champion,
  top,
  state,
  battles,
  path,
  pageType,
  championSlug,
}: {
  title: string // "Ahri", "975 RP skins"
  champion: boolean // a champion's wardrobe, or a cross-champion slice
  top: string[] // rows as shown, best first
  state: RankingState
  battles: number // the leader's battle count
  path: string // canonical path, e.g. /champions/ahri
  pageType: PageType
  championSlug: string | null // lowercase id, for the event
}) {
  const posthog = usePostHog()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const share = async () => {
    if (busy) return
    setBusy(true)
    try {
      const medium = await shareOrCopy({
        title: champion ? `${title}'s best skin · SkinBattle` : `${title} · SkinBattle`,
        text: rankingShareText({ title, champion, top, state, battles }),
        path,
      })
      if (!medium) return // the sheet was dismissed
      if (medium === 'copy') {
        toast('Ranking copied. Go settle the argument.', 'success')
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }
      posthog?.capture('ranking_shared', {
        method: medium,
        page_type: pageType,
        champion: championSlug,
        ranking_state: state,
      })
    } catch {
      toast("Couldn't share. Copy the address bar instead.", 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      onClick={share}
      disabled={busy}
      aria-label={`Share the ${title} ranking`}
      className="inline-flex min-h-11 min-w-44 max-w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.045] px-4! text-sm font-semibold text-[#e2e7f0]! transition-colors hover:border-[#d6b66f]/50 hover:text-white! focus-visible:outline-offset-[-3px]! disabled:cursor-wait disabled:opacity-60"
    >
      <FontAwesomeIcon icon={copied ? faCheck : faShareNodes} className="h-4" />
      {copied ? 'Copied' : 'Share ranking'}
    </button>
  )
}
