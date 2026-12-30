import {
  Outlet,
  createRootRoute,
  HeadContent,
  Scripts,
} from '@tanstack/react-router'
import { lazy, Suspense, type ReactNode } from 'react'
import '~/lib/fontawesome'
import globalCss from '~/styles/globals.css?url'
import ClientProviders from '~/components/ClientProviders'
import NavBar from '~/components/Navbar'
import MobileBottomBar from '~/components/MobileBottomBar'
import NotFound from '~/components/NotFound'
import { useCommandPalette } from '~/components/CommandPalette'
import RouteProgress from '~/components/RouteProgress'
import Toaster from '~/components/Toaster'
import { useLightbox } from '~/components/Lightbox'
import GuestAttachment from '~/components/GuestAttachment'
import ShareReferral from '~/components/ShareReferral'
import Footer from '~/components/Footer'
import JsonLd from '~/components/JsonLd'
import { readServerConfig, type PublicConfig } from '~/lib/config'
import { siteJsonLd } from '~/lib/games/jsonLd'
import { PALETTE } from '~/lib/brand'

const SITE_URL = 'https://skinbattle.lol'
const SITE_TITLE = 'SKINBATTLE.LOL · League of Legends Skin Rankings'
const SITE_DESCRIPTION =
  'Community-built rankings for every League of Legends skin. Pick a winner, watch the rankings move.'

export const Route = createRootRoute({
  // Runs on the server during SSR; the result is serialized to the client.
  // staleTime keeps it from re-running on client-side navigations - the
  // config is per-deployment static, and re-runs in the browser can't read
  // server env anyway.
  loader: () => ({ config: readServerConfig() }),
  staleTime: Infinity,
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: SITE_TITLE },
      { name: 'description', content: SITE_DESCRIPTION },
      { name: 'theme-color', content: PALETTE.blue7 },
      // Open Graph / Twitter cards - what Reddit and Discord shares render.
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: 'SkinBattle' },
      { property: 'og:title', content: SITE_TITLE },
      { property: 'og:description', content: SITE_DESCRIPTION },
      { property: 'og:url', content: SITE_URL },
      { property: 'og:image', content: `${SITE_URL}/og-image.png` },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: SITE_TITLE },
      { name: 'twitter:description', content: SITE_DESCRIPTION },
      { name: 'twitter:image', content: `${SITE_URL}/og-image.png` },
    ],
    links: [
      { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      { rel: 'manifest', href: '/site.webmanifest' },
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      {
        rel: 'preconnect',
        href: 'https://fonts.gstatic.com',
        crossOrigin: 'anonymous',
      },
      // Warm both CommunityDragon and the thumbnail proxy before the first splash.
      // No crossOrigin: <img> fetches are no-cors, so a CORS socket wouldn't
      // be reused.
      { rel: 'preconnect', href: 'https://raw.communitydragon.org' },
      { rel: 'preconnect', href: 'https://wsrv.nl' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Cinzel:wght@700;800;900&family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap',
      },
      { rel: 'stylesheet', href: globalCss },
    ],
  }),
  notFoundComponent: NotFound,
  component: RootComponent,
})

const CommandPalette = lazy(() => import('~/components/CommandPaletteHost'))
const Lightbox = lazy(() => import('~/components/LightboxHost'))

// Only the event listeners run at startup. Keep the first open request in
// state while its chunk loads, including the lightbox image and caption.
function Overlays() {
  const { open, setOpen } = useCommandPalette()
  const { item, onClose } = useLightbox()
  return (
    <>
      {open !== null && (
        <Suspense fallback={null}>
          <CommandPalette open={open} setOpen={setOpen} />
        </Suspense>
      )}
      {item && (
        <Suspense fallback={null}>
          <Lightbox item={item} onClose={onClose} />
        </Suspense>
      )}
    </>
  )
}

function RootComponent() {
  const { config } = Route.useLoaderData()
  return (
    <RootDocument config={config}>
      <ClientProviders config={config}>
        <JsonLd data={siteJsonLd()} />
        <RouteProgress />
        <NavBar />
        <main className="flex-1">
          <Outlet />
        </main>
        <Footer />
        <MobileBottomBar />
        <Overlays />
        <Toaster />
        <GuestAttachment />
        <ShareReferral />
      </ClientProviders>
    </RootDocument>
  )
}

function RootDocument({
  children,
  config,
}: {
  children: ReactNode
  config: PublicConfig
}) {
  return (
    <html lang="en" className="scroll-pb-[var(--ab-bottom-height)] bg-gradientTop">
      <head>
        <HeadContent />
        {/* Runtime public config - read by the browser before the app bundle.
            Sourced from loader data so SSR and client render identically. */}
        <script
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{
            __html: `window.__APP_CONFIG__=${JSON.stringify(config).replace(/</g, '\\u003c')}`,
          }}
        />
      </head>
      {/* Column flex so the footer sits at the viewport bottom even on short
          pages (account, games) instead of floating mid-screen. */}
      <body className="flex min-h-screen flex-col bg-(--ab-base) pb-[calc(4.25rem+env(safe-area-inset-bottom))] antialiased md:pb-0">
        {children}
        <Scripts />
      </body>
    </html>
  )
}
