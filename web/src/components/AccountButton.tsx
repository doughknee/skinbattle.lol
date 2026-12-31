import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faRightToBracket, faUserGear } from '@fortawesome/free-solid-svg-icons'
import { api } from '~/lib/api'
import { useAuth } from '~/lib/useAuth'
import { championIconUrl, useDDragonVersion } from '~/lib/ddragon'
import {
  PROFILE_UPDATED_EVENT,
  clearCachedProfile,
  readCachedProfile,
  writeCachedProfile,
  type CachedProfile,
} from '~/lib/profileCache'

const accountIcon = (
  <FontAwesomeIcon icon={faUserGear} className="h-4! w-8! text-(--ab-gold)" />
)

function AccountAvatar({ championId }: { championId: string }) {
  const version = useDDragonVersion()
  if (!version) return accountIcon
  return (
    <img
      src={championIconUrl(championId, version)}
      alt=""
      className="size-8 shrink-0 rounded-full border border-(--ab-gold)/50 object-cover"
    />
  )
}

export default function AccountButton() {
  const navigate = useNavigate()
  const { isAuthenticated, isLoading, withApiToken, login } = useAuth()
  // Cached profile (localStorage) shows the name/avatar immediately instead
  // of waiting on /me every load; /me reconciles it in the background.
  const [profile, setProfile] = useState<CachedProfile>(() =>
    readCachedProfile(),
  )

  useEffect(() => {
    if (isLoading) return
    if (!isAuthenticated) {
      clearCachedProfile()
      setProfile({ username: null, avatarChampionId: null })
      return
    }
    // Reconcile against /me (covers renames, avatar changes, and a different
    // account signing in on this browser).
    let cancelled = false
    ;(async () => {
      try {
        const me = await withApiToken((token) => api.me(token))
        if (!me?.username) return
        const fresh: CachedProfile = {
          username: me.username,
          avatarChampionId: me.avatar_champion_id ?? null,
        }
        writeCachedProfile(fresh)
        if (!cancelled) setProfile(fresh)
      } catch {
        /* fall back to the cached or generic "Account" label */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, isLoading, withApiToken])

  // Live updates from the Account tab (rename / avatar change) in-session.
  useEffect(() => {
    const onUpdate = (e: Event) => {
      setProfile((e as CustomEvent).detail as CachedProfile)
    }
    window.addEventListener(PROFILE_UPDATED_EVENT, onUpdate)
    return () => window.removeEventListener(PROFILE_UPDATED_EVENT, onUpdate)
  }, [])

  // While the SDK restores the session from storage (and during SSR), the
  // auth state is unknown - render a placeholder instead of flashing
  // "Sign in" at a signed-in user on every page load.
  if (isLoading) {
    // A cached profile means a returning signed-in user: size the skeleton
    // like the avatar (not the Sign in pill) so it doesn't shift on resolve.
    const likelySignedIn = Boolean(profile.username || profile.avatarChampionId)
    return (
      <div
        aria-hidden
        className={
          likelySignedIn
            ? 'h-11 w-11 shrink-0 animate-pulse rounded-full border border-white/10 bg-white/[0.05] lg:w-28'
            : 'h-11 w-11 shrink-0 animate-pulse rounded-full border border-white/10 bg-white/[0.05] min-[380px]:w-[4.5rem] lg:w-28'
        }
      />
    )
  }

  if (!isAuthenticated) {
    // A labelled gold pill from 380px up, so it never reads as a mystery
    // icon next to Search and Menu. The icon carries it below 380px.
    return (
      <button
        onClick={() => login()}
        type="button"
        aria-label="Sign in"
        title="Sign in"
        className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-(--ab-gold)/55 bg-(--ab-gold)/14 text-xs font-extrabold whitespace-nowrap text-[#f0d27a] transition-colors duration-150 hover:border-(--ab-gold) hover:bg-(--ab-gold) hover:text-(--ab-base) min-[380px]:px-3.5 xl:px-4"
      >
        <FontAwesomeIcon
          icon={faRightToBracket}
          className="h-4! min-[380px]:max-xl:hidden!"
        />
        <span className="hidden min-[380px]:inline">Sign in</span>
      </button>
    )
  }

  const label = profile.username ?? 'Account'

  return (
    <button
      onClick={() => navigate({ to: '/profile' })}
      type="button"
      aria-label={`Profile: ${label}`}
      title="Your profile"
      className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/12 bg-[#0a1220] text-sm font-bold text-white ring-(--ab-gold)/25 transition-[border-color,box-shadow,color] duration-150 hover:border-(--ab-gold)/60 hover:text-(--ab-gold) hover:ring-2 lg:pr-3.5 lg:pl-1.5"
    >
      {profile.avatarChampionId ? (
        <AccountAvatar championId={profile.avatarChampionId} />
      ) : (
        accountIcon
      )}
      <span className="hidden max-w-[6.5rem] truncate lg:inline xl:max-w-[9rem]">
        {label}
      </span>
    </button>
  )
}
