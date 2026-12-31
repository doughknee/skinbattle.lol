import { useState } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck, faShareNodes } from '@fortawesome/free-solid-svg-icons'
import { btnSecondarySm } from '~/lib/ui'
import { toast } from '~/components/Toaster'
import { shareOrCopy, skinShareText, type RankingState } from '~/lib/games/settle'

// The dossier's share control. Same mechanics as ShareRanking (native sheet
// or clipboard, attribution on the canonical URL), but the payload is one
// skin's standing rather than a podium.
export default function ShareSkin({
  name,
  championName,
  championSlug,
  skinId,
  championRank,
  championTotal,
  globalRank,
  ratedTotal,
  battles,
  state,
  path,
  className = '',
}: {
  name: string
  championName: string
  championSlug: string // lowercase id, for the event
  skinId: string
  championRank: number | null
  championTotal: number
  globalRank: number | null
  ratedTotal: number
  battles: number
  state: RankingState
  path: string // canonical path, e.g. /skins/star-guardian-akali-84007
  className?: string
}) {
  const posthog = usePostHog()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const share = async () => {
    if (busy) return
    setBusy(true)
    try {
      const medium = await shareOrCopy({
        title: `${name} · SkinBattle`,
        text: skinShareText({
          name,
          championName,
          championRank,
          championTotal,
          globalRank,
          ratedTotal,
          battles,
          state,
        }),
        path,
      })
      if (!medium) return // the sheet was dismissed
      if (medium === 'copy') {
        toast('Skin link copied. Go settle the argument.', 'success')
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }
      posthog?.capture('ranking_shared', {
        method: medium,
        page_type: 'skin',
        champion: championSlug,
        skin_id: skinId,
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
      aria-label={`Share ${name}`}
      className={`${btnSecondarySm} max-w-full focus-visible:outline-offset-[-3px]! disabled:cursor-wait! ${className}`}
    >
      <FontAwesomeIcon icon={copied ? faCheck : faShareNodes} className="h-4" />
      {copied ? 'Copied' : 'Share skin'}
    </button>
  )
}
