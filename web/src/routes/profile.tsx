import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faScaleUnbalanced, faUser } from '@fortawesome/free-solid-svg-icons'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import ErrorState from '~/components/ErrorState'
import AccountSettings from '~/components/AccountSettings'
import MirrorView from '~/components/MirrorView'
import { AccountTabSkeleton } from '~/components/Skeletons'
import { api } from '~/lib/api'
import { useAuth } from '~/lib/useAuth'
import { championIconUrl, useDDragonVersion } from '~/lib/ddragon'
import {
  PROFILE_UPDATED_EVENT,
  readCachedProfile,
  type CachedProfile,
} from '~/lib/profileCache'
import { btnGoldChamferSm } from '~/lib/ui'
import { fetchMirror } from '~/lib/games/serverFns'
import { guestRestoreToken, rememberGuestToken } from '~/lib/games/client'
import { ogMeta } from '~/lib/games/ogMeta'
import { robotsMeta } from '~/lib/games/seo'
import type { Me } from '~/lib/types'

type Tab = 'mirror' | 'account'

// The profile IS the Mirror (ROUTES.md): the tier list your battles build is
// the page's centerpiece, with the voting record and account settings as
// quiet tabs. Guest-capable - guests battle, so guests have a mirror - which
// makes this page itself the sign-up pitch.
export const Route = createFileRoute('/profile')({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    s.tab === 'account' ? { tab: s.tab } : {},
  // The Mirror loads before render (SSR-complete, read-only - viewing mints
  // nothing). Votes/account are auth-only; the page prefetches both payloads
  // in the background once auth resolves, so tab switches are instant.
  loader: () => fetchMirror({ data: { restoreToken: guestRestoreToken() } }),
  head: () => ({
    meta: [
      { title: 'Your Mirror | SkinBattle' },
      {
        name: 'description',
        content:
          'Your personal League skin tier list, auto-built from your battles, plus account settings.',
      },
      ...ogMeta({
        title: 'The Mirror | SkinBattle',
        description:
          'The personal tier list your battles build, plus your most contrarian takes.',
        card: 'mirror',
        path: '/profile',
      }),
      // Personal page: it renders the visitor's own board, so there is nothing
      // stable to index. noindex (not a robots.txt Disallow) is what actually
      // keeps it out — a disallowed URL can still be indexed title-only from
      // the sitewide Mirror link, because the crawler never reads this tag.
      ...robotsMeta(false),
    ],
  }),
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load your Mirror" message={error.message} />
  ),
  component: ProfilePage,
})

// ─── shared tab bits ────────────────────────────────────────────────────────

const tabClass = (active: boolean) =>
  `flex min-h-11 items-center gap-2 px-3 text-sm font-extrabold motion-safe:transition-colors sm:px-5 ${
    active
      ? 'ab-cut-sm bg-(--ab-gold) text-(--ab-base) shadow-[inset_0_-3px_#b88b34] hover:bg-[#ffe79e] focus-visible:-outline-offset-4!'
      : 'bg-[#0b1524] text-gold1 inset-ring inset-ring-[#c8aa6e]/25 hover:bg-[#c8aa6e]/10 hover:inset-ring-(--ab-gold)'
  }`

// Inline sign-in gate for the auth-only tabs - the page itself stays open to
// guests (the Mirror works without an account).
function SignInGate() {
  const { login } = useAuth()
  return (
    <section className="ab-cut animate-fade-up max-w-lg bg-linear-to-br from-(--ab-gold) via-[#483d2d] to-[#a48851] p-px">
      <div className="ab-cut bg-linear-to-br from-[#142034] to-(--ab-base) p-6 sm:p-8">
        <h2 className="font-serif text-2xl font-bold text-balance text-gold1">
          Claim your SkinBattle profile
        </h2>
        <p className="my-5 leading-relaxed text-grey1">
          Save your guest battles, tier list and streaks across devices.
          Choose a name and avatar for the leaderboards.
        </p>
        <button onClick={login} className={`${btnGoldChamferSm} cta-sheen w-full sm:w-auto`}>
          Sign In
        </button>
      </div>
    </section>
  )
}

// ─── account tab ────────────────────────────────────────────────────────────

// Renders the prefetched account payload; `settled` flips once the background
// fetch finished (even on failure - the settings card just shows less).
function AccountTab({
  me,
  settled,
  onChange,
}: {
  me: Me | null
  settled: boolean
  onChange: (me: Me) => void
}) {
  const { isAuthenticated, isLoading } = useAuth()

  if (!isLoading && !isAuthenticated) return <SignInGate />
  if (isLoading || !settled) return <AccountTabSkeleton />

  return <AccountSettings me={me} onChange={onChange} />
}

