import { createFileRoute } from '@tanstack/react-router'

// Server-only route: POST /games-refit runs the full Bradley-Terry refit
// (lib/games/server/ratings.ts runRefit) on demand, for cron or curl:
//
//   curl -X POST -H "Authorization: Bearer $GAMES_ADMIN_SECRET" \
//     https://skinbattle.lol/games-refit
//
// Fails closed: no GAMES_ADMIN_SECRET configured → 503, wrong or missing
// secret → 401. The secret is read from the Authorization (Bearer) or
// X-Admin-Secret header only, never the query string.
export const Route = createFileRoute('/games-refit')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { adminAuthFailure } = await import('~/lib/games/server/requestGuards')
        const refused = adminAuthFailure(request)
        if (refused) return refused
        const [{ getDb }, { runRefit }] = await Promise.all([
          import('~/lib/games/server/db'),
          import('~/lib/games/server/ratings'),
        ])
        const summary = runRefit(getDb())
        console.log('quick-battle rating refit (manual):', summary)
        return Response.json({ ok: true, refit: summary })
      },
    },
  },
})
