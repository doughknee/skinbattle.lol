import { createFileRoute, Link } from '@tanstack/react-router'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import PageHeader from '~/components/PageHeader'

// Plain-language privacy policy. The site collects very little, so the page
// says exactly what and why instead of hiding behind boilerplate. Keep this
// honest: if a future feature adds collection (analytics, comments), this
// page must change in the same PR.

export const Route = createFileRoute('/privacy')({
  head: () => ({
    meta: [
      { title: 'Privacy | SkinBattle' },
      {
        name: 'description',
        content:
          'What skinbattle.lol collects (very little), why, and how to delete it.',
      },
      ...ogMeta({
        title: 'Privacy | SkinBattle',
        description:
          'What skinbattle.lol collects (very little), why, and how to delete it.',
        card: 'games',
        path: '/privacy',
      }),
    ],
    links: [canonicalLink('/privacy')],
  }),
  component: PrivacyPage,
})

const EFFECTIVE = 'October 1, 2026'

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="py-7 first:pt-0 last:pb-0">
      <h2 className="mb-3 font-serif text-xl font-bold text-(--ab-gold) sm:text-2xl">
        {title}
      </h2>
      <div className="space-y-4 leading-7 text-slate-300">{children}</div>
    </section>
  )
}

function PrivacyPage() {
  return (
    <div className="container mx-auto max-w-3xl px-4 pt-24 pb-16 sm:px-6 md:pt-28">
      <PageHeader
        eyebrow="The fine print, in plain language"
        title="Privacy"
        subtitle={`Effective ${EFFECTIVE}`}
        className="mb-8 [&>p:first-child]:text-xs [&>p:first-child]:font-bold [&>p:first-child]:tracking-[0.18em] [&>p:first-child]:text-(--ab-gold) sm:[&>p:first-child]:text-sm sm:[&>p:first-child]:tracking-[0.28em]"
      />

      <div className="animate-fade-up ab-cut divide-y divide-(--ab-line) border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-6 wrap-anywhere sm:p-8">
        <Section title="The short version">
          <p>
            skinbattle.lol is a free, community-built fan project. There are
            no ads, no tracking pixels, and your data is never sold or shared
            for marketing. One privacy-focused analytics tool measures how the
            site is used; it is never sent your email or your username. The
            site keeps the minimum it needs to do one thing: let people rank
            League of Legends skins.
          </p>
        </Section>

        <Section title="What the site collects">
          <p>
            <b className="text-gold1">Account details.</b> If you sign in, the
            site's self-hosted sign-in service (Logto) stores your email
            address and username, plus your password or passkeys. Passwords
            and passkeys never touch the app itself.
          </p>
          <p>
            <b className="text-gold1">Your battles.</b> Head-to-Head picks and
            Tier Drop boards are stored against your account so your profile,
            your Mirror, and the community rankings work. That's the product.
          </p>
          <p>
            <b className="text-gold1">A guest token.</b> If you play without
            signing in, a random identifier is stored in a cookie and in your
            browser's local storage so your battles and streaks survive a
            refresh. It contains no personal information, and you can attach
            it to an account later by signing in.
          </p>
          <p>
            <b className="text-gold1">Preferences and caches.</b> Your chosen
            avatar, display username, and similar interface state live in your
            browser's local storage so pages paint instantly.
          </p>
          <p>
            <b className="text-gold1">Server logs.</b> Like nearly every
            website, the servers keep short-lived standard logs (IP address,
            user agent, requested URL) for debugging and abuse prevention.
          </p>
          <p>
            <b className="text-gold1">Usage analytics.</b> PostHog, a
            privacy-focused analytics service, records which pages are
            visited, what is clicked, and which errors are hit, so the site
            can tell what people actually use. It is sent no email and no
            username: a signed-in account is only an opaque id plus a
            signed-in/signed-out label. Its requests are proxied through
            skinbattle.lol rather than loading a third-party script, and it
            stores an identifier in a cookie and in local storage so repeat
            visits aren't counted as new people.
          </p>
        </Section>

        <Section title="What the site doesn't do">
          <p>
            No advertising scripts run on this site, and nothing here tracks
            you across other sites or fingerprints your device. The analytics
            described above is the only measurement, and it is never sent your
            email, your name, or anything you type into the site.
          </p>
        </Section>

        <Section title="Third parties involved">
          <p>
            Splash art and champion icons load directly from Riot Games' Data
            Dragon CDN, so your browser makes standard image requests to Riot's
            servers. The site's own services (the app, the API, and the Logto
            sign-in service) are self-hosted on the project's infrastructure.
          </p>
        </Section>

        <Section title="What's public">
          <p>
            Rankings are aggregated from everyone's votes and are public by
            design; individual votes are not shown publicly. If you earn a
            spot on a leaderboard, your username appears there.
          </p>
        </Section>

        <Section title="Deleting your data">
          <p>
            You can delete your account any time from{' '}
            <Link
              to="/profile"
              search={{ tab: 'account' }}
              className="text-(--ab-gold) underline underline-offset-4 hover:text-gold1"
            >
              Profile → Account
            </Link>
            . That permanently removes your account and your sign-in identity.
            Analytics events already recorded are keyed to an opaque id (never
            email or name) and are not deleted with your account. PostHog
            retains product analytics events for up to 7 years and session
            recordings for up to 3 months; to request their removal,{' '}
            <a
              href="https://github.com/doughknee/skinbattle.lol/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="text-(--ab-gold) underline underline-offset-4 hover:text-gold1"
            >
              open an issue on GitHub
            </a>{' '}
            and the maintainer will delete the person record in PostHog.
            Your individual votes are disconnected from you. They survive
            only inside anonymous aggregate tallies, with nothing linking them
            back to a person. Guest data lives in your browser: clearing
            cookies and site data for skinbattle.lol orphans it.
          </p>
        </Section>

        <Section title="Children">
          <p>This site is not directed at children under 13.</p>
        </Section>

        <Section title="Changes and contact">
          <p>
            If this policy changes, the effective date above changes with it.
            Questions or requests:{' '}
            <a
              href="https://github.com/doughknee/skinbattle.lol/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="text-(--ab-gold) underline underline-offset-4 hover:text-gold1"
            >
              open an issue on GitHub
            </a>
            .
          </p>
        </Section>
      </div>
    </div>
  )
}
