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
    return (
      <div
        aria-hidden
        className="h-11 w-11 animate-pulse rounded-full border border-white/10 bg-white/[0.05] xl:w-28"
      />
    )
  }

  const label = isAuthenticated ? (profile.username ?? 'Account') : 'Sign in'

  return (
    <button
      onClick={() => {
        if (isAuthenticated) {
          navigate({ to: '/profile' })
        } else {
          login()
        }
      }}
      type="button"
      aria-label={isAuthenticated ? `Profile: ${label}` : 'Sign in'}
      title={isAuthenticated ? 'Your profile' : 'Sign in'}
      className={`flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-full border transition-all duration-150 ${
        isAuthenticated
          ? 'border-white/12 bg-white/[0.05] text-sm font-bold text-white hover:border-(--ab-gold)/50 xl:pl-1.5 xl:pr-3.5'
          : 'border-(--ab-gold)/50 bg-(--ab-gold)/14 text-xs font-extrabold uppercase tracking-[0.08em] text-white hover:border-(--ab-gold) hover:bg-(--ab-gold) hover:text-(--ab-base) xl:px-4'
      }`}
    >
      {isAuthenticated && profile.avatarChampionId ? (
        <AccountAvatar championId={profile.avatarChampionId} />
      ) : isAuthenticated ? (
        accountIcon
      ) : (
        <FontAwesomeIcon icon={faRightToBracket} className="h-4!" />
      )}
      <span className="hidden max-w-[9rem] truncate xl:inline">{label}</span>
    </button>
  )
}
