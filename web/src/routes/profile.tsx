import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faFileImport,
  faMobileScreenButton,
  faScaleUnbalanced,
  faTrophy,
  faUser,
} from '@fortawesome/free-solid-svg-icons'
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
import { TabDock, tabDockPill } from '~/components/TabDock'
import { btnPrimary, eyebrowClass, pageContainerWide, panelCardGold, sectionTitleClass } from '~/lib/ui'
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

// Inline sign-in gate for the auth-only tabs - the page itself stays open to
// guests (the Mirror works without an account).
const SIGN_IN_PERKS: { icon: IconDefinition; title: string; body: string }[] = [
  {
    icon: faMobileScreenButton,
    title: 'Your Mirror on every device',
    body: 'Tier list, votes and daily streaks follow you from phone to desktop.',
  },
  {
    icon: faTrophy,
    title: 'A name on the leaderboards',
    body: 'Pick a username and a champion avatar for your rank.',
  },
  {
    icon: faFileImport,
    title: 'Guest battles come with you',
    body: 'Everything you played before signing in imports automatically.',
  },
]

function SignInGate() {
  const { login } = useAuth()
  return (
    <section
      aria-labelledby="sign-in-gate-title"
      className={`${panelCardGold} animate-fade-up relative flex max-w-2xl flex-col overflow-hidden p-6 sm:p-9 before:pointer-events-none before:absolute before:inset-x-10 before:top-0 before:h-px before:bg-linear-to-r before:from-transparent before:via-[#f0d27a]/70 before:to-transparent`}
    >
      <p className={`${eyebrowClass} mb-2`}>Account &amp; sync</p>
      <h2 id="sign-in-gate-title" className={`${sectionTitleClass} text-balance`}>
        Claim your SkinBattle profile
      </h2>
      <p className="mt-3 max-w-xl leading-relaxed text-(--ab-dim)">
        It&apos;s free and takes a few seconds. Signing in keeps everything
        you&apos;ve built here.
      </p>
      {/* Mobile puts Sign in right under the intro (above the 390x844 fold)
          and compacts the perks into rows; from sm the CTA moves last. */}
      <button
        type="button"
        onClick={login}
        className={`${btnPrimary} mt-5 w-full sm:order-last sm:mt-7 sm:w-auto sm:min-w-52 sm:self-start`}
      >
        Sign in
      </button>
      <ul className="mt-5 grid gap-3 sm:mt-6 sm:grid-cols-3">
        {SIGN_IN_PERKS.map((perk) => (
          <li
            key={perk.title}
            className="flex items-start gap-3 rounded-md border border-white/[0.08] bg-[#060b14] p-3 sm:block sm:p-4"
          >
            <span
              aria-hidden
              className="grid size-9 shrink-0 place-items-center rounded-md border border-(--ab-gold)/35 bg-(--ab-gold)/10 text-(--ab-gold)"
            >
              <FontAwesomeIcon icon={perk.icon} className="h-4" />
            </span>
            <div className="min-w-0 sm:mt-3">
              <p className="text-sm font-bold text-white">{perk.title}</p>
              <p className="mt-1 text-sm leading-snug text-(--ab-dim)">
                {perk.body}
              </p>
            </div>
          </li>
        ))}
      </ul>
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
    <div className={pageContainerWide}>
      <header className="animate-fade-up mb-5">
        <p className={`${eyebrowClass} mb-2`}>
          {TAB_EYEBROWS[active]}
        </p>
        <div className="flex items-center gap-3 sm:gap-4">
          {profile.avatarChampionId && ddVersion && (
            <img
              src={championIconUrl(profile.avatarChampionId, ddVersion)}
              alt=""
              className="size-12 shrink-0 rounded-full border border-white/10 md:size-16"
            />
          )}
          <h1 className="ab-page-title min-w-0">
            {profile.username ?? 'Your Profile'}
          </h1>
        </div>
      </header>

      <TabDock ariaLabel="Profile sections" className="mb-5">
        {TABS.map((t) => (
          <Link
            key={t.id}
            to="/profile"
            search={t.id === 'mirror' ? {} : { tab: t.id }}
            aria-current={active === t.id ? 'page' : undefined}
            className={tabDockPill(active === t.id)}
          >
            <FontAwesomeIcon icon={t.icon} className="h-3.5" />
            {t.label}
          </Link>
        ))}
      </TabDock>

      {active === 'mirror' && <MirrorView state={mirror} />}
      {active === 'account' && (
        <AccountTab me={me} settled={meSettled} onChange={setMe} />
      )}
    </div>
  )
}
