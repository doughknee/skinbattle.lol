import { useState } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck, faQuoteRight, faShareNodes } from '@fortawesome/free-solid-svg-icons'
import { btnSecondarySm } from '~/lib/ui'
import { toast } from '~/components/Toaster'
import { shareOrCopy } from '~/lib/games/settle'
import {
  DROUGHT_PATH,
  droughtCitation,
  droughtShareText,
} from '~/lib/games/droughtHelpers'
import type { DroughtRow } from '~/lib/games/types'

// The Drought Index's two outbound controls. Share follows ShareRanking: the
// live top three the page just rendered, on the canonical path with share
// attribution, never the ?champion= spotlight URL. Cite copies the exact line
// the provenance block prints, so a writer pastes what the page says.
export function ShareDrought({ top }: { top: DroughtRow[] }) {
  const posthog = usePostHog()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const share = async () => {
    if (busy) return
    setBusy(true)
    try {
      const medium = await shareOrCopy({
        title: 'The Skin Drought Index · SkinBattle',
        text: droughtShareText(top),
        path: DROUGHT_PATH,
      })
      if (!medium) return // the sheet was dismissed
      if (medium === 'copy') {
        toast('Drought Index copied. Go settle the argument.', 'success')
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      }
      posthog?.capture('ranking_shared', {
        method: medium,
        page_type: 'ranking-slice',
        slice: 'drought',
        champion: null,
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
      aria-label="Share the Skin Drought Index"
      className={`${btnSecondarySm} min-w-40 max-w-full focus-visible:outline-offset-[-3px]! disabled:cursor-wait!`}
    >
      <FontAwesomeIcon icon={copied ? faCheck : faShareNodes} className="h-4" />
      {copied ? 'Copied' : 'Share index'}
    </button>
  )
}

export function CopyCitation({ date }: { date: string }) {
  const posthog = usePostHog()
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(droughtCitation(date))
      toast('Citation copied.', 'success')
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      posthog?.capture('drought_citation_copied')
    } catch {
      toast("Couldn't copy. Select the citation below instead.", 'error')
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={`${btnSecondarySm} min-w-40 max-w-full focus-visible:outline-offset-[-3px]!`}
    >
      <FontAwesomeIcon icon={copied ? faCheck : faQuoteRight} className="h-4" />
      {copied ? 'Copied' : 'Copy citation'}
    </button>
  )
}
