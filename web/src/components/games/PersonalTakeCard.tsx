import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRight, faCheck, faCopy, faShareNodes } from '@fortawesome/free-solid-svg-icons'
import { toast } from '~/components/Toaster'
import {
  buildTakeShareText,
  communityRankLabel,
  takeBattleUrl,
  twoSkinVerdict,
  type CommunityTakeSkin,
  type PersonalTakeSkin,
  type PersonalTakeState,
} from '~/lib/games/takeCardFn'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { btnPrimarySm, btnSecondarySm, eyebrowClass, panelCardGold } from '~/lib/ui'
import { usePostHog } from '~/lib/posthog'

export interface PersonalTakeCardProps {
  state: PersonalTakeState
  onKeepVoting?: () => void
  compact?: boolean
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const previous = document.activeElement
    const field = document.createElement('textarea')
    field.value = text
    field.readOnly = true
    field.className = 'fixed top-0 left-0 opacity-0'
    document.body.appendChild(field)
    try {
      field.select()
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      field.remove()
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }
}

function Podium({
  title,
  skins,
  podiumIds,
}: {
  title: string
  skins: (PersonalTakeSkin | CommunityTakeSkin)[]
  podiumIds?: Set<string>
}) {
  return (
    <div className="min-w-0">
      <h3 className="mb-1 font-serif text-lg font-bold text-white">{title}</h3>
      <ol className="divide-y divide-white/10 border-t border-(--ab-line)">
        {skins.map((skin) => {
          const personal = 'yourRank' in skin
          const sameRank = personal && skin.rankDiff === 0
          const exact = sameRank && podiumIds?.has(skin.skinId)
          return (
            <li key={skin.skinId} className="flex min-h-16 items-center gap-2 py-2 sm:gap-3">
              <span className="w-10 shrink-0 rounded-full bg-(--ab-gold)/10 py-1 text-center text-sm font-extrabold text-(--ab-gold) tabular-nums">
                {personal ? `#${skin.yourRank}` : communityRankLabel(skin)}
              </span>
              <img
                width={64}
                height={36}
                className="h-9 w-16 shrink-0 rounded-md object-cover object-[center_38%]"
                alt=""
                src={skinThumb(skin.splashUrl, 192)}
                data-raw={skin.splashUrl}
                onError={fallbackToRaw}
              />
              <div className="min-w-0 text-sm font-bold text-white [overflow-wrap:anywhere]">
                {skin.skinName}
                {personal && (
                  <span
                    className={`mt-1 block w-fit border-l-2 pl-1.5 text-xs font-semibold ${exact ? 'text-(--ab-live)' : 'text-(--ab-gold)'}`}
                  >
                    {exact
                      ? skin.communityTied ? `Exact match (tied #${skin.communityRank})` : 'Exact match'
                      : sameRank && skin.communityTied
                        ? `Tied #${skin.communityRank}`
                        : `Community ${communityRankLabel(skin)}`}
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ol>
      {!skins.length && (
        <p className="py-3 text-sm text-(--ab-dim)">No community ratings yet.</p>
      )}
    </div>
  )
}

export function PersonalTakeCard({ state, onKeepVoting, compact }: PersonalTakeCardProps) {
  const { championName, picksInScope, top3Overlap, yourTop3, communityTop3, hotTake } = state
  const posthog = usePostHog()
  const [copiedText, setCopiedText] = useState<string>()
  const shareText = buildTakeShareText(state)
  const copied = shareText === copiedText
  useEffect(() => {
    if (!copiedText) return
    const timer = window.setTimeout(() => setCopiedText(undefined), 2600)
    return () => window.clearTimeout(timer)
  }, [copiedText])

  if (!yourTop3.length) return null
  const size = yourTop3.length
  const podiumIds = new Set(communityTop3.map((skin) => skin.skinId))
  const verdict = state.poolSize === 2 ? twoSkinVerdict(state) : null
  const exactLock = verdict ? verdict === 'Exact match' : state.exactMatches === size
  let badge = `${top3Overlap}/${size} match with community`
  if (exactLock) badge = `${size}/${size} Consensus Lock`
  else if (verdict) badge = verdict
  else if (state.poolSize === 3) badge = `${state.exactMatches}/3 Exact Order`
  else if (top3Overlap === size) badge = `${size}/${size} Same Top ${size}`

  async function copyForReddit() {
    if (!(await copyText(shareText))) {
      toast(`Could not copy your Top ${size}. Try Share.`, 'error')
      return
    }
    setCopiedText(shareText)
    toast('Copied! Ready to paste', 'success')
    posthog?.capture('personal_take_copied', {
      champion: state.championSlug,
      picks_in_scope: picksInScope,
      top3_overlap: top3Overlap,
      has_hot_take: !!hotTake,
    })
  }

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'My SkinBattle picks', text: shareText })
        return
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return
      }
    }
    if (await copyText(takeBattleUrl(state))) toast('Battle link copied!', 'success')
    else toast('Could not copy the battle link.', 'error')
  }

  return (
    <section className={`${panelCardGold} min-w-0 font-sans`}>
      <div className={`p-4 ${compact ? 'sm:p-5' : 'sm:p-7'}`}>
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className={eyebrowClass}>
              YOUR VERDICT · AFTER {picksInScope} {picksInScope === 1 ? 'DUEL' : 'DUELS'}
            </p>
            <h2 className="mt-1 font-serif text-2xl leading-tight font-extrabold text-white sm:text-3xl">
              Your {championName ?? 'Skin'} Top {yourTop3.length}
            </h2>
          </div>
          {(communityTop3.length > 0 || verdict) && (
            <span
              className={`ab-tier-badge rounded-full px-3 py-2 text-sm font-bold ${exactLock ? 'text-(--ab-live)' : 'text-(--ab-gold)'}`}
            >
              {badge}
            </span>
          )}
        </header>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 sm:gap-6">
          <Podium title={`Your Top ${yourTop3.length}`} skins={yourTop3} podiumIds={podiumIds} />
          <Podium
            title={communityTop3.length ? `Community Top ${communityTop3.length}` : 'Community'}
            skins={communityTop3}
          />
        </div>

        {hotTake && (
          <p className="mt-3 rounded-lg border border-(--ab-gold)/25 bg-(--ab-gold)/5 px-3 py-2 text-sm leading-relaxed text-white [overflow-wrap:anywhere]">
            <strong className="text-(--ab-gold)">Biggest disagreement:</strong> You put{' '}
            {hotTake.skinName} #{hotTake.yourRank}. The community has it {communityRankLabel(hotTake)}.
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyForReddit}
            className={`${btnPrimarySm} w-full py-2 normal-case! tracking-normal! sm:w-56`}
          >
            <FontAwesomeIcon icon={copied ? faCheck : faCopy} />
            {copied ? 'Copied! Ready to paste' : 'Copy for Reddit'}
          </button>
          <button
            type="button"
            onClick={share}
            className={btnSecondarySm}
          >
            <FontAwesomeIcon icon={faShareNodes} /> Share
          </button>
          <Link to="/profile" className={btnSecondarySm}>
            Full Mirror <FontAwesomeIcon icon={faArrowRight} />
          </Link>
          {onKeepVoting && (
            <button
              type="button"
              onClick={onKeepVoting}
              className={`${btnSecondarySm} sm:ml-auto`}
            >
              Keep Voting
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

export default PersonalTakeCard
