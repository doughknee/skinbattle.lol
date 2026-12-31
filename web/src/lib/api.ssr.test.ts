// P1 #10: SSR resolves the API against the RUNTIME PUBLIC_API_URL when
// API_INTERNAL_URL is unset, and never hands Node's fetch a relative URL.
// P1 #31b: logout always reaches the Logto sign-out, even if the games guest
// cleanup rejects.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiBaseUrl } from './api'
import { assertAbsoluteHttpUrl } from './config'

vi.mock('@logto/react', () => ({
  LogtoClientError: class extends Error {},
  LogtoError: class extends Error {},
  useLogto: () => ({}),
}))
vi.mock('~/lib/posthog', () => ({ whenPostHogReady: () => {} }))
vi.mock('./logtoClient', () => ({ getLogtoClient: () => null }))
vi.mock('./logto', () => ({
  getLogtoResource: () => '',
  redirectUri: () => '',
  postSignOutUri: () => '',
}))
vi.mock('./games/client', () => ({ clearGuestIdentity: async () => {} }))
vi.mock('~/components/Toaster', () => ({ toast: () => {} }))

describe('#10 SSR API base URL', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('prefers API_INTERNAL_URL', () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://api:8080/')
    vi.stubEnv('PUBLIC_API_URL', 'https://api.example/api')
    expect(apiBaseUrl(true)).toBe('http://api:8080/api')
  })

  it('falls back to the runtime PUBLIC_API_URL', () => {
    vi.stubEnv('API_INTERNAL_URL', '')
    vi.stubEnv('PUBLIC_API_URL', 'https://api.example/api/')
    expect(apiBaseUrl(true)).toBe('https://api.example/api')
  })

  it('refuses a relative URL on the server instead of a fetch TypeError', () => {
    vi.stubEnv('API_INTERNAL_URL', '')
    vi.stubEnv('PUBLIC_API_URL', '/api')
    expect(() => apiBaseUrl(true)).toThrow(/absolute http\(s\) URL/)
    vi.stubEnv('PUBLIC_API_URL', '')
    expect(() => apiBaseUrl(true)).toThrow(/absolute http\(s\) URL/)
  })

  it('accepts only http(s) absolute URLs', () => {
    expect(assertAbsoluteHttpUrl('https://x.test/api', 'X')).toBe('https://x.test/api')
    expect(() => assertAbsoluteHttpUrl('ftp://x.test', 'X')).toThrow()
    expect(() => assertAbsoluteHttpUrl('api', 'X')).toThrow()
  })

  it('keeps the relative public URL in the browser', () => {
    expect(apiBaseUrl(false)).toBe('/api')
  })
})

describe('#31b logout resilience', () => {
  it('signs out even when the guest cleanup rejects or throws', async () => {
    const { signOutAfterGuestClear } = await import('./useAuth')
    const signOut = vi.fn(async () => {})
    await signOutAfterGuestClear(() => Promise.reject(new Error('offline')), signOut)
    expect(signOut).toHaveBeenCalledTimes(1)
    await signOutAfterGuestClear(() => {
      throw new Error('sync throw')
    }, signOut)
    expect(signOut).toHaveBeenCalledTimes(2)
  })

  it('still surfaces a sign-out failure to the caller', async () => {
    const { signOutAfterGuestClear } = await import('./useAuth')
    await expect(
      signOutAfterGuestClear(async () => {}, () => Promise.reject(new Error('redirect failed'))),
    ).rejects.toThrow('redirect failed')
  })
})
