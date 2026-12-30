import { createContext, useContext } from 'react'
import type { PostHog } from 'posthog-js'

export const PostHogContext = createContext<PostHog | null>(null)

export function usePostHog() {
  return useContext(PostHogContext)
}

// Sign-in callbacks and referral arrivals can finish before the idle import.
// Hold those one-off actions in memory until the root resolves analytics,
// including a null result when disabled or blocked.
type Action = (client: PostHog | null) => void
let client: PostHog | null | undefined
const pending: Action[] = []

export function whenPostHogReady(action: Action) {
  if (client === undefined) pending.push(action)
  else action(client)
}

export function resolvePostHog(instance: PostHog | null) {
  client = instance
  for (const action of pending.splice(0)) {
    try {
      action(instance)
    } catch {
      // One failed SDK call must not prevent the next action from running.
    }
  }
}
