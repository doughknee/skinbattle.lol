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

export default function AccountButton() {
  const navigate = useNavigate()
  const { isAuthenticated, isLoading, withApiToken, login } = useAuth()
  // Cached profile (localStorage) shows the name/avatar immediately instead
  // of waiting on /me every load; /me reconciles it in the background.
  const [profile, setProfile] = useState<CachedProfile>(() =>
    readCachedProfile(),
  )
  const ddVersion = useDDragonVersion()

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
        className="rounded-sm h-11 w-11 animate-pulse border border-white/12 bg-[#0c1422] hover:border-[#c8aa6e]/45 xl:w-28"
      />
    )
  }

  const label = isAuthenticated ? (profile.username ?? 'Account') : 'Sign in'
  const avatarUrl =
    isAuthenticated && profile.avatarChampionId && ddVersion
      ? championIconUrl(profile.avatarChampionId, ddVersion)
      : null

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
      className={`rounded-sm flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 text-sm transition duration-150 focus-visible:outline-offset-[-3px]! ${
        isAuthenticated
          ? 'border border-white/12 bg-[#0c1422] font-bold text-gold1 hover:border-[#c8aa6e]/45 hover:bg-[#132035] xl:px-3'
          : 'border border-[#c8aa6e]/45 bg-[#101a2c] font-bold text-[#e8d5a8] hover:border-[#d6b66f] hover:bg-[#c8aa6e]/14 hover:text-gold1 xl:px-4'
      }`}
    >
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          className="size-7 shrink-0 rounded-sm border border-(--ab-gold)/60 object-cover"
        />
      ) : (
        <FontAwesomeIcon
          icon={isAuthenticated ? faUserGear : faRightToBracket}
          className={isAuthenticated ? 'h-4 text-(--ab-gold)' : 'h-4'}
        />
      )}
      <span className="hidden max-w-[9rem] truncate xl:inline">{label}</span>
    </button>
  )
}
