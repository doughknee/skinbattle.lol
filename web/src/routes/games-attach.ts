import { createFileRoute } from '@tanstack/react-router'

// Server-only route: POST /games-attach binds the caller's Logto identity
// (proved by their API access token) to this device's games record -
// attachment, not migration (see lib/games/server/attach.ts). A rejected
// token writes nothing and returns 401.
//
// Same-origin JSON only: a cross-site page could otherwise POST its OWN
// account's token here and bind the victim's guest record to the attacker
// (login CSRF). A form post can't send application/json, and the origin
// check stops a fetch.
export const Route = createFileRoute('/games-attach')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isJsonContentType, sameOriginViolation } = await import(
          '~/lib/games/server/requestGuards'
        )
        const refused = sameOriginViolation(request)
        if (refused) return refused
        if (!isJsonContentType(request)) {
          return Response.json({ error: 'Expected application/json.' }, { status: 415 })
        }
        const { verifyLogtoToken, verifyLogtoIdToken, attachSub } = await import(
          '~/lib/games/server/attach'
        )
        let parsed: unknown
        try {
          parsed = await request.json()
        } catch {
          return Response.json({ error: 'Malformed request.' }, { status: 400 })
        }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return Response.json({ error: 'Malformed request.' }, { status: 400 })
        }
        const body = parsed as {
          accessToken?: unknown
          idToken?: unknown
          restoreToken?: unknown
        }
        if (!body.accessToken || typeof body.accessToken !== 'string') {
          return Response.json({ error: 'Missing access token.' }, { status: 400 })
        }
        const sub = await verifyLogtoToken(body.accessToken)
        if (!sub) {
          return Response.json({ error: 'Invalid token.' }, { status: 401 })
        }
        // Optional: the ID token only contributes the display name.
        const username =
          typeof body.idToken === 'string' && body.idToken
            ? await verifyLogtoIdToken(body.idToken, sub)
            : null
        const result = attachSub(
          sub,
          typeof body.restoreToken === 'string' ? body.restoreToken : null,
          username,
        )
        return Response.json(result)
      },
    },
  },
})