// ─── page ───────────────────────────────────────────────────────────────────

const TABS: { id: Tab; label: string; icon: IconDefinition }[] = [
  { id: 'mirror', label: 'The Mirror', icon: faScaleUnbalanced },
  { id: 'account', label: 'Account', icon: faUser },
]

// The header belongs to the person, not to one tab: the title is the
// username (when known), and only the eyebrow follows the active tab.
const TAB_EYEBROWS: Record<Tab, string> = {
  mirror: 'Your taste, reflected',
  account: 'Your settings',
}

function ProfilePage() {
  const mirror = Route.useLoaderData()
  const { tab } = Route.useSearch()
  const active: Tab = tab ?? 'mirror'
  const { isAuthenticated, isLoading, withApiToken } = useAuth()
  const posthog = usePostHog()

  // Mirror the guest token to localStorage as a cookie backup.
  useEffect(() => {
    rememberGuestToken(mirror.guestToken)
  }, [mirror.guestToken])

  // The Mirror is the activation asset ("sign in to keep it"), so record a
  // view when it's the active tab - the funnel's proof of engagement before
  // the sign-in prompt. player_tier rides along as a super-property.
  useEffect(() => {
    if (active !== 'mirror') return
    posthog?.capture('mirror_viewed', {
      skins_ranked: mirror.skinsRated,
      total_battles: mirror.totalBattles,
    })
  }, [active, posthog, mirror.skinsRated, mirror.totalBattles])

  // Header identity: the cached profile paints instantly (same trick as the
  // navbar's AccountButton), /me corrects it when it lands, and saves from
  // the Account tab update it live via the profile event.
  const [profile, setProfile] = useState<CachedProfile>({
    username: null,
    avatarChampionId: null,
  })
  const ddVersion = useDDragonVersion()
  useEffect(() => {
    setProfile(readCachedProfile())
    const onUpdate = (e: Event) =>
      setProfile((e as CustomEvent).detail as CachedProfile)
    window.addEventListener(PROFILE_UPDATED_EVENT, onUpdate)
    return () => window.removeEventListener(PROFILE_UPDATED_EVENT, onUpdate)
  }, [])

  // Prefetch the Account payload as soon as auth resolves, so switching to
  // Account renders cached data instead of refetching.
  const [me, setMe] = useState<Me | null>(null)
  const [meSettled, setMeSettled] = useState(false)

  useEffect(() => {
    if (isLoading || !isAuthenticated) return
    let cancelled = false
    withApiToken((token) => api.me(token))
      .then((meData) => {
        if (cancelled) return
        setMe(meData)
        setProfile({
          username: meData.username ?? null,
          avatarChampionId: meData.avatar_champion_id ?? null,
        })
      })
      .catch(() => {
        /* the settings card just shows less */
      })
      .finally(() => {
        if (!cancelled) setMeSettled(true)
      })
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, isLoading, withApiToken])

  return (
    <div className="container mx-auto max-w-5xl px-4 pt-[calc(var(--ab-nav-height)+24px)] pb-16 sm:px-6">
      <header className="animate-fade-up mb-5">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-(--ab-gold) sm:text-sm sm:tracking-[0.28em]">
          {TAB_EYEBROWS[active]}
        </p>
        <div className="flex items-center gap-3 sm:gap-4">
          {profile.avatarChampionId && ddVersion && (
            <img
              src={championIconUrl(profile.avatarChampionId, ddVersion)}
              alt=""
              className="ab-cut-sm size-12 shrink-0 bg-linear-to-br from-[#fff1be] via-gold5 to-(--ab-gold) p-0.5 md:size-16"
            />
          )}
          <h1 className="ab-page-title min-w-0">
            {profile.username ?? 'Your Profile'}
          </h1>
        </div>
      </header>

      <div
        role="group"
        aria-label="Profile sections"
        className="mb-5 flex flex-wrap items-center gap-2"
      >
        {TABS.map((t) => (
          <Link
            key={t.id}
            to="/profile"
            search={t.id === 'mirror' ? {} : { tab: t.id }}
            aria-current={active === t.id ? 'page' : undefined}
            className={tabClass(active === t.id)}
          >
            <FontAwesomeIcon icon={t.icon} className="h-3.5" />
            {t.label}
          </Link>
        ))}
      </div>

      {active === 'mirror' && <MirrorView state={mirror} />}
      {active === 'account' && (
        <AccountTab me={me} settled={meSettled} onChange={setMe} />
      )}
    </div>
  )
}
